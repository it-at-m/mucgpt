import httpx
from fastapi import UploadFile

from config.settings import get_settings
from core.document_upload_logging import timed_document_upload_stage
from core.logtools import getLogger
from parsing.base import ParserBackend

logger = getLogger()


class XbergBackend(ParserBackend):
    """Parsing backend that delegates extraction to a remote Xberg service."""

    def __init__(self):
        settings = get_settings()
        self._extract_url = f"{settings.xberg_url.rstrip('/')}/extract"
        self._timeout = settings.xberg_timeout
        logger.info(f"XbergBackend configured with URL {settings.xberg_url}")

    async def parse(self, file: UploadFile) -> str:
        async with timed_document_upload_stage("parser_file_read") as stage:
            file_bytes = await file.read()
            stage["upload_size_bytes"] = len(file_bytes)

        # Use a list-of-tuples for multipart fields so repeated "files" is supported.
        files = [
            (
                "files",
                (
                    file.filename,
                    file_bytes,
                    file.content_type or "application/octet-stream",
                ),
            )
        ]

        async with timed_document_upload_stage(
            "xberg_http_request", upload_size_bytes=len(file_bytes)
        ) as stage:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    self._extract_url, files=files, timeout=self._timeout
                )
            stage["http_status_code"] = response.status_code
            stage["response_size_bytes"] = len(response.content)

        if response.is_error:
            logger.error(
                "Xberg returned status %s for %s. Response body: %s",
                response.status_code,
                self._extract_url,
                response.text,
            )

        response.raise_for_status()

        async with timed_document_upload_stage(
            "xberg_response_decode", http_status_code=response.status_code
        ) as stage:
            payload = response.json()
            parser_error_count = 0

            # Xberg >= 1.0 returns {"results": [...], "errors": [...], "summary": {...}}.
            if isinstance(payload, dict):
                results = payload.get("results", [])
                errors = payload.get("errors") or []
                parser_error_count = len(errors)
                if errors:
                    logger.warning("Xberg reported extraction errors: %s", errors)
            elif isinstance(payload, list):
                # Backward compatibility with older list-shaped responses.
                results = payload
            else:
                logger.warning(
                    "Unexpected Xberg response shape: %s", type(payload).__name__
                )
                results = []
            stage["result_count"] = len(results)
            stage["parser_error_count"] = parser_error_count

        async with timed_document_upload_stage(
            "xberg_text_assembly", result_count=len(results)
        ) as stage:
            content = "\n\n".join(r["content"] for r in results if r.get("content"))
            stage["extracted_characters"] = len(content)
        return content
