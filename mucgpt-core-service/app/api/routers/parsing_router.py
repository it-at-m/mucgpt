import httpx
from anyio import fail_after
from fastapi import APIRouter, Depends, HTTPException, UploadFile

from config.settings import ParserBackendType, get_settings
from core.auth import authenticate_user
from core.classification_policy import current_catalog
from core.logtools import getLogger
from parsing.base import ParserBackend, ParserResponseError
from parsing.factory import get_parser

logger = getLogger()
settings = get_settings()

router = APIRouter(prefix="/v1")
_parser: ParserBackend | None = get_parser()


@router.post(
    "/parse",
    summary="Upload and parse a file",
    description="Uploads a file, extracts its text content via the configured parser backend, and returns the parsed text directly.",
    responses={
        200: {"description": "Parsed text content of the uploaded file"},
        502: {
            "description": "Parser service returned an error (connection error or non-2xx response)"
        },
        503: {
            "description": "Document processing is not enabled (no parser backend configured)"
        },
        504: {"description": "Parser service did not respond in time (timeout)"},
    },
)
async def parse_file(file: UploadFile, user_info=Depends(authenticate_user)) -> str:
    """
    Parses a file using the configured backend and returns the extracted text content.
    """
    logger.info(f"Parsing file '{file.filename}' ({file.size} bytes)")
    parser = _parser
    if settings.parser_backend == ParserBackendType.NONE or parser is None:
        raise HTTPException(
            status_code=503, detail="Document processing is not enabled."
        )
    classifications = current_catalog(settings).config
    if classifications.confidentiality.levels or classifications.personal_data.levels:
        raise HTTPException(
            status_code=503,
            detail=(
                "Direct parsing is disabled when document classifications are "
                "configured. Use the classified document review workflow."
            ),
        )
    try:
        with fail_after(settings.parse_timeout):
            content = await parser.parse(file)
    except TimeoutError as exc:
        logger.error(
            f"Parser deadline exceeded while parsing file '{file.filename}': {exc}",
            exc_info=True,
        )
        raise HTTPException(
            status_code=504,
            detail=f"Parser service timed out while processing '{file.filename}'.",
        ) from exc
    except httpx.TimeoutException as exc:
        logger.error(
            f"Timeout while parsing file '{file.filename}': {exc}",
            exc_info=True,
        )
        raise HTTPException(
            status_code=504,
            detail=f"Parser service timed out while processing '{file.filename}'.",
        )
    except httpx.HTTPStatusError as exc:
        # A streamed response body is unread here, so never read or log it.
        status_code = (
            exc.response.status_code if exc.response is not None else "unknown"
        )
        logger.error(
            "Parser backend HTTP error while parsing file '%s': status=%s",
            file.filename,
            status_code,
            exc_info=True,
        )
        raise HTTPException(
            status_code=502,
            detail=f"Parser service returned an error while processing '{file.filename}'.",
        )
    except ParserResponseError as exc:
        logger.error(
            "Parser backend returned an unusable response while parsing file '%s': %s",
            file.filename,
            exc,
            exc_info=True,
        )
        raise HTTPException(
            status_code=502,
            detail=f"Parser service returned an error while processing '{file.filename}'.",
        )
    except (httpx.ConnectError, httpx.NetworkError) as exc:
        logger.error(
            f"Parser backend error while parsing file '{file.filename}': {exc}",
            exc_info=True,
        )
        raise HTTPException(
            status_code=502,
            detail=f"Parser service returned an error while processing '{file.filename}'.",
        )
    logger.info(f"Parsing of file '{file.filename}' finished")
    return content
