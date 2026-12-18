import json
from time import monotonic

import httpx
from anyio import current_effective_deadline, to_thread
from fastapi import UploadFile

from config.settings import get_settings
from core.logtools import getLogger
from parsing.base import ParserBackend, ParserResponseError

logger = getLogger()


class XbergBackend(ParserBackend):
    """Parsing backend that delegates extraction to a remote Xberg service."""

    def __init__(self):
        settings = get_settings()
        self._extract_url = f"{settings.xberg_url.rstrip('/')}/extract"
        self._timeout = settings.xberg_timeout
        self.output_format = settings.xberg_output_format
        logger.info(f"XbergBackend configured with URL {settings.xberg_url}")

    async def parse(self, file: UploadFile) -> str:
        """Extract text; callers own the wall-clock deadline (upload or /parse)."""
        max_response_bytes = get_settings().documents.parser_response_max_bytes
        file_bytes = await file.read()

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

        async with httpx.AsyncClient() as client:
            async with client.stream(
                "POST",
                self._extract_url,
                files=files,
                data={"output_format": self.output_format},
                timeout=self._timeout,
                # The response cap must bound decoded bytes, so refuse compression:
                # httpx decompresses each block before handing it to this loop.
                headers={"Accept-Encoding": "identity"},
            ) as response:
                response.raise_for_status()
                # Requesting identity encoding is not enough: httpx decodes any
                # response encoding before yielding a chunk, which would allocate
                # past the cap. Refuse an encoded body instead.
                encoding = (
                    response.headers.get("content-encoding", "identity").strip().lower()
                )
                if encoding not in ("", "identity"):
                    logger.error(
                        "Xberg returned an unsupported content encoding: %s", encoding
                    )
                    raise ParserResponseError(
                        "Xberg returned an unsupported content encoding"
                    )
                response_body = bytearray()
                async for chunk in response.aiter_bytes():
                    if len(response_body) + len(chunk) > max_response_bytes:
                        raise ParserResponseError(
                            "Xberg response exceeds the byte limit"
                        )
                    response_body.extend(chunk)

        # Off the event loop, but not abandoned on cancellation: the response cap
        # bounds this work, and abandoned threads would pile up after timeouts.
        try:
            payload = await to_thread.run_sync(json.loads, response_body)
            text = await to_thread.run_sync(_extract_text, payload)
        except (ValueError, TypeError, KeyError) as exc:
            # HTTP 200 with an undecodable or malformed body is an upstream fault,
            # not a server error in this service.
            raise ParserResponseError("Xberg returned an invalid response") from exc
        # A decode thread cannot be interrupted, so a result that only arrives
        # after the caller's deadline must fail instead of reporting success.
        if monotonic() >= current_effective_deadline():
            raise TimeoutError
        return text


def _extract_text(payload: object) -> str:
    """Accept both Xberg response formats and reject malformed entries."""

    # Xberg >= 1.0 returns {"results": [...], "errors": [...], "summary": {...}}.
    if isinstance(payload, dict):
        results = payload.get("results", [])
        errors = payload.get("errors") or []
        if errors:
            logger.warning("Xberg reported extraction errors: %s", errors)
    elif isinstance(payload, list):
        # Backward compatibility with older list-shaped responses.
        results = payload
    else:
        logger.warning("Unexpected Xberg response shape: %s", type(payload).__name__)
        return ""

    # A non-list "results" or a non-object entry (e.g. {"results": [null]}) is a
    # malformed upstream response, not a document without text.
    if not isinstance(results, list):
        raise TypeError("Xberg results must be a list")
    contents: list[str] = []
    for result in results:
        if not isinstance(result, dict):
            raise TypeError("Xberg results must be objects")
        content = result.get("content")
        if content:
            contents.append(content)
    return "\n\n".join(contents)
