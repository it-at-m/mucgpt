import time
from contextlib import asynccontextmanager

from asgi_correlation_id import CorrelationIdMiddleware, correlation_id
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from api.routers import (
    chat_router,
    compliance_router,
    document_router,
    export_router,
    generation_router,
    parsing_router,
    system_router,
    tools_router,
)
from chat_migration import router as chat_migration_router
from config.settings import (
    get_settings,
)
from core.auth_models import AuthError, AuthErrorResponse
from core.document_upload_logging import log_document_upload_event
from core.logtools import getLogger
from init_app import destroy_app, warmup_app

logger = getLogger()

# Initialize the application's services and settings.
settings = get_settings()


# setup lifespan hooks
@asynccontextmanager
async def lifespan(app: FastAPI):
    # Log current settings
    logger.info("Starting MUCGPT Core Service")
    logger.info("Loaded Settings:\n%s", settings.model_dump_json(indent=2))

    await warmup_app()
    yield
    await destroy_app()


# serves static files and the api
backend = FastAPI(title="MUCGPT", version=settings.version, lifespan=lifespan)
# serves the api
api_app = FastAPI(
    title="MUCGPT-API",
    description="MUCCGPT core API for AI services",
    version=settings.version,
    openapi_tags=[
        {
            "name": "Chat",
            "description": "Operations for managing chat interactions with AI models",
        },
        {
            "name": "System",
            "description": "System health and monitoring endpoints",
        },
        {
            "name": "Tools",
            "description": "Operations for managing tools that can be used by assistants",
        },
        {
            "name": "Parsing",
            "description": "Operations for parsing uploaded files into text",
        },
        {
            "name": "Documents",
            "description": "Persistent extracted-text document library",
        },
        {
            "name": "Compliance",
            "description": "EU AI Act high-risk screening for assistant prompts",
        },
        {
            "name": "Export",
            "description": "Conversion of canvas content to PDF, DOCX and XLSX",
        },
    ],
)
backend.mount("/api/", api_app)

api_app.add_middleware(CorrelationIdMiddleware)


api_app.include_router(chat_router.router, prefix="", tags=["Chat"])
api_app.include_router(compliance_router.router, prefix="", tags=["Compliance"])
api_app.include_router(generation_router.router, prefix="", tags=["Generations"])
api_app.include_router(system_router.router, prefix="", tags=["System"])
api_app.include_router(tools_router.router, prefix="", tags=["Tools"])
api_app.include_router(parsing_router.router, prefix="", tags=["Parsing"])
api_app.include_router(document_router.router, tags=["Documents"])
api_app.include_router(export_router.router, prefix="", tags=["Export"])
# TODO: remove after the browser chat migration
api_app.include_router(chat_migration_router.router, tags=["Chat migration"])


@api_app.exception_handler(AuthError)
async def auth_exception_handler(request: Request, exc: AuthError):
    """
    Exception handler for authentication errors.
    Returns a proper error response with redirect details.
    """
    logger.error(f"Authentication failed: {exc.error}")

    error_body = AuthErrorResponse(
        message=exc.error,
        redirect_url=(settings.unauthorized_user_redirect_url or None),
    )

    headers = {}
    if settings.unauthorized_user_redirect_url:
        headers["Location"] = settings.unauthorized_user_redirect_url

    return JSONResponse(
        status_code=exc.status_code,
        content=error_body.model_dump(exclude_none=True),
        headers=headers,
    )


@api_app.middleware("http")
async def add_process_time_header(request: Request, call_next):
    """
    Middleware to add a process time header to each response and log the request duration.
    """
    start_time = time.perf_counter()
    is_document_upload = request.method == "POST" and request.url.path.rstrip(
        "/"
    ).endswith("/v1/documents")
    content_length = request.headers.get("content-length", "")
    content_length_bytes = int(content_length) if content_length.isdecimal() else None
    if is_document_upload:
        # Middleware starts before FastAPI parses/spools the multipart body.
        log_document_upload_event(
            "http_request_started",
            method=request.method,
            content_length_bytes=content_length_bytes,
        )

    response = None
    request_failed = False
    failure_type = None
    try:
        response = await call_next(request)
    except BaseException as exc:
        request_failed = True
        failure_type = type(exc).__name__
        raise
    finally:
        if is_document_upload:
            log_document_upload_event(
                "http_request_failed" if request_failed else "http_request_completed",
                duration_ms=round((time.perf_counter() - start_time) * 1000, 1),
                content_length_bytes=content_length_bytes,
                status_code=None if response is None else response.status_code,
                error_type=failure_type,
            )

    # add trace information
    if "x-request-id" in response.headers:
        correlation_id.set(response.headers["x-request-id"])
    logger.info(
        "Request %s took %.3f seconds",
        request.url.path,
        time.perf_counter() - start_time,
    )
    # remove trace information
    correlation_id.set(None)
    return response
