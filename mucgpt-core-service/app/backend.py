import time
from contextlib import asynccontextmanager

from asgi_correlation_id import CorrelationIdMiddleware, correlation_id
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from psycopg import OperationalError as PsycopgOperationalError
from psycopg_pool import PoolTimeout, TooManyRequests
from sqlalchemy.exc import DBAPIError
from sqlalchemy.exc import TimeoutError as SQLAlchemyPoolTimeoutError

from api.exception import (
    ChatDocumentUnavailableError,
    chat_document_unavailable_handler,
    document_operation_timeout_handler,
    is_database_busy,
)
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
from core.document_errors import DocumentOperationTimeoutError
from core.logtools import getLogger
from database.document_lock import DocumentLockTimeoutError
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
            "name": "Admin",
            "description": "Administrative MCP tool policy and inventory operations",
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

api_app.add_exception_handler(
    ChatDocumentUnavailableError, chat_document_unavailable_handler
)
api_app.add_exception_handler(
    DocumentOperationTimeoutError, document_operation_timeout_handler
)
api_app.add_exception_handler(
    DocumentLockTimeoutError, document_operation_timeout_handler
)


@api_app.exception_handler(PoolTimeout)
@api_app.exception_handler(TooManyRequests)
@api_app.exception_handler(SQLAlchemyPoolTimeoutError)
@api_app.exception_handler(DBAPIError)
# Raw psycopg operational errors surface on paths outside SQLAlchemy - for
# example the document work-lock's dedicated connect. The handler classifies
# them and re-raises everything non-busy.
@api_app.exception_handler(PsycopgOperationalError)
async def database_busy_exception_handler(request: Request, exc: Exception):
    """Report database contention as 429 instead of a hanging 500.

    The pools queue requests up to their caps; these errors mean the queue or
    the checkout wait was exhausted, or a statement was canceled by the
    statement_timeout while it waited on a lock. The response must be 4xx:
    RefArch-family gateways rewrite backend 5xx responses to a generic
    400/500, which would hide the busy signal and its Retry-After from
    clients.
    """
    if is_database_busy(exc):
        logger.warning("Database busy at %s: %s", request.url.path, exc)
        return JSONResponse(
            status_code=429,
            headers={"Retry-After": "5"},
            content={
                "detail": "The database is currently busy. Please try again shortly."
            },
        )
    raise exc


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
    start_time = time.time()
    response = await call_next(request)
    # add trace information
    if "x-request-id" in response.headers:
        correlation_id.set(response.headers["x-request-id"])
    logger.info(
        "Request %s took %.3f seconds", request.url.path, time.time() - start_time
    )
    # remove trace information
    correlation_id.set(None)
    return response
