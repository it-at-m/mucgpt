"""Structured, privacy-conscious timing logs for document uploads."""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from time import perf_counter
from typing import Any

from core.logtools import getLogger

_logger = getLogger()


def log_document_upload_event(event: str, **fields: Any) -> None:
    """Emit one structured upload event without document or user content."""
    _logger.info(
        "Document upload event: %s",
        event,
        extra={"upload_event": event, **fields},
    )


@asynccontextmanager
async def timed_document_upload_stage(
    stage: str, **fields: Any
) -> AsyncGenerator[dict[str, Any]]:
    """Log a stage's start, duration, and success/failure around its work."""
    started_at = perf_counter()
    log_document_upload_event("stage_started", stage=stage, **fields)
    result_fields: dict[str, Any] = {}
    try:
        yield result_fields
    except BaseException as exc:
        completed_fields = {
            **fields,
            **result_fields,
            "duration_ms": round((perf_counter() - started_at) * 1000, 1),
            "error_type": type(exc).__name__,
        }
        log_document_upload_event(
            "stage_failed",
            stage=stage,
            **completed_fields,
        )
        raise
    else:
        completed_fields = {
            **fields,
            **result_fields,
            "duration_ms": round((perf_counter() - started_at) * 1000, 1),
        }
        log_document_upload_event(
            "stage_completed",
            stage=stage,
            **completed_fields,
        )
