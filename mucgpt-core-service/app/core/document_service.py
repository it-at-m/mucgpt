import asyncio
import hashlib
import json
from collections.abc import AsyncGenerator, Awaitable, Callable, Generator, Sequence
from contextlib import asynccontextmanager, contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from time import monotonic
from typing import Any, Literal, get_args
from uuid import UUID, uuid4

from anyio import (
    CancelScope,
    current_effective_deadline,
    fail_after,
    sleep,
    to_thread,
)
from fastapi import UploadFile
from psycopg.errors import QueryCanceled
from psycopg_pool import PoolTimeout
from sqlalchemy.exc import DBAPIError
from sqlalchemy.exc import TimeoutError as SATimeoutError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from config.settings import (
    ClassificationsConfig,
    DocumentConfig,
    SensitiveContentGuardrailConfig,
    get_settings,
)
from core.auth_models import AuthenticationResult
from core.classification_policy import (
    current_catalog,
    get_policy_version_config,
    get_policy_version_configs,
)
from core.document_errors import (
    DocumentOperationTimeoutError,
    is_statement_timeout,
    is_too_many_connections,
)
from core.logtools import getLogger
from core.virtual_file_system_helper import (
    DocumentStoreWriteFencedError,
    delete_document_key,
    document_store_write,
    get_document_path,
    get_document_review_storage_key,
    get_document_storage_key,
    is_document_storage_key,
    read_document_storage_text,
)
from database.database_models import Document
from database.document_catalog import DocumentCatalogManager
from database.document_lock import (
    LOCK_TIMEOUT_SECONDS,
    RETRY_SECONDS,
    document_work_lock,
)
from database.document_repo import DOCUMENT_LIMIT, DocumentRepository
from guardrails.sensitive_content import (
    SensitiveContentFinding,
    SensitiveContentOccurrence,
    SensitiveContentReport,
    scan_text,
)
from guardrails.sensitive_content.models import SensitiveContentCategory
from parsing.factory import get_parser

logger = getLogger()
_SENSITIVE_CONTENT_CATEGORIES = frozenset(get_args(SensitiveContentCategory))

# Keep references to queued storage writes and their cleanup tasks until settled.
_background_tasks: set[asyncio.Task[None]] = set()


def _consume_task_result(task: asyncio.Task[Any]) -> None:
    """Mark a retained task's result as observed so asyncio does not warn."""
    if not task.cancelled():
        task.exception()


class InvalidDocumentUploadError(ValueError):
    """The filename or upload body is invalid."""


class DocumentSizeExceededError(ValueError):
    """The upload or extracted text exceeds its configured byte bound."""


class InvalidDocumentTextError(ValueError):
    """Extraction produced empty or invalid UTF-8 text."""


class EmptyDocumentExtractionError(InvalidDocumentTextError):
    """No usable text was extracted; keep distinct for future UX error mapping.

    Image-only/scanned PDFs without OCR are one possible cause, not a diagnosis
    that can be established from an empty response alone.
    """


class DocumentProcessingDisabledError(RuntimeError):
    """No extraction backend is configured."""


class DocumentClassificationError(ValueError):
    """A required source or final document classification is disallowed."""

    def __init__(self, message: str, *, reason: str | None = None) -> None:
        super().__init__(message)
        # Machine-readable cause for clients that must explain the state without
        # re-implementing catalog policy (see ``document_classification_issue``).
        self.reason = reason


# Why a stored classification no longer permits attaching a document. Clients
# use this instead of re-deriving catalog policy from the level ids.
DocumentClassificationIssue = Literal["unclassified", "removed", "retired", "reranked"]


class DocumentStorageError(RuntimeError):
    """The body write or catalog finalization did not succeed."""


@asynccontextmanager
async def document_deadline(timeout: float, operation: str) -> AsyncGenerator[None]:
    """Bound a whole document operation and report expiry as a public error.

    Database timeouts are normalized too: the catalog engine's statement limit
    and a pool that cannot supply a connection are expiry, not an internal
    error, so the app reports them as a retryable 429.
    """
    started = monotonic()
    try:
        with fail_after(timeout):
            yield
    except TimeoutError as exc:
        phase = getattr(exc, "phase", operation)
        logger.warning(
            "Document %s timed out after %.2fs (limit %.2fs)",
            phase,
            monotonic() - started,
            getattr(exc, "timeout", timeout),
        )
        raise DocumentOperationTimeoutError(f"Document {phase} timed out.") from exc
    except (SATimeoutError, PoolTimeout) as exc:
        logger.warning(
            "Document %s could not acquire a database connection in time", operation
        )
        raise DocumentOperationTimeoutError(f"Document {operation} timed out.") from exc
    except QueryCanceled as exc:
        # The fenced body write runs on psycopg, where the server's statement
        # limit surfaces as this error rather than a SQLAlchemy wrapper.
        logger.warning(
            "Document %s hit the database statement timeout after %.2fs",
            operation,
            monotonic() - started,
        )
        raise DocumentOperationTimeoutError(f"Document {operation} timed out.") from exc
    except DBAPIError as exc:
        if not is_statement_timeout(exc):
            raise
        logger.warning(
            "Document %s hit the database statement timeout after %.2fs",
            operation,
            monotonic() - started,
        )
        raise DocumentOperationTimeoutError(f"Document {operation} timed out.") from exc


@contextmanager
def shielded_within_deadline() -> Generator[None]:
    """Shield operation phases from caller cancellation without hiding deadlines."""
    with CancelScope(shield=True, deadline=current_effective_deadline()) as scope:
        yield
    if scope.cancelled_caught:
        raise TimeoutError


def operation_deadline() -> float | None:
    """Return this operation's absolute deadline, or None when unbounded."""
    deadline = current_effective_deadline()
    return None if deadline == float("inf") else deadline


def earliest_live_upload(settings: DocumentConfig) -> datetime:
    """Return the reservation time before which no upload can still be running."""
    return datetime.now(UTC) - timedelta(seconds=settings.ingestion_timeout)


def create_initial_excerpt(
    text: str,
    settings: DocumentConfig,
    occurrences: Sequence[dict[str, Any]] = (),
) -> str:
    """Return first N characters of the document text to inject into system prompt"""
    if occurrences:
        # Redacting before slicing prevents a later finding from shifting into
        # the excerpt when an earlier replacement shortens the text.
        text = _redact_occurrences(
            text, list(occurrences), set(range(len(occurrences)))
        )
    return text[: settings.preview_max_chars]


class InvalidDocumentSelectionError(ValueError):
    """A selection contains invalid IDs or exceeds the library limit."""


class DocumentUnavailableError(ValueError):
    """An explicit selection includes an unavailable document, without owner details."""


class DocumentProcessingError(ValueError):
    """Public deletion cannot interrupt processing or another active document operation."""


class GuardrailConfirmationRequired(ValueError):
    def __init__(self, findings: list[dict[str, Any]], fingerprint: str):
        super().__init__("Guardrail confirmation required")
        self.findings = findings
        self.fingerprint = fingerprint


class DocumentReviewUnavailableError(ValueError):
    """The document cannot be reviewed by this owner in its current state."""


class DocumentReviewConflictError(ValueError):
    """The document or scan changed since the user's review snapshot."""


class InvalidDocumentReviewDecisionsError(ValueError):
    """Review decisions do not cover the current set of occurrences."""


class DocumentScanError(RuntimeError):
    pass


@dataclass(frozen=True)
class SensitiveContentGuardrail:
    occurrences: tuple[SensitiveContentOccurrence, ...] | None
    legacy_findings: tuple[SensitiveContentFinding, ...] | None = None
    confirmed_at: datetime | None = None
    redacted: bool = False
    edited: bool = False
    edited_by: str | None = None
    edited_at: datetime | None = None

    @property
    def findings(self) -> tuple[SensitiveContentFinding, ...] | None:
        if self.occurrences is not None:
            return SensitiveContentReport(occurrences=self.occurrences).findings
        return self.legacy_findings


NOT_SCANNED = SensitiveContentGuardrail(occurrences=None)


@dataclass(frozen=True)
class DocumentGuardrails:
    sensitive_content: SensitiveContentGuardrail = NOT_SCANNED


def _sensitive_content_guardrail(
    data: dict[str, Any] | None,
) -> SensitiveContentGuardrail:
    if data is None:
        return NOT_SCANNED
    occurrences = data.get("occurrences")
    legacy_findings = data.get("legacy_findings")
    if (
        occurrences is None
        and not legacy_findings
        and data.get("coverage") != "complete"
    ):
        legacy_findings = None
    return SensitiveContentGuardrail(
        occurrences=None
        if occurrences is None
        else tuple(
            SensitiveContentOccurrence.model_validate(item) for item in occurrences
        ),
        legacy_findings=None
        if legacy_findings is None
        else tuple(
            SensitiveContentFinding.model_validate(item) for item in legacy_findings
        ),
        confirmed_at=data.get("confirmed_at"),
        redacted=bool(data.get("redacted", False)),
        edited=bool(data.get("edited", False)),
        edited_by=data.get("edited_by"),
        edited_at=data.get("edited_at"),
    )


def _stored_guardrails(row: Document) -> DocumentGuardrails:
    return DocumentGuardrails(
        sensitive_content=_sensitive_content_guardrail(
            None if row.guardrails is None else row.guardrails.get("sensitive_content")
        )
    )


def scan_document_text(
    text: str, settings: SensitiveContentGuardrailConfig
) -> SensitiveContentReport | None:
    if not settings.enabled:
        return None
    try:
        return scan_text(
            text,
            ignored_email_domains=settings.ignored_email_domains,
            disabled_categories=settings.disabled_categories,
        )
    except Exception:
        raise DocumentScanError("Document scan failed. Retry upload.") from None


def _document_sensitive_content_config(
    settings: DocumentConfig,
    guardrail_configs: dict[str, SensitiveContentGuardrailConfig],
) -> SensitiveContentGuardrailConfig:
    """Resolve the single currently supported document guardrail by configured ID."""
    if len(settings.guardrails) > 1:
        raise ValueError("Only one document guardrail is currently supported")
    if not settings.guardrails:
        return SensitiveContentGuardrailConfig(enabled=False)
    guardrail_id = settings.guardrails[0]
    try:
        return guardrail_configs[guardrail_id]
    except KeyError:
        raise ValueError(
            f"Document guardrail ID {guardrail_id!r} is not configured"
        ) from None


def validate_document_text(text: str, settings: DocumentConfig) -> None:
    """Enforce the same nonempty, NUL-free UTF-8 byte limits on every revision."""
    if not isinstance(text, str):
        raise InvalidDocumentTextError("Document extraction must return text")
    if not text.strip():
        raise EmptyDocumentExtractionError(
            "Document extraction returned no usable text"
        )
    if "\x00" in text:
        raise InvalidDocumentTextError(
            "Document extraction must not contain NUL characters"
        )
    if len(text) > settings.max_text_bytes:
        raise DocumentSizeExceededError("Extracted text exceeds the byte limit")
    try:
        size = len(text.encode("utf-8"))
    except UnicodeEncodeError:
        raise InvalidDocumentTextError(
            "Document extraction must be valid UTF-8 text"
        ) from None
    if size > settings.max_text_bytes:
        raise DocumentSizeExceededError("Extracted text exceeds the byte limit")


def confirmation_fingerprint(
    owner: str, filename: str, text: str, occurrences: list[dict[str, Any]]
) -> str:
    payload = json.dumps(
        [2, owner, filename, text, occurrences],
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
    )
    return "v2-" + hashlib.sha256(payload.encode()).hexdigest()


@dataclass(frozen=True)
class SelectedDocument:
    id: str
    filename: str
    mime_type: str
    original_size: int
    text_length: int
    preview: str
    preview_kind: str
    path: str
    created_at: datetime
    guardrails: DocumentGuardrails = DocumentGuardrails()
    source_confidentiality_level_id: str | None = None
    source_personal_data_level_id: str | None = None
    source_policy_version_id: int | None = None
    confidentiality_level_id: str | None = None
    personal_data_level_id: str | None = None
    final_policy_version_id: int | None = None
    storage_key: str | None = field(default=None, repr=False)
    text_snapshot: str | None = field(default=None, repr=False)


@dataclass(frozen=True)
class PendingDocumentReviewReference:
    id: str
    filename: str


@dataclass(frozen=True)
class DocumentReviewSnapshot:
    id: str
    filename: str
    original_text: str
    text: str
    occurrences: tuple[SensitiveContentOccurrence, ...]
    findings: tuple[SensitiveContentFinding, ...]
    revision: str
    redacted: bool
    edited: bool
    edited_by: str | None = None
    edited_at: datetime | None = None
    source_confidentiality_level_id: str | None = None
    source_personal_data_level_id: str | None = None
    source_policy_version_id: int | None = None
    # False when the recorded source confidentiality level can no longer be
    # confirmed (removed, retired or re-ranked) and the owner must pick a
    # supported replacement at confirmation.
    source_confidentiality_usable: bool = True


def document_review_revision(
    owner: str,
    document_id: str,
    text: str,
    occurrences: list[dict[str, Any]],
) -> str:
    """Bind a review token to exact text and value-free scan output."""
    payload = json.dumps(
        [1, owner, document_id, text, occurrences],
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
    )
    return "r1-" + hashlib.sha256(payload.encode()).hexdigest()


def _classification_levels(dimension: str, config: ClassificationsConfig | None = None):
    """Read configured levels, tolerating older injected test settings objects."""
    if config is None:
        settings = get_settings()
        classifications = getattr(settings, "classifications", None)
    else:
        classifications = config
    scheme = getattr(classifications, dimension, None)
    levels = getattr(scheme, "levels", None)
    return levels if isinstance(levels, list) else []


def _find_classification_level(
    dimension: str,
    level_id: str | None,
    config: ClassificationsConfig | None = None,
):
    """Return the configured level or ``None`` without raising."""
    if not level_id:
        return None
    return next(
        (
            item
            for item in _classification_levels(dimension, config)
            if item.id == level_id
        ),
        None,
    )


def _classification_level(
    dimension: str,
    level_id: str | None,
    config: ClassificationsConfig | None = None,
):
    """Resolve a configured level, enforcing that unconfigured dimensions stay unset."""
    if not _classification_levels(dimension, config):
        return None
    if not level_id:
        raise DocumentClassificationError(
            f"A {dimension} classification is required.", reason="unclassified"
        )
    level = _find_classification_level(dimension, level_id, config)
    if level is None:
        raise DocumentClassificationError(
            f"The selected {dimension} classification is unknown.", reason="removed"
        )
    return level


def _recorded_source_confidentiality_is_usable(
    level_id: str,
    *,
    config: ClassificationsConfig | None,
    source_config: ClassificationsConfig | None,
) -> bool:
    """Whether a recorded source confidentiality level still means the same thing.

    A level the active catalog no longer offers, has retired, or has re-ranked
    can no longer be confirmed again: the owner must reclassify the document.
    """
    current = _find_classification_level("confidentiality", level_id, config)
    if current is None or not current.supported:
        return False
    recorded = _find_classification_level("confidentiality", level_id, source_config)
    return recorded is None or recorded.value == current.value


def _replacement_source_confidentiality(
    *,
    recorded_level_id: str,
    requested_level_id: str | None,
    config: ClassificationsConfig | None,
) -> str:
    """Resolve the owner-chosen replacement for an unusable source level.

    The owner must choose the replacement explicitly; the service never selects
    one. A level that the active catalog still contains must not be lowered.
    """
    if requested_level_id is None:
        raise DocumentClassificationError(
            "The recorded confidentiality classification is no longer available. "
            "Select a supported confidentiality classification again."
        )
    replacement = _find_classification_level(
        "confidentiality", requested_level_id, config
    )
    if replacement is None:
        raise DocumentClassificationError(
            "The selected confidentiality classification is unknown."
        )
    if not replacement.supported:
        raise DocumentClassificationError(
            "The replacement confidentiality classification is not supported."
        )
    recorded = _find_classification_level("confidentiality", recorded_level_id, config)
    if recorded is not None and replacement.value < recorded.value:
        raise DocumentClassificationError(
            "The replacement confidentiality classification cannot be lower than the "
            "recorded confidentiality level."
        )
    return replacement.id


def _validate_source_classifications(
    confidentiality_level_id: str | None,
    personal_data_level_id: str | None,
    *,
    allow_retired_confidentiality: bool = False,
    config: ClassificationsConfig | None = None,
    confidentiality_config: ClassificationsConfig | None = None,
    personal_data_config: ClassificationsConfig | None = None,
) -> tuple[str | None, str | None]:
    """Validate classifications before any source bytes are sent to the parser."""
    confidentiality = _classification_level(
        "confidentiality", confidentiality_level_id, confidentiality_config or config
    )
    if (
        confidentiality is not None
        and not confidentiality.supported
        and not allow_retired_confidentiality
    ):
        raise DocumentClassificationError(
            "The source confidentiality classification is not supported.",
            reason="retired",
        )

    personal_data = _classification_level(
        "personal_data", personal_data_level_id, personal_data_config or config
    )
    # Unsupported personal data may be removed during review. The final level
    # must still be supported before the document can be published or attached.
    return (
        confidentiality.id if confidentiality is not None else None,
        personal_data.id if personal_data is not None else None,
    )


def _validate_final_classifications(
    *,
    source_confidentiality_level_id: str | None,
    source_personal_data_level_id: str | None,
    confidentiality_level_id: str | None,
    personal_data_level_id: str | None,
    allow_retired_source: bool = False,
    config: ClassificationsConfig | None = None,
    source_confidentiality_config: ClassificationsConfig | None = None,
    source_personal_data_config: ClassificationsConfig | None = None,
    final_config: ClassificationsConfig | None = None,
) -> tuple[str | None, str | None, str | None, str | None]:
    """Validate the source snapshots and supported final levels under active policy.

    Each source dimension is resolved under the snapshot that recorded it.
    ``final_config`` is the snapshot a stored final classification was recorded
    under. Supplying it lets callers detect a final level whose rank changed
    even though its id and ``supported`` flag did not.
    """
    source_confidentiality_config = source_confidentiality_config or config
    source_personal_data_config = source_personal_data_config or config
    # A snapshot recorded before a dimension was configured cannot interpret a
    # level that only exists in the active catalog.
    if not _classification_levels(
        "confidentiality", source_confidentiality_config
    ) and _classification_levels("confidentiality", config):
        source_confidentiality_config = config
    if not _classification_levels(
        "personal_data", source_personal_data_config
    ) and _classification_levels("personal_data", config):
        source_personal_data_config = config
    source_confidentiality, source_personal_data = _validate_source_classifications(
        source_confidentiality_level_id,
        source_personal_data_level_id,
        allow_retired_confidentiality=allow_retired_source,
        confidentiality_config=source_confidentiality_config,
        personal_data_config=source_personal_data_config,
    )
    confidentiality_levels = _classification_levels("confidentiality", config)
    confidentiality = _find_classification_level(
        "confidentiality", confidentiality_level_id, config
    )
    if confidentiality is not None:
        if not confidentiality.supported:
            raise DocumentClassificationError(
                "The final confidentiality classification is not supported.",
                reason="retired",
            )
        source = _classification_level(
            "confidentiality", source_confidentiality, source_confidentiality_config
        )
        if source is None:
            raise DocumentClassificationError(
                "A source confidentiality classification is required.",
                reason="unclassified",
            )
        if confidentiality.id != source.id:
            raise DocumentClassificationError(
                "Confidentiality cannot be changed during document review."
            )
        if confidentiality.value != source.value:
            raise DocumentClassificationError(
                "The source confidentiality level changed meaning; classify the "
                "document again before it can be published.",
                reason="reranked",
            )
    elif confidentiality_levels:
        if confidentiality_level_id is not None:
            raise DocumentClassificationError(
                "The selected confidentiality classification is unknown.",
                reason="removed",
            )
        raise DocumentClassificationError(
            "A final confidentiality classification is required.",
            reason="unclassified",
        )

    personal_data = _find_classification_level(
        "personal_data", personal_data_level_id, config
    )
    if personal_data is not None and not personal_data.supported:
        raise DocumentClassificationError(
            "The final personal-data classification is not supported.",
            reason="retired",
        )
    if personal_data is not None and final_config is not None:
        # The final personal-data level may differ from the source, so its
        # meaning can only be compared with the snapshot that recorded it.
        recorded_personal_data = _find_classification_level(
            "personal_data", personal_data.id, final_config
        )
        if (
            recorded_personal_data is not None
            and recorded_personal_data.value != personal_data.value
        ):
            raise DocumentClassificationError(
                "The recorded personal-data classification changed meaning; "
                "classify the document again before it can be attached.",
                reason="reranked",
            )
    if _classification_levels("personal_data", config) and personal_data is None:
        if personal_data_level_id is not None:
            raise DocumentClassificationError(
                "The selected personal-data classification is unknown.",
                reason="removed",
            )
        raise DocumentClassificationError(
            "A final personal-data classification is required.",
            reason="unclassified",
        )
    return (
        source_confidentiality,
        source_personal_data,
        confidentiality.id if confidentiality is not None else None,
        personal_data.id if personal_data is not None else None,
    )


def _source_snapshot_ids(row: Document) -> tuple[int | None, int | None]:
    """The snapshot ids that give each recorded source level its meaning."""
    shared = row.source_policy_version_id
    return (
        row.source_confidentiality_policy_version_id or shared,
        row.source_personal_data_policy_version_id or shared,
    )


def _resolve_source_snapshot(
    *,
    dimension: str,
    level_id: str | None,
    recorded_version_id: int | None,
    recorded_config: ClassificationsConfig | None,
    active_version_id: int | None,
    active_config: ClassificationsConfig | None,
) -> tuple[int | None, ClassificationsConfig | None]:
    """Pick the snapshot that gives one recorded source level its meaning.

    The snapshot a level was recorded under wins even when the active catalog
    re-ranked the same id. Only when that snapshot cannot interpret the id at
    all does the active snapshot take over; a level no catalog knows is refused
    instead of being guessed.
    """
    if level_id is None:
        return recorded_version_id, recorded_config or active_config
    if _find_classification_level(dimension, level_id, recorded_config) is not None:
        return recorded_version_id, recorded_config
    if _find_classification_level(dimension, level_id, active_config) is not None:
        return active_version_id, active_config
    if not _classification_levels(
        dimension, recorded_config
    ) and not _classification_levels(dimension, active_config):
        # A disabled dimension cannot constrain its ids; keep what was recorded.
        return recorded_version_id, recorded_config or active_config
    raise DocumentClassificationError(
        "A recorded source classification is no longer available in the active "
        "catalog. Restore the level before this document can be published.",
        reason="removed",
    )


def document_classification_issue(
    *,
    source_confidentiality_level_id: str | None,
    source_personal_data_level_id: str | None,
    confidentiality_level_id: str | None,
    personal_data_level_id: str | None,
    config: ClassificationsConfig | None = None,
    source_confidentiality_config: ClassificationsConfig | None = None,
    source_personal_data_config: ClassificationsConfig | None = None,
    final_config: ClassificationsConfig | None = None,
) -> DocumentClassificationIssue | None:
    """Why a stored classification blocks attachment, or ``None`` when usable.

    Uses the same validation the attach path enforces, so clients never have to
    re-derive catalog policy from the level ids.
    """
    try:
        _validate_final_classifications(
            source_confidentiality_level_id=source_confidentiality_level_id,
            source_personal_data_level_id=source_personal_data_level_id,
            confidentiality_level_id=confidentiality_level_id,
            personal_data_level_id=personal_data_level_id,
            allow_retired_source=True,
            config=config,
            source_confidentiality_config=source_confidentiality_config,
            source_personal_data_config=source_personal_data_config,
            final_config=final_config,
        )
    except DocumentClassificationError as exc:
        reason = exc.reason
        if reason in {"unclassified", "removed", "retired", "reranked"}:
            return reason
        return "unclassified"
    return None


def _redact_occurrences(
    text: str, occurrences: list[dict[str, Any]], indices: set[int]
) -> str:
    spans: list[tuple[int, int, set[str]]] = []
    for index in sorted(indices):
        occurrence = occurrences[index]
        start, end = occurrence["start"], occurrence["end"]
        if not (isinstance(start, int) and isinstance(end, int)) or not (
            0 <= start < end <= len(text)
        ):
            raise DocumentReviewConflictError("Review locations are no longer valid.")
        category = occurrence.get("category")
        categories = (
            {category}
            if isinstance(category, str) and category in _SENSITIVE_CONTENT_CATEGORIES
            else set()
        )
        spans.append((start, end, categories))
    merged: list[tuple[int, int, set[str]]] = []
    for start, end, categories in sorted(spans, key=lambda span: (span[0], span[1])):
        if merged and start < merged[-1][1]:
            previous_start, previous_end, previous_categories = merged[-1]
            merged[-1] = (
                previous_start,
                max(previous_end, end),
                previous_categories | categories,
            )
        else:
            merged.append((start, end, categories))

    # A selected span can overlap another finding that the user did not select.
    # The overlapping text is still removed, so retain all entity types in the
    # marker rather than implying that only one kind of value was redacted.
    ordered_occurrences = sorted(
        (
            occurrence
            for occurrence in occurrences
            if isinstance(occurrence.get("start"), int)
            and isinstance(occurrence.get("end"), int)
        ),
        key=lambda occurrence: (occurrence["start"], occurrence["end"]),
    )
    occurrence_index = 0
    for group_index, (start, end, categories) in enumerate(merged):
        combined_categories = set(categories)
        while (
            occurrence_index < len(ordered_occurrences)
            and ordered_occurrences[occurrence_index]["end"] <= start
        ):
            occurrence_index += 1
        candidate_index = occurrence_index
        while (
            candidate_index < len(ordered_occurrences)
            and ordered_occurrences[candidate_index]["start"] < end
        ):
            occurrence = ordered_occurrences[candidate_index]
            other_start, other_end = occurrence.get("start"), occurrence.get("end")
            category = occurrence.get("category")
            if (
                isinstance(other_start, int)
                and isinstance(other_end, int)
                and start < other_end
                and end > other_start
                and isinstance(category, str)
                and category in _SENSITIVE_CONTENT_CATEGORIES
            ):
                combined_categories.add(category)
            candidate_index += 1
        merged[group_index] = (start, end, combined_categories)

    parts: list[str] = []
    cursor = 0
    for start, end, categories in merged:
        label = ", ".join(category.upper() for category in sorted(categories))
        marker = f"[REDACTED: {label}]" if label else "[REDACTED]"
        parts.extend((text[cursor:start], marker))
        cursor = end
    parts.append(text[cursor:])
    return "".join(parts)


@dataclass(frozen=True)
class DocumentSelection:
    documents: tuple[SelectedDocument, ...]
    unavailable_ids: tuple[str, ...]

    @property
    def document_ids(self) -> tuple[str, ...]:
        return tuple(document.id for document in self.documents)

    @property
    def allowed_paths(self) -> tuple[str, ...]:
        return tuple(document.path for document in self.documents)


@dataclass(frozen=True)
class LibraryDocument:
    id: str
    filename: str
    mime_type: str
    original_size: int
    text_length: int | None
    preview: str | None
    preview_kind: str | None
    path: str
    status: str
    created_at: datetime
    guardrails: DocumentGuardrails = DocumentGuardrails()
    source_confidentiality_level_id: str | None = None
    source_personal_data_level_id: str | None = None
    source_policy_version_id: int | None = None
    confidentiality_level_id: str | None = None
    personal_data_level_id: str | None = None
    final_policy_version_id: int | None = None
    # Attachment state, computed from the stored classification under the active
    # catalog. ``None`` for entries that cannot be attached yet by status.
    attachable: bool | None = None
    classification_issue: DocumentClassificationIssue | None = None


def _selected_document(row: Document) -> SelectedDocument:
    """Build the selected-document contract from a ready catalog row."""
    if row.text_length is None or row.preview is None or row.preview_kind is None:
        raise DocumentStorageError("Ready document metadata is incomplete")
    return SelectedDocument(
        id=row.id,
        filename=row.filename,
        mime_type=row.mime_type,
        original_size=row.original_size,
        text_length=row.text_length,
        preview=row.preview,
        preview_kind=row.preview_kind,
        path=get_document_path(row.id),
        created_at=row.created_at,
        guardrails=_stored_guardrails(row),
        source_confidentiality_level_id=row.source_confidentiality_level_id,
        source_personal_data_level_id=row.source_personal_data_level_id,
        source_policy_version_id=row.source_policy_version_id,
        confidentiality_level_id=row.confidentiality_level_id,
        personal_data_level_id=row.personal_data_level_id,
        final_policy_version_id=row.final_policy_version_id,
        storage_key=row.storage_key,
    )


class DocumentLibraryService:
    """User library operations with independently owned catalog sessions."""

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession] | None = None,
    ):
        self.session_factory = (
            session_factory
            if session_factory is not None
            else DocumentCatalogManager.get_session_factory()
        )

    async def list_documents(
        self, user_info: AuthenticationResult
    ) -> list[LibraryDocument]:
        """List metadata in catalog order without accessing filesystem bodies."""
        async with self.session_factory() as session:
            rows = await DocumentRepository(session).list_documents(user_info.user_id)
            policy = current_catalog(get_settings())
            snapshot_configs = await get_policy_version_configs(
                session,
                {
                    version_id
                    for row in rows
                    for version_id in (
                        *_source_snapshot_ids(row),
                        row.final_policy_version_id,
                    )
                },
            )
            documents: list[LibraryDocument] = []
            for row in rows:
                attachable: bool | None = None
                issue: DocumentClassificationIssue | None = None
                if row.status == "ready":
                    (source_confidentiality_version, source_personal_data_version) = (
                        _source_snapshot_ids(row)
                    )
                    issue = document_classification_issue(
                        source_confidentiality_level_id=(
                            row.source_confidentiality_level_id
                        ),
                        source_personal_data_level_id=(
                            row.source_personal_data_level_id
                        ),
                        confidentiality_level_id=row.confidentiality_level_id,
                        personal_data_level_id=row.personal_data_level_id,
                        config=policy.config,
                        source_confidentiality_config=(
                            snapshot_configs.get(source_confidentiality_version)
                            or policy.config
                        ),
                        source_personal_data_config=(
                            snapshot_configs.get(source_personal_data_version)
                            or policy.config
                        ),
                        final_config=snapshot_configs.get(row.final_policy_version_id),
                    )
                    attachable = issue is None
                documents.append(
                    LibraryDocument(
                        id=row.id,
                        filename=row.filename,
                        mime_type=row.mime_type,
                        original_size=row.original_size,
                        text_length=row.text_length if row.status == "ready" else None,
                        preview=row.preview if row.status == "ready" else None,
                        preview_kind=row.preview_kind
                        if row.status == "ready"
                        else None,
                        path=get_document_path(row.id),
                        status=row.status,
                        created_at=row.created_at,
                        guardrails=_stored_guardrails(row),
                        source_confidentiality_level_id=(
                            row.source_confidentiality_level_id
                        ),
                        source_personal_data_level_id=(
                            row.source_personal_data_level_id
                        ),
                        source_policy_version_id=row.source_policy_version_id,
                        confidentiality_level_id=row.confidentiality_level_id,
                        personal_data_level_id=row.personal_data_level_id,
                        final_policy_version_id=row.final_policy_version_id,
                        attachable=attachable,
                        classification_issue=issue,
                    )
                )
            return documents

    async def delete_document(
        self, user_info: AuthenticationResult, document_id: str
    ) -> None:
        """Hide -> delete exact body -> free slot, retaining deleting rows on failure."""
        document_id = str(UUID(document_id))
        started_at = monotonic()
        # Finish an authorized deletion even if its HTTP caller disconnects.
        with CancelScope(shield=True):
            async with document_deadline(
                get_settings().documents.deletion_timeout, "deletion"
            ):
                # Check ownership before attempting a lock, so foreign IDs remain
                # unavailable even when their workers are active.
                async with self.session_factory() as session:
                    document = await DocumentRepository(session).get_document(
                        user_info.user_id, document_id
                    )
                    if document is None:
                        raise DocumentUnavailableError("Document is unavailable.")
                async with document_work_lock(
                    self.session_factory, document_id
                ) as acquired:
                    if not acquired:
                        raise DocumentProcessingError(
                            "Document is busy. Retry deletion."
                        )

                    async with self.session_factory.begin() as session:
                        repository = DocumentRepository(session)
                        # Recheck after acquisition: another worker may have finished.
                        document = await repository.get_document(
                            user_info.user_id, document_id
                        )
                        if document is None:
                            raise DocumentUnavailableError("Document is unavailable.")
                        candidate_keys = {
                            document.storage_key,
                            *(document.retired_storage_keys or []),
                        }
                        review_state = document.review_state or {}
                        candidate_keys.update(
                            key
                            for key in (
                                review_state.get("draft_storage_key"),
                                review_state.get("original_storage_key"),
                                *(review_state.get("draft_cleanup_keys") or []),
                            )
                            if isinstance(key, str)
                        )
                        if any(
                            not isinstance(key, str)
                            or not is_document_storage_key(document_id, key)
                            for key in candidate_keys
                        ):
                            raise DocumentStorageError(
                                "Document storage key is inconsistent"
                            )
                        # Uploads parse without this lock, so reject deletion while
                        # one may still be running. Older rows are stale.
                        if await repository.upload_in_progress(
                            user_info.user_id,
                            document_id,
                            earliest_live_upload(get_settings().documents),
                        ):
                            raise DocumentProcessingError(
                                "Document is busy. Retry deletion."
                            )
                        if not await repository.mark_deleting(
                            user_info.user_id, document_id, allow_processing=True
                        ):
                            raise DocumentUnavailableError("Document is unavailable.")
                        storage_keys = candidate_keys

                    # No database transaction spans the store operation. Missing bodies are
                    # already cleaned up, so retries use the same idempotent exact-key delete.
                    for storage_key in storage_keys:
                        await delete_document_key(
                            user_info.user_id, document_id, storage_key
                        )
                    async with self.session_factory.begin() as session:
                        await DocumentRepository(session).remove_after_cleanup(
                            user_info.user_id, document_id
                        )
        logger.info("Document deletion completed in %.2fs", monotonic() - started_at)


class DocumentIngestionService:
    """Ingest using server authentication and independently committed catalog phases.

    Does not commit a selection repository's caller-owned session. Original files
    remain caller-owned and are never persisted. Accepted extraction is stored
    verbatim: no stripping, line wrapping, or newline/Unicode normalization.
    """

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession] | None = None,
        settings: DocumentConfig | None = None,
        guardrail_configs: dict[str, SensitiveContentGuardrailConfig] | None = None,
    ):
        configured_settings = get_settings()
        self.guardrail_configs = (
            guardrail_configs
            if guardrail_configs is not None
            else configured_settings.guardrails
        )
        self.session_factory = (
            session_factory
            if session_factory is not None
            else DocumentCatalogManager.get_session_factory()
        )
        self.settings = (
            settings if settings is not None else configured_settings.documents
        )
        self.sensitive_content_guardrail = _document_sensitive_content_config(
            self.settings, self.guardrail_configs
        )

    async def ingest_document(
        self,
        user_info: AuthenticationResult,
        file: UploadFile,
        confirmation: str | None = None,
        source_confidentiality_level_id: str | None = None,
        source_personal_data_level_id: str | None = None,
    ) -> SelectedDocument | PendingDocumentReviewReference:
        async with document_deadline(self.settings.ingestion_timeout, "ingestion"):
            return await self._ingest_document(
                user_info,
                file,
                confirmation,
                source_confidentiality_level_id,
                source_personal_data_level_id,
            )

    async def _catalog_transaction[T](
        self, operation: Callable[[DocumentRepository], Awaitable[T]]
    ) -> T:
        """Run one catalog transaction, waiting briefly for a free connection.

        A rejected connection means that nothing ran, so the retry is safe. Without
        it, a database that is full for a moment would discard a parsed upload.
        """
        give_up_at = monotonic() + LOCK_TIMEOUT_SECONDS
        while True:
            try:
                async with self.session_factory.begin() as session:
                    return await operation(DocumentRepository(session))
            except DBAPIError as exc:
                if not is_too_many_connections(exc) or monotonic() >= give_up_at:
                    raise
            await sleep(RETRY_SECONDS)

    async def _ingest_document(
        self,
        user_info: AuthenticationResult,
        file: UploadFile,
        confirmation: str | None = None,
        source_confidentiality_level_id: str | None = None,
        source_personal_data_level_id: str | None = None,
    ) -> SelectedDocument | PendingDocumentReviewReference:
        """Reserve -> parse -> validate/excerpt -> store -> publish ready metadata.

        Exceptions from the existing parser retain their type for future HTTP
        mapping. Cancellation is compensated too. Cleanup failure retains a
        tracked, capacity-occupying row and logs its ID for later reconciliation.
        """
        filename = file.filename
        if not filename or not filename.strip() or len(filename) > 255:
            raise InvalidDocumentUploadError(
                "A filename of at most 255 characters is required"
            )
        policy = current_catalog(get_settings())
        source_confidentiality_level_id, source_personal_data_level_id = (
            _validate_source_classifications(
                source_confidentiality_level_id,
                source_personal_data_level_id,
                config=policy.config,
            )
        )
        # Xberg owns supported-format detection. Browser MIME types may be absent,
        # generic, or inaccurate; retain them for display rather than reject files.
        mime_type = (file.content_type or "").split(";", 1)[0].strip().lower()
        mime_type = mime_type or "application/octet-stream"
        if file.size is not None and file.size > self.settings.max_upload_bytes:
            raise DocumentSizeExceededError("Document upload exceeds the byte limit")
        parser = get_parser()
        if parser is None:
            raise DocumentProcessingDisabledError("Document processing is not enabled")
        original_size = await self._validate_upload_size(file)

        reserved_id = str(uuid4())
        document_id = None
        # Parsing can take minutes, so it runs without the work lock and its
        # PostgreSQL session. DocumentRepository.upload_in_progress
        # protects the row meanwhile.
        try:
            # Shield reservation publication so cancellation cannot lose a committed
            # row's ID before compensation can identify it.
            async def reserve(repository: DocumentRepository) -> None:
                nonlocal document_id
                document = await repository.reserve_document(
                    user_info.user_id,
                    filename=filename,
                    mime_type=mime_type,
                    original_size=original_size,
                    document_id=reserved_id,
                    source_confidentiality_level_id=source_confidentiality_level_id,
                    source_personal_data_level_id=source_personal_data_level_id,
                    source_policy_version_id=policy.version_id,
                    source_confidentiality_policy_version_id=policy.version_id,
                    source_personal_data_policy_version_id=policy.version_id,
                )
                document_id = document.id

            with shielded_within_deadline():
                await self._catalog_transaction(reserve)

            if document_id is None:
                raise DocumentStorageError("Document reservation was not published")

            text = await parser.parse(file)
            self._validate_text(text)
            # The guardrail scan only produces values used after this await, so
            # abandoning the worker on cancellation keeps the deadline hard. The
            # scan is bounded by max_text_bytes, so the thread ends soon.
            report = await to_thread.run_sync(
                scan_document_text,
                text,
                self.sensitive_content_guardrail,
                abandon_on_cancel=True,
            )
            occurrences = (
                None
                if report is None
                else [occurrence.model_dump() for occurrence in report.occurrences]
            )
            findings = (
                []
                if report is None
                else [finding.model_dump() for finding in report.findings]
            )
            # All uploads start in review, including clean text, so owners can
            # correct extraction errors before the body becomes attachable.
            draft_key = get_document_review_storage_key(document_id)
            revision = document_review_revision(
                user_info.user_id, document_id, text, occurrences or []
            )
            review_state = {
                "mode": "new",
                "draft_storage_key": draft_key,
                "original_storage_key": draft_key,
                "draft_cleanup_keys": [],
                "revision": revision,
                "occurrences": occurrences or [],
                "findings": findings,
                "scan_enabled": report is not None,
                "redacted": False,
                "edited": False,
                "edited_by": None,
                "edited_at": None,
                "edit_history": [],
                "decisions_revision": revision if not occurrences else None,
                "previous": None,
                "source_confidentiality_level_id": source_confidentiality_level_id,
                "source_personal_data_level_id": source_personal_data_level_id,
                "source_policy_version_id": policy.version_id,
            }
        except BaseException:
            if document_id is not None:
                await self._compensate_failed_upload(
                    user_info.user_id, document_id, set(), None
                )
            raise
        await self._store_review_draft(
            user_info.user_id, document_id, text, review_state
        )
        return PendingDocumentReviewReference(id=document_id, filename=filename)

    async def _store_review_draft(
        self,
        user_id: str,
        document_id: str,
        text: str,
        review_state: dict[str, Any],
    ) -> None:
        """Store and publish the parsed draft under the document's work lock."""
        draft_key = review_state["draft_storage_key"]
        written_keys: set[str] = set()
        write_task: asyncio.Task[Any] | None = None
        locked = False
        try:
            # A busy queue, or a rejected deletion briefly holding the lock, must not
            # discard minutes of parsing: only the ingestion deadline limits the wait.
            async with document_work_lock(
                self.session_factory,
                document_id,
                wait_timeout=self.settings.ingestion_timeout,
            ) as acquired:
                if not acquired:
                    raise DocumentStorageError(
                        "Document work lock could not be acquired"
                    )
                locked = True
                try:
                    # Record the planned key before its body exists: a hard kill between
                    # the write and review publication must stay discoverable from the
                    # catalog row alone.
                    with shielded_within_deadline():
                        if not await self._catalog_transaction(
                            lambda repository: (
                                repository.record_processing_review_draft_key(
                                    user_id, document_id, draft_key
                                )
                            )
                        ):
                            raise DocumentStorageError(
                                "Document review could not be started"
                            )
                    written_keys.add(draft_key)
                    write_task = asyncio.create_task(
                        document_store_write(
                            user_id,
                            document_id,
                            draft_key,
                            text,
                            # The task does not inherit this operation's cancel
                            # scope, so pass the absolute deadline explicitly and
                            # let the server bound the write with it.
                            deadline=operation_deadline(),
                        )
                    )
                    result = await asyncio.shield(write_task)
                    if result.error:
                        raise DocumentStorageError("Document body could not be stored")
                    with shielded_within_deadline():
                        if not await self._catalog_transaction(
                            lambda repository: repository.mark_pending_review(
                                user_id, document_id, review_state=review_state
                            )
                        ):
                            raise DocumentStorageError(
                                "Document review could not be started"
                            )
                except BaseException:
                    # Compensate while the lock is still held.
                    await self._compensate_failed_upload(
                        user_id, document_id, written_keys, write_task
                    )
                    raise
        except BaseException:
            if not locked:
                await self._compensate_failed_upload(user_id, document_id, set(), None)
            raise

    async def _compensate_failed_upload(
        self,
        user_id: str,
        document_id: str,
        written_keys: set[str],
        write_task: asyncio.Task[Any] | None,
    ) -> None:
        """Finish cleanup, or retain the row.

        The caller holds the work lock once a body write may have started; before
        that there is no body to protect and the lock is not needed.

        A store write that already holds the catalog row lock must be allowed to
        settle before compensation changes that row. Its key is recorded before
        the write starts, so the processing row remains recoverable during the
        bounded wait. A write that outlives the cleanup budget is finished by a
        background task or retained for later reconciliation.
        """
        pending = (
            write_task if write_task is not None and not write_task.done() else None
        )
        started = monotonic()
        phase = "store-write settlement"
        with CancelScope(shield=True):
            try:
                with fail_after(self.settings.cleanup_timeout):
                    if pending is not None:
                        # The reservation already records the canonical key;
                        # flagged uploads durably record their draft key before
                        # starting the write. Do not update the row here: that
                        # update would wait on the writer's row lock and prevent
                        # this bounded cleanup path from returning.
                        try:
                            await asyncio.shield(pending)
                        except asyncio.CancelledError:
                            raise
                        except BaseException:
                            logger.warning(
                                "Late document write failed for %s", document_id
                            )
                        pending = None
                    phase = "compensation"
                    await self._compensate(user_id, document_id, written_keys)
            except TimeoutError:
                # The phase that expired decides what state the row is in: an
                # unsettled write leaves it processing, compensation leaves it
                # deleting only after mark_deleting committed. Keep either row.
                logger.warning(
                    "Document %s cleanup timed out in %s after %.2fs "
                    "(limit %.2fs); retaining the row for reconciliation",
                    document_id,
                    phase,
                    monotonic() - started,
                    self.settings.cleanup_timeout,
                )
            except Exception:
                logger.exception(
                    "Document ingestion cleanup failed for %s in %s",
                    document_id,
                    phase,
                )
        if pending is not None:
            self._schedule_late_write_cleanup(
                user_id, document_id, written_keys, pending
            )

    async def _validate_upload_size(self, file: UploadFile) -> int:
        """Count with bounded reads even when the supplied size is absent/inaccurate.

        Rewind for the existing parser, which reads the full accepted upload.
        This bounds service/parser reads, not the HTTP server's multipart spool.
        """
        await file.seek(0)
        size = 0
        try:
            while chunk := await file.read(
                min(64 * 1024, self.settings.max_upload_bytes - size + 1)
            ):
                size += len(chunk)
                if size > self.settings.max_upload_bytes:
                    raise DocumentSizeExceededError(
                        "Document upload exceeds the byte limit"
                    )
        finally:
            await file.seek(0)
        if size == 0:
            raise InvalidDocumentUploadError("Document upload is empty")
        return size

    def _validate_text(self, text: str) -> None:
        validate_document_text(text, self.settings)

    async def _compensate(
        self,
        user_id: str,
        document_id: str,
        written_keys: set[str] | bool,
    ) -> None:
        # First hide even an ambiguously committed ready row. Never free capacity
        # before an uncertain/partial write has been deleted successfully.
        await self._catalog_transaction(
            lambda repository: repository.mark_deleting(
                user_id,
                document_id,
                cleanup_keys=(
                    ()
                    if written_keys is True or written_keys is False
                    else tuple(written_keys)
                ),
            )
        )
        storage_keys = (
            {get_document_storage_key(document_id)}
            if written_keys is True
            else set()
            if written_keys is False
            else written_keys
        )
        for storage_key in storage_keys:
            await delete_document_key(user_id, document_id, storage_key)
        await self._catalog_transaction(
            lambda repository: repository.remove_after_cleanup(user_id, document_id)
        )

    def _schedule_late_write_cleanup(
        self,
        user_id: str,
        document_id: str,
        written_keys: set[str],
        write_task: asyncio.Task[Any],
    ) -> None:
        """Delete queued writes only after they can no longer recreate a body."""

        async def cleanup() -> None:
            started = monotonic()
            try:
                # A store write that never settles must not retain this task, its
                # keys, or the row's slot: the catalog-row fence rejects the write
                # once the row is gone, and reconciliation reclaims the row.
                with fail_after(self.settings.cleanup_timeout):
                    await asyncio.shield(write_task)
            except TimeoutError:
                if not write_task.done():
                    logger.warning(
                        "Late document write for %s did not settle within %.2fs; "
                        "leaving the row to reconciliation",
                        document_id,
                        self.settings.cleanup_timeout,
                    )
                    write_task.add_done_callback(_consume_task_result)
                    return
                # The writer settled with an error of its own, including its
                # deadline: its transaction rolled back and released the row
                # lock, so compensate now instead of retaining the slot.
                logger.warning(
                    "Late document write failed for %s; compensating", document_id
                )
            except asyncio.CancelledError:
                # Cancellation is not a settled write: the write transaction may
                # still commit after this task stops. Its processing row and
                # pre-recorded keys stay recorded for later reconciliation.
                logger.warning(
                    "Late document write cleanup cancelled for %s; retaining the "
                    "row for reconciliation",
                    document_id,
                )
                raise
            except BaseException:
                # A failed write may have reached storage before reporting failure.
                logger.warning(
                    "Late document write settled with an error for %s", document_id
                )
            try:
                with (
                    CancelScope(shield=True),
                    fail_after(self.settings.cleanup_timeout),
                ):
                    # The upload released its advisory lock, so re-acquire it: a
                    # public deletion may own the row now, and two compensation
                    # paths must not run for one document.
                    async with document_work_lock(
                        self.session_factory, document_id
                    ) as acquired:
                        if not acquired:
                            logger.warning(
                                "Late document write cleanup for %s skipped: the "
                                "document is busy elsewhere; leaving it to the lock "
                                "holder or reconciliation",
                                document_id,
                            )
                            return
                        await self._compensate(user_id, document_id, written_keys)
            except TimeoutError:
                logger.warning(
                    "Late document write cleanup for %s timed out after %.2fs "
                    "(limit %.2fs); retaining the row for reconciliation",
                    document_id,
                    monotonic() - started,
                    self.settings.cleanup_timeout,
                )
            except Exception:
                # Retain the deleting row for retry rather than free capacity while
                # a body may remain.
                logger.exception(
                    "Late document write cleanup failed for %s", document_id
                )

        task = asyncio.create_task(
            cleanup(), name=f"document-late-write-cleanup-{document_id}"
        )
        _background_tasks.add(task)
        task.add_done_callback(_background_tasks.discard)


class DocumentReviewService:
    """Owner-scoped review drafts, redaction, publication, and cancellation."""

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession] | None = None,
        settings: DocumentConfig | None = None,
        guardrail_configs: dict[str, SensitiveContentGuardrailConfig] | None = None,
    ):
        configured_settings = get_settings()
        self.guardrail_configs = (
            guardrail_configs
            if guardrail_configs is not None
            else configured_settings.guardrails
        )
        self.session_factory = (
            session_factory
            if session_factory is not None
            else DocumentCatalogManager.get_session_factory()
        )
        self.settings = (
            settings if settings is not None else configured_settings.documents
        )
        self.sensitive_content_guardrail = _document_sensitive_content_config(
            self.settings, self.guardrail_configs
        )

    @asynccontextmanager
    async def _review_lock(self, document_id: str) -> AsyncGenerator[None]:
        """Hold the work lock under a deadline.

        Lock sessions are capped per process, so an operation that stalls while
        holding one must not keep it from all other documents. Text processing in
        worker threads is therefore abandoned at the deadline; it only computes
        values that are used after the await.
        """
        async with document_deadline(self.settings.review_timeout, "review"):
            async with document_work_lock(
                self.session_factory, document_id
            ) as acquired:
                if not acquired:
                    raise DocumentProcessingError("Document is busy. Retry review.")
                yield

    async def _write_review_text(
        self,
        user_id: str,
        document_id: str,
        storage_key: str,
        text: str,
        *,
        status: Literal["ready", "pending_review"] = "pending_review",
        revision: str | None = None,
    ) -> None:
        """Store review text only while the row still belongs to this operation."""
        try:
            result = await document_store_write(
                user_id,
                document_id,
                storage_key,
                text,
                deadline=operation_deadline(),
                status=status,
                revision=revision,
            )
        except DocumentStoreWriteFencedError as exc:
            raise DocumentReviewConflictError(
                "The document changed. Review it again."
            ) from exc
        if result.error:
            raise DocumentStorageError("Document body could not be stored")

    async def start_or_resume(
        self, user_info: AuthenticationResult, document_id: str
    ) -> DocumentReviewSnapshot:
        document_id = str(UUID(document_id))
        await self._get_owned_row(user_info.user_id, document_id)
        async with self._review_lock(document_id):
            async with self.session_factory() as session:
                row = await DocumentRepository(session).get_document(
                    user_info.user_id, document_id
                )
            if row is None:
                raise DocumentUnavailableError("Document is unavailable.")
            if row.status == "pending_review":
                return await self._load_snapshot(user_info.user_id, row)
            if row.status != "ready":
                raise DocumentReviewUnavailableError(
                    "Document is not available for review."
                )
            try:
                text = await read_document_storage_text(
                    user_info.user_id, row.storage_key
                )
            except ValueError as exc:
                raise DocumentStorageError("Document body is unavailable") from exc
            report = await to_thread.run_sync(
                scan_document_text,
                text,
                self.sensitive_content_guardrail,
                abandon_on_cancel=True,
            )
            occurrences = (
                []
                if report is None
                else [item.model_dump() for item in report.occurrences]
            )
            revision = document_review_revision(
                user_info.user_id, document_id, text, occurrences
            )
            draft_key = get_document_review_storage_key(document_id)
            existing_guardrail = (row.guardrails or {}).get("sensitive_content", {})
            state = {
                "mode": "manual",
                "draft_storage_key": draft_key,
                "original_storage_key": draft_key,
                "draft_cleanup_keys": [],
                "revision": revision,
                "occurrences": occurrences,
                "findings": []
                if report is None
                else [item.model_dump() for item in report.findings],
                "scan_enabled": report is not None,
                "redacted": bool(existing_guardrail.get("redacted", False)),
                "edited": False,
                "edited_by": None,
                "edited_at": None,
                "edit_history": [],
                "decisions_revision": revision if not occurrences else None,
                "previous": {
                    "storage_key": row.storage_key,
                    "text_length": row.text_length,
                    "preview": row.preview,
                    "guardrails": row.guardrails,
                    "retired_storage_keys": row.retired_storage_keys or [],
                },
                "source_confidentiality_level_id": row.source_confidentiality_level_id,
                "source_personal_data_level_id": row.source_personal_data_level_id,
                "source_policy_version_id": row.source_policy_version_id,
            }
            # Resolve policy metadata before the transition commits. A lookup
            # failure here leaves the document ready instead of pending with a
            # response the owner never received.
            source_confidentiality_usable = await self._source_confidentiality_usable(
                row
            )
            async with self.session_factory.begin() as session:
                if not await DocumentRepository(session).record_retired_storage_key(
                    user_info.user_id, document_id, draft_key
                ):
                    raise DocumentReviewConflictError(
                        "Document changed before review could start."
                    )
            await self._write_review_text(
                user_info.user_id, document_id, draft_key, text, status="ready"
            )
            try:
                async with self.session_factory.begin() as session:
                    published = await DocumentRepository(session).mark_pending_review(
                        user_info.user_id,
                        document_id,
                        review_state=state,
                        from_status="ready",
                        retired_storage_keys=row.retired_storage_keys or [],
                    )
                    if not published:
                        raise DocumentReviewConflictError(
                            "Document changed before review could start."
                        )
            except BaseException:
                # Keep the immutable draft across an ambiguous commit: if the
                # transaction landed, review_state points at this exact object.
                raise
            return self._snapshot(
                row.id,
                row.filename,
                text,
                state,
                original_text=text,
                source_confidentiality_usable=source_confidentiality_usable,
            )

    async def get_review(
        self, user_info: AuthenticationResult, document_id: str
    ) -> DocumentReviewSnapshot:
        document_id = str(UUID(document_id))
        row = await self._get_pending_row(user_info.user_id, document_id)
        # Bodies never change under their storage key, so reading needs no work
        # lock. A concurrent change can only remove a body this row refers to.
        try:
            return await self._load_snapshot(user_info.user_id, row)
        except DocumentStorageError as exc:
            current = await self._get_pending_row(user_info.user_id, document_id)
            if current.review_state != row.review_state:
                raise DocumentProcessingError(
                    "Document is busy. Retry review."
                ) from exc
            raise

    async def save_text(
        self,
        user_info: AuthenticationResult,
        document_id: str,
        revision: str,
        updated_text: str,
    ) -> DocumentReviewSnapshot:
        """Save an exact plain-text revision, rescan it, and invalidate decisions."""
        document_id = str(UUID(document_id))
        await self._get_owned_row(user_info.user_id, document_id)
        async with self._review_lock(document_id):
            row = await self._get_pending_row(user_info.user_id, document_id)
            snapshot = await self._load_snapshot(user_info.user_id, row)
            if snapshot.revision != revision:
                raise DocumentReviewConflictError(
                    "The document changed. Review the updated text."
                )
            validate_document_text(updated_text, self.settings)
            if updated_text == snapshot.text:
                return snapshot

            state = dict(row.review_state or {})
            report = await to_thread.run_sync(
                scan_document_text,
                updated_text,
                self.sensitive_content_guardrail,
                abandon_on_cancel=True,
            )
            previous_sensitive = (
                ((state.get("previous") or {}).get("guardrails") or {}).get(
                    "sensitive_content", {}
                )
                if state.get("mode") == "manual"
                else {}
            )
            if report is None and previous_sensitive.get("coverage") in {
                "complete",
                "incomplete",
                "failed",
            }:
                raise DocumentScanError(
                    "Sensitive-content scanning is disabled; edited text cannot be checked safely."
                )
            occurrences = (
                []
                if report is None
                else [item.model_dump() for item in report.occurrences]
            )
            findings = (
                []
                if report is None
                else [item.model_dump() for item in report.findings]
            )
            previous_key = state.get("draft_storage_key")
            original_key = state.get("original_storage_key", previous_key)
            if not isinstance(previous_key, str) or not isinstance(original_key, str):
                raise DocumentStorageError("Review draft is unavailable")
            state["original_storage_key"] = original_key
            draft_key = get_document_review_storage_key(document_id)
            next_revision = document_review_revision(
                user_info.user_id, document_id, updated_text, occurrences
            )
            now = datetime.now(UTC)
            edited = updated_text != snapshot.original_text
            edit_history = list(state.get("edit_history", []))
            edit_history.append(
                {
                    "edited_by": user_info.user_id,
                    "edited_at": now.isoformat(),
                    "edited": edited,
                }
            )
            cleanup_keys = list(state.get("draft_cleanup_keys", []))
            if previous_key != original_key and previous_key not in cleanup_keys:
                cleanup_keys.append(previous_key)

            # Track a not-yet-published immutable object before writing it. If a
            # commit result is ambiguous, cleanup/deletion can still find it.
            staged_state = dict(state)
            staged_state["draft_cleanup_keys"] = list(
                dict.fromkeys([*cleanup_keys, draft_key])
            )
            async with self.session_factory.begin() as session:
                if not await DocumentRepository(session).update_review_state(
                    user_info.user_id, document_id, staged_state
                ):
                    raise DocumentReviewConflictError(
                        "The document changed. Review it again."
                    )

            await self._write_review_text(
                user_info.user_id,
                document_id,
                draft_key,
                updated_text,
                revision=revision,
            )
            state.update(
                {
                    "draft_storage_key": draft_key,
                    "draft_cleanup_keys": cleanup_keys,
                    "revision": next_revision,
                    "occurrences": occurrences,
                    "findings": findings,
                    "scan_enabled": report is not None,
                    "decisions_revision": next_revision if not occurrences else None,
                    "edited": edited,
                    "edited_by": user_info.user_id,
                    "edited_at": now.isoformat(),
                    "edit_history": edit_history,
                }
            )
            async with self.session_factory.begin() as session:
                if not await DocumentRepository(session).update_review_state(
                    user_info.user_id, document_id, state
                ):
                    raise DocumentReviewConflictError(
                        "The document changed. Review it again."
                    )
            await self._cleanup_draft_keys(user_info.user_id, document_id, state)
            return self._snapshot(
                row.id,
                row.filename,
                updated_text,
                state,
                original_text=snapshot.original_text,
                source_confidentiality_usable=(snapshot.source_confidentiality_usable),
            )

    async def submit_decisions(
        self,
        user_info: AuthenticationResult,
        document_id: str,
        revision: str,
        decisions: list[dict[str, Any]],
    ) -> DocumentReviewSnapshot:
        document_id = str(UUID(document_id))
        await self._get_owned_row(user_info.user_id, document_id)
        async with self._review_lock(document_id):
            row = await self._get_pending_row(user_info.user_id, document_id)
            state = dict(row.review_state or {})
            text = await self._load_snapshot(user_info.user_id, row)
            if text.revision != revision:
                raise DocumentReviewConflictError(
                    "The document changed. Review the updated text."
                )
            occurrences = list(state.get("occurrences", []))
            indices = [item.get("occurrence_index") for item in decisions]
            if len(indices) != len(set(indices)) or set(indices) != set(
                range(len(occurrences))
            ):
                raise InvalidDocumentReviewDecisionsError(
                    "Choose accept or redact for every finding."
                )
            redacted_indices = {
                item["occurrence_index"]
                for item in decisions
                if item.get("decision") == "redact"
            }
            draft_key = state.get("draft_storage_key")
            if not isinstance(draft_key, str):
                raise DocumentStorageError("Review draft is unavailable")
            if redacted_indices:
                updated_text = _redact_occurrences(
                    text.text, occurrences, redacted_indices
                )
                validate_document_text(updated_text, self.settings)
                report = await to_thread.run_sync(
                    scan_document_text,
                    updated_text,
                    self.sensitive_content_guardrail,
                    abandon_on_cancel=True,
                )
                if report is None:
                    raise DocumentScanError("Document review scan failed. Retry.")
                occurrences = [item.model_dump() for item in report.occurrences]
                previous_draft_key = draft_key
                draft_key = get_document_review_storage_key(document_id)
                original_key = state.get("original_storage_key", previous_draft_key)
                state["original_storage_key"] = original_key
                state["draft_storage_key"] = draft_key
                discard_previous_draft = previous_draft_key != original_key or (
                    state.get("mode") == "new"
                )
                state["draft_cleanup_keys"] = list(
                    dict.fromkeys(
                        [
                            *state.get("draft_cleanup_keys", []),
                            *([previous_draft_key] if discard_previous_draft else []),
                        ]
                    )
                )
                if state.get("mode") == "new":
                    # A redaction supersedes the unreviewed upload. Do not keep
                    # the original sensitive draft as the review baseline.
                    if original_key != draft_key:
                        state["draft_cleanup_keys"] = list(
                            dict.fromkeys([*state["draft_cleanup_keys"], original_key])
                        )
                    state["original_storage_key"] = draft_key
                state["occurrences"] = occurrences
                state["findings"] = [item.model_dump() for item in report.findings]
                state["revision"] = document_review_revision(
                    user_info.user_id, document_id, updated_text, occurrences
                )
                state["redacted"] = True
                edited_at = datetime.now(UTC).isoformat()
                state["edited"] = updated_text != text.original_text
                state["edited_by"] = user_info.user_id
                state["edited_at"] = edited_at
                state["edit_history"] = [
                    *state.get("edit_history", []),
                    {
                        "edited_by": user_info.user_id,
                        "edited_at": edited_at,
                        "edited": updated_text != text.original_text,
                        "change": "redaction",
                    },
                ]
                state["decisions_revision"] = (
                    state["revision"] if not occurrences else None
                )
                staged_state = dict(row.review_state or {})
                staged_state["draft_cleanup_keys"] = list(
                    dict.fromkeys(
                        [*staged_state.get("draft_cleanup_keys", []), draft_key]
                    )
                )
                async with self.session_factory.begin() as session:
                    if not await DocumentRepository(session).update_review_state(
                        user_info.user_id, document_id, staged_state
                    ):
                        raise DocumentReviewConflictError(
                            "The document changed. Review it again."
                        )
                await self._write_review_text(
                    user_info.user_id,
                    document_id,
                    draft_key,
                    updated_text,
                    revision=revision,
                )
                text_value = updated_text
            else:
                state["decisions_revision"] = revision
                text_value = text.text
            try:
                async with self.session_factory.begin() as session:
                    if not await DocumentRepository(session).update_review_state(
                        user_info.user_id, document_id, state
                    ):
                        raise DocumentReviewConflictError(
                            "The document changed. Review it again."
                        )
            except BaseException:
                # The commit may have succeeded despite a connection failure.
                # Preserve the new key so its committed pointer remains valid.
                raise
            if redacted_indices:
                await self._cleanup_draft_keys(user_info.user_id, document_id, state)
            return self._snapshot(
                row.id,
                row.filename,
                text_value,
                state,
                original_text=(
                    text_value
                    if redacted_indices and state.get("mode") == "new"
                    else text.original_text
                ),
                source_confidentiality_usable=text.source_confidentiality_usable,
            )

    async def confirm(
        self,
        user_info: AuthenticationResult,
        document_id: str,
        revision: str,
        *,
        source_confidentiality_level_id: str | None = None,
        source_personal_data_level_id: str | None = None,
        confidentiality_level_id: str | None = None,
        personal_data_level_id: str | None = None,
    ) -> SelectedDocument:
        document_id = str(UUID(document_id))
        await self._get_owned_row(user_info.user_id, document_id)
        async with self._review_lock(document_id):
            async with self.session_factory() as session:
                row = await DocumentRepository(session).get_document(
                    user_info.user_id, document_id
                )
            if row is None:
                raise DocumentUnavailableError("Document is unavailable.")
            policy = current_catalog(get_settings())
            recorded_confidentiality_version, recorded_personal_data_version = (
                _source_snapshot_ids(row)
            )
            recorded_confidentiality_config = (
                await get_policy_version_config(
                    self.session_factory, recorded_confidentiality_version
                )
                or policy.config
            )
            recorded_personal_data_config = (
                await get_policy_version_config(
                    self.session_factory, recorded_personal_data_version
                )
                or policy.config
            )
            if row.status == "ready":
                sensitive = (row.guardrails or {}).get("sensitive_content", {})
                if sensitive.get("review_revision") == revision:
                    if (
                        row.source_confidentiality_level_id is not None
                        and source_confidentiality_level_id is not None
                        and source_confidentiality_level_id
                        != row.source_confidentiality_level_id
                    ) or (
                        row.source_personal_data_level_id is not None
                        and source_personal_data_level_id is not None
                        and source_personal_data_level_id
                        != row.source_personal_data_level_id
                    ):
                        raise DocumentClassificationError(
                            "Source classifications cannot be changed on retry."
                        )
                    # A dimension that was not configured at publication stored
                    # no level and ignored the submitted one. Replaying the same
                    # request must ignore it as well instead of reporting a
                    # conflict over a value the confirmation never applied.
                    requested_confidentiality = (
                        row.confidentiality_level_id
                        if confidentiality_level_id is None
                        or row.confidentiality_level_id is None
                        else confidentiality_level_id
                    )
                    requested_personal_data = (
                        row.personal_data_level_id
                        if personal_data_level_id is None
                        or row.personal_data_level_id is None
                        else personal_data_level_id
                    )
                    if (
                        requested_confidentiality,
                        requested_personal_data,
                    ) != (
                        row.confidentiality_level_id,
                        row.personal_data_level_id,
                    ):
                        raise DocumentReviewConflictError(
                            "The document was already published with different classifications."
                        )
                    # A replay of the committed confirmation is idempotent. It
                    # must not fail because this replica's catalog moved on after
                    # publication; current policy is enforced on attachment.
                    return _selected_document(row)
            if row.status != "pending_review" or not row.review_state:
                raise DocumentReviewUnavailableError("Document has no pending review.")
            state = dict(row.review_state or {})
            confidentiality_configured = bool(
                _classification_levels("confidentiality", policy.config)
            )
            personal_data_configured = bool(
                _classification_levels("personal_data", policy.config)
            )
            source_confidentiality = (
                row.source_confidentiality_level_id
                if row.source_confidentiality_level_id is not None
                else source_confidentiality_level_id
            )
            source_personal_data = (
                row.source_personal_data_level_id
                if row.source_personal_data_level_id is not None
                else source_personal_data_level_id
            )
            if (
                row.source_personal_data_level_id is not None
                and source_personal_data_level_id is not None
                and source_personal_data_level_id != row.source_personal_data_level_id
            ):
                raise DocumentClassificationError(
                    "Source classifications cannot be changed during review."
                )
            reclassified_source = (
                confidentiality_configured
                and row.source_confidentiality_level_id is not None
                and not _recorded_source_confidentiality_is_usable(
                    row.source_confidentiality_level_id,
                    config=policy.config,
                    source_config=recorded_confidentiality_config,
                )
            )
            if reclassified_source:
                # A removed, retired or re-ranked level cannot stay authoritative.
                # The owner selects a supported replacement; the service never
                # substitutes one on its own.
                source_confidentiality = _replacement_source_confidentiality(
                    recorded_level_id=row.source_confidentiality_level_id,
                    requested_level_id=source_confidentiality_level_id,
                    config=policy.config,
                )
                if confidentiality_level_id is None:
                    # The confirmed final level must equal the source, so the
                    # replacement also decides it.
                    confidentiality_level_id = source_confidentiality
            elif (
                row.source_confidentiality_level_id is not None
                and source_confidentiality_level_id is not None
                and source_confidentiality_level_id
                != row.source_confidentiality_level_id
            ):
                raise DocumentClassificationError(
                    "Source classifications cannot be changed during review."
                )
            # Each source dimension keeps the snapshot that gave its level
            # meaning. A dimension assessed for the first time (or reclassified
            # under a replacement) belongs to the active catalog; an unchanged
            # one keeps its own snapshot even if the active catalog re-ranked it.
            if reclassified_source or (
                row.source_confidentiality_level_id is None
                and source_confidentiality is not None
            ):
                confirmed_confidentiality_version = policy.version_id
                confirmed_confidentiality_config = policy.config
            else:
                (
                    confirmed_confidentiality_version,
                    confirmed_confidentiality_config,
                ) = _resolve_source_snapshot(
                    dimension="confidentiality",
                    level_id=row.source_confidentiality_level_id,
                    recorded_version_id=recorded_confidentiality_version,
                    recorded_config=recorded_confidentiality_config,
                    active_version_id=policy.version_id,
                    active_config=policy.config,
                )
            if (
                row.source_personal_data_level_id is None
                and source_personal_data is not None
            ):
                confirmed_personal_data_version = policy.version_id
                confirmed_personal_data_config = policy.config
            else:
                (
                    confirmed_personal_data_version,
                    confirmed_personal_data_config,
                ) = _resolve_source_snapshot(
                    dimension="personal_data",
                    level_id=row.source_personal_data_level_id,
                    recorded_version_id=recorded_personal_data_version,
                    recorded_config=recorded_personal_data_config,
                    active_version_id=policy.version_id,
                    active_config=policy.config,
                )
            if confirmed_confidentiality_version is None:
                confirmed_confidentiality_version = confirmed_personal_data_version
            if confirmed_personal_data_version is None:
                confirmed_personal_data_version = confirmed_confidentiality_version
            if confirmed_confidentiality_version is None:
                # Nothing was recorded or supplied; keep the active marker.
                confirmed_confidentiality_version = policy.version_id
                confirmed_personal_data_version = policy.version_id
            # The shared reference keeps its meaning only while both dimensions
            # were recorded under the same snapshot.
            confirmed_source_policy_version_id = (
                confirmed_confidentiality_version
                if confirmed_confidentiality_version == confirmed_personal_data_version
                else None
            )
            snapshot = await self._load_snapshot(user_info.user_id, row)
            if snapshot.revision != revision:
                raise DocumentReviewConflictError(
                    "The document changed. Review the updated text."
                )
            text_changed = (
                state.get("mode") == "manual"
                and snapshot.text != snapshot.original_text
            )
            # A preserved final level is only interpretable under the snapshot
            # that recorded it. When the catalog moved on (for example because a
            # dimension was disabled), the stale value is not carried over.
            final_snapshot_matches = row.final_policy_version_id == policy.version_id
            (
                source_confidentiality,
                source_personal_data,
                confidentiality_level_id,
                personal_data_level_id,
            ) = _validate_final_classifications(
                source_confidentiality_level_id=source_confidentiality,
                source_personal_data_level_id=source_personal_data,
                confidentiality_level_id=(
                    confidentiality_level_id
                    if confidentiality_level_id is not None
                    else row.confidentiality_level_id
                    if confidentiality_configured
                    and not text_changed
                    and final_snapshot_matches
                    else None
                ),
                personal_data_level_id=(
                    personal_data_level_id
                    if personal_data_level_id is not None
                    else row.personal_data_level_id
                    if personal_data_configured
                    and not text_changed
                    and final_snapshot_matches
                    else None
                ),
                allow_retired_source=(row.source_confidentiality_level_id is not None),
                config=policy.config,
                source_confidentiality_config=confirmed_confidentiality_config,
                source_personal_data_config=confirmed_personal_data_config,
            )
            if not confidentiality_configured:
                source_confidentiality = (
                    row.source_confidentiality_level_id or source_confidentiality
                )
                confidentiality_level_id = (
                    None
                    if text_changed or not final_snapshot_matches
                    else row.confidentiality_level_id or confidentiality_level_id
                )
            if not personal_data_configured:
                source_personal_data = (
                    row.source_personal_data_level_id or source_personal_data
                )
                personal_data_level_id = (
                    None
                    if text_changed or not final_snapshot_matches
                    else row.personal_data_level_id or personal_data_level_id
                )
            if snapshot.occurrences and state.get("decisions_revision") != revision:
                raise InvalidDocumentReviewDecisionsError(
                    "Resolve each finding before confirming the document."
                )
            draft_key = state.get("draft_storage_key")
            if not isinstance(draft_key, str):
                raise DocumentStorageError("Review draft is unavailable")
            publish_key = (
                get_document_storage_key(document_id)
                if state.get("mode") == "new"
                else draft_key
            )
            previous = state.get("previous") or {}
            retired = [
                key for key in row.retired_storage_keys or [] if key != publish_key
            ]
            retired.extend(
                key
                for key in state.get("draft_cleanup_keys", [])
                if key != publish_key and key not in retired
            )
            old_key = previous.get("storage_key")
            if (
                isinstance(old_key, str)
                and old_key != publish_key
                and old_key not in retired
            ):
                retired.append(old_key)
            original_key = state.get("original_storage_key")
            if (
                isinstance(original_key, str)
                and original_key != publish_key
                and original_key not in retired
            ):
                retired.append(original_key)
            if draft_key != publish_key and draft_key not in retired:
                retired.append(draft_key)
            now = datetime.now(UTC)
            old_guardrails = previous.get("guardrails") or row.guardrails or {}
            old_sensitive = old_guardrails.get("sensitive_content", {})
            scan_enabled = bool(state.get("scan_enabled", True))
            previous_preview = previous.get("preview")
            preserve_prior_scan = (
                state.get("mode") == "manual"
                and not scan_enabled
                and snapshot.text == snapshot.original_text
                and isinstance(previous_preview, str)
                and bool(previous_preview)
            )
            if (
                state.get("mode") == "manual"
                and not scan_enabled
                and snapshot.text == snapshot.original_text
                and not preserve_prior_scan
            ):
                raise DocumentScanError(
                    "Sensitive-content scanning is disabled; a safe preview is unavailable."
                )
            history = list(old_sensitive.get("review_history", []))
            history.append(
                {
                    "reviewed_at": now.isoformat(),
                    "redacted": bool(state.get("redacted", False)),
                    "occurrence_count": len(old_sensitive.get("occurrences") or [])
                    if preserve_prior_scan
                    else len(snapshot.occurrences),
                    "edited": bool(state.get("edited", False)),
                    "edited_by": state.get("edited_by"),
                    "edited_at": state.get("edited_at"),
                }
            )
            guardrails = {
                "sensitive_content": {
                    **(
                        old_sensitive
                        if preserve_prior_scan
                        else {
                            "occurrences": [
                                item.model_dump() for item in snapshot.occurrences
                            ]
                            if scan_enabled
                            else None,
                            "confirmed_at": now.isoformat() if scan_enabled else None,
                            "coverage": "complete" if scan_enabled else "disabled",
                        }
                    ),
                    "review_revision": revision,
                    "redacted": bool(state.get("redacted", False)),
                    "edited": bool(state.get("edited", False)),
                    "edited_by": state.get("edited_by"),
                    "edited_at": state.get("edited_at"),
                    "review_history": history,
                }
            }
            if publish_key != draft_key:
                # Track a canonical body before writing it. If storage succeeds
                # but publication fails ambiguously, retry or cancellation can
                # still find and clean up the uncommitted object.
                staged_state = dict(state)
                staged_state["draft_cleanup_keys"] = list(
                    dict.fromkeys([*state.get("draft_cleanup_keys", []), publish_key])
                )
                async with self.session_factory.begin() as session:
                    if not await DocumentRepository(session).update_review_state(
                        user_info.user_id, document_id, staged_state
                    ):
                        raise DocumentReviewConflictError(
                            "The document changed. Review it again."
                        )
                state = staged_state
                await self._write_review_text(
                    user_info.user_id,
                    document_id,
                    publish_key,
                    snapshot.text,
                    revision=revision,
                )
            if preserve_prior_scan and isinstance(previous.get("preview"), str):
                preview = previous["preview"]
            else:
                preview = await to_thread.run_sync(
                    create_initial_excerpt,
                    snapshot.text,
                    self.settings,
                    [item.model_dump() for item in snapshot.occurrences],
                    abandon_on_cancel=True,
                )
            if state.get("mode") == "new":
                original_key = state.get("original_storage_key")
                if isinstance(original_key, str) and original_key not in {
                    publish_key,
                    draft_key,
                }:
                    # Keep retries loadable after the original text is removed.
                    # The current draft becomes the baseline only after its prior
                    # edited state has already been recorded in review metadata.
                    staged_state = dict(state)
                    staged_state["original_storage_key"] = draft_key
                    staged_state["draft_cleanup_keys"] = list(
                        dict.fromkeys(
                            [*state.get("draft_cleanup_keys", []), original_key]
                        )
                    )
                    async with self.session_factory.begin() as session:
                        if not await DocumentRepository(session).update_review_state(
                            user_info.user_id, document_id, staged_state
                        ):
                            raise DocumentReviewConflictError(
                                "The document changed. Review it again."
                            )
                    state = staged_state
                for storage_key in retired:
                    if storage_key in {publish_key, draft_key}:
                        continue
                    try:
                        await delete_document_key(
                            user_info.user_id, document_id, storage_key
                        )
                    except Exception as exc:
                        logger.error(
                            "Superseded upload draft cleanup failed for %s (%s)",
                            document_id,
                            type(exc).__name__,
                        )
                        raise DocumentStorageError(
                            "Superseded document text could not be removed."
                        ) from None
            try:
                async with self.session_factory.begin() as session:
                    repository = DocumentRepository(session)
                    if not await repository.publish_review(
                        user_info.user_id,
                        document_id,
                        storage_key=publish_key,
                        text_length=len(snapshot.text),
                        preview=preview,
                        guardrails=guardrails,
                        retired_storage_keys=retired,
                        source_confidentiality_level_id=source_confidentiality,
                        source_personal_data_level_id=source_personal_data,
                        source_policy_version_id=confirmed_source_policy_version_id,
                        source_confidentiality_policy_version_id=(
                            confirmed_confidentiality_version
                        ),
                        source_personal_data_policy_version_id=(
                            confirmed_personal_data_version
                        ),
                        confidentiality_level_id=confidentiality_level_id,
                        personal_data_level_id=personal_data_level_id,
                        final_policy_version_id=policy.version_id,
                    ):
                        raise DocumentReviewConflictError(
                            "Document could not be published. Review it again."
                        )
            except DocumentReviewConflictError:
                raise
            except Exception as exc:
                logger.error(
                    "Document publication failed for %s (%s)",
                    document_id,
                    type(exc).__name__,
                )
                if (
                    isinstance(exc, SATimeoutError)
                    or is_statement_timeout(exc)
                    or is_too_many_connections(exc)
                ):
                    raise DocumentOperationTimeoutError(
                        "Document publication timed out."
                    ) from None
                raise DocumentStorageError("Document could not be published.") from None
            for storage_key in retired:
                if storage_key == publish_key:
                    continue
                try:
                    await delete_document_key(
                        user_info.user_id, document_id, storage_key
                    )
                    async with self.session_factory.begin() as session:
                        await DocumentRepository(session).remove_retired_storage_key(
                            user_info.user_id, document_id, storage_key
                        )
                except Exception:
                    # The key remains recorded and will be retried by document deletion.
                    logger.exception(
                        "Retired document body cleanup failed for %s", document_id
                    )
            cleanup_state = {
                **state,
                "draft_cleanup_keys": [
                    key
                    for key in state.get("draft_cleanup_keys", [])
                    if key != publish_key
                ],
            }
            await self._cleanup_draft_keys(
                user_info.user_id, document_id, cleanup_state
            )
            return SelectedDocument(
                id=document_id,
                filename=row.filename,
                mime_type=row.mime_type,
                original_size=row.original_size,
                text_length=len(snapshot.text),
                preview=preview,
                preview_kind="initial_excerpt",
                path=get_document_path(document_id),
                created_at=row.created_at,
                guardrails=DocumentGuardrails(
                    sensitive_content=_sensitive_content_guardrail(
                        guardrails["sensitive_content"]
                    )
                ),
                source_confidentiality_level_id=source_confidentiality,
                source_personal_data_level_id=source_personal_data,
                source_policy_version_id=confirmed_source_policy_version_id,
                confidentiality_level_id=confidentiality_level_id,
                personal_data_level_id=personal_data_level_id,
                final_policy_version_id=policy.version_id,
                storage_key=publish_key,
            )

    async def cancel(self, user_info: AuthenticationResult, document_id: str) -> None:
        document_id = str(UUID(document_id))
        await self._get_owned_row(user_info.user_id, document_id)
        async with self._review_lock(document_id):
            row = await self._get_pending_row(
                user_info.user_id, document_id, allow_deleting_new=True
            )
            state = row.review_state or {}
            draft_key = state.get("draft_storage_key")
            if not isinstance(draft_key, str):
                raise DocumentStorageError("Review draft is unavailable")
            if state.get("mode") == "manual":
                previous = state.get("previous") or {}
                retired = list(row.retired_storage_keys or [])
                for key in [draft_key, *state.get("draft_cleanup_keys", [])]:
                    if key not in retired:
                        retired.append(key)
                original_key = state.get("original_storage_key")
                if isinstance(original_key, str) and original_key not in retired:
                    retired.append(original_key)
                async with self.session_factory.begin() as session:
                    restored = await DocumentRepository(session).restore_review(
                        user_info.user_id,
                        document_id,
                        storage_key=previous["storage_key"],
                        text_length=previous["text_length"],
                        preview=previous["preview"],
                        guardrails=previous.get("guardrails"),
                        retired_storage_keys=retired,
                    )
                    if not restored:
                        raise DocumentReviewConflictError(
                            "The document could not be restored. Retry cancellation."
                        )
                for storage_key in retired:
                    await delete_document_key(
                        user_info.user_id, document_id, storage_key
                    )
                    async with self.session_factory.begin() as session:
                        await DocumentRepository(session).remove_retired_storage_key(
                            user_info.user_id, document_id, storage_key
                        )
                return
            async with self.session_factory.begin() as session:
                await DocumentRepository(session).mark_deleting(
                    user_info.user_id, document_id
                )
            await delete_document_key(user_info.user_id, document_id, draft_key)
            original_key = state.get("original_storage_key")
            cleanup_keys = list(state.get("draft_cleanup_keys", []))
            if isinstance(original_key, str) and original_key != draft_key:
                cleanup_keys.append(original_key)
            for cleanup_key in dict.fromkeys(cleanup_keys):
                await delete_document_key(user_info.user_id, document_id, cleanup_key)
            await delete_document_key(user_info.user_id, document_id, row.storage_key)
            async with self.session_factory.begin() as session:
                await DocumentRepository(session).remove_after_cleanup(
                    user_info.user_id, document_id
                )

    async def _get_pending_row(
        self,
        user_id: str,
        document_id: str,
        *,
        allow_deleting_new: bool = False,
    ) -> Document:
        row = await self._get_owned_row(user_id, document_id)
        resumable_new_deletion = (
            allow_deleting_new
            and row.status == "deleting"
            and row.review_state
            and row.review_state.get("mode") == "new"
        )
        if (
            row.status != "pending_review" and not resumable_new_deletion
        ) or not row.review_state:
            raise DocumentReviewUnavailableError("Document has no pending review.")
        return row

    async def _get_owned_row(self, user_id: str, document_id: str) -> Document:
        async with self.session_factory() as session:
            row = await DocumentRepository(session).get_document(user_id, document_id)
        if row is None:
            raise DocumentUnavailableError("Document is unavailable.")
        return row

    async def _cleanup_draft_keys(
        self, user_id: str, document_id: str, state: dict[str, Any]
    ) -> None:
        keys = list(state.get("draft_cleanup_keys", []))
        for storage_key in keys:
            try:
                await delete_document_key(user_id, document_id, storage_key)
            except Exception:
                logger.exception(
                    "Retired review draft cleanup failed for %s", document_id
                )
                continue
            remaining = [key for key in keys if key != storage_key]
            try:
                async with self.session_factory.begin() as session:
                    repository = DocumentRepository(session)
                    row = await repository.get_document(user_id, document_id)
                    if row is not None and row.status == "pending_review":
                        next_state = dict(row.review_state or {})
                        next_state["draft_cleanup_keys"] = remaining
                        if not await repository.update_review_state(
                            user_id, document_id, next_state
                        ):
                            raise DocumentReviewConflictError(
                                "Review cleanup bookkeeping could not be updated."
                            )
            except Exception:
                # The body is already deleted, but the catalog still tracks its
                # key. A later review operation can safely retry this idempotent
                # delete and bookkeeping update without failing the committed edit.
                logger.exception(
                    "Retired review draft cleanup bookkeeping failed for %s",
                    document_id,
                )
                continue
            keys = remaining
            state["draft_cleanup_keys"] = remaining

    async def _load_snapshot(
        self, user_id: str, row: Document
    ) -> DocumentReviewSnapshot:
        state = row.review_state or {}
        draft_key = state.get("draft_storage_key")
        if not isinstance(draft_key, str):
            raise DocumentStorageError("Review draft is unavailable")
        try:
            text = await read_document_storage_text(user_id, draft_key)
        except ValueError as exc:
            raise DocumentStorageError("Review draft is unavailable") from exc
        actual_revision = document_review_revision(
            user_id, row.id, text, list(state.get("occurrences", []))
        )
        if actual_revision != state.get("revision"):
            raise DocumentReviewConflictError(
                "The document changed. Reload the review."
            )
        original_key = state.get("original_storage_key")
        if original_key is None:
            # Review states created before editable text used the draft as their
            # baseline. Keep them resumable after this feature is deployed.
            original_text = text
        elif not isinstance(original_key, str) or not is_document_storage_key(
            row.id, original_key
        ):
            raise DocumentStorageError("Original review text is unavailable")
        else:
            try:
                original_text = await read_document_storage_text(user_id, original_key)
            except ValueError as exc:
                raise DocumentStorageError(
                    "Original review text is unavailable"
                ) from exc
        return self._snapshot(
            row.id,
            row.filename,
            text,
            state,
            original_text=original_text,
            source_confidentiality_usable=await self._source_confidentiality_usable(
                row
            ),
        )

    async def _source_confidentiality_usable(self, row: Document) -> bool:
        """Whether the recorded source confidentiality level can be confirmed."""
        policy = current_catalog(get_settings())
        if not _classification_levels("confidentiality", policy.config):
            return True
        if row.source_confidentiality_level_id is None:
            return True
        source_confidentiality_version, _ = _source_snapshot_ids(row)
        source_config = (
            await get_policy_version_config(
                self.session_factory, source_confidentiality_version
            )
            or policy.config
        )
        return _recorded_source_confidentiality_is_usable(
            row.source_confidentiality_level_id,
            config=policy.config,
            source_config=source_config,
        )

    @staticmethod
    def _snapshot(
        document_id: str,
        filename: str,
        text: str,
        state: dict[str, Any],
        *,
        original_text: str,
        source_confidentiality_usable: bool,
    ) -> DocumentReviewSnapshot:
        return DocumentReviewSnapshot(
            id=document_id,
            filename=filename,
            original_text=original_text,
            text=text,
            occurrences=tuple(
                SensitiveContentOccurrence.model_validate(item)
                for item in state.get("occurrences", [])
            ),
            findings=tuple(
                SensitiveContentFinding.model_validate(item)
                for item in state.get("findings", [])
            ),
            revision=state["revision"],
            redacted=bool(state.get("redacted", False)),
            edited=bool(state.get("edited", False)),
            edited_by=state.get("edited_by"),
            edited_at=(
                datetime.fromisoformat(state["edited_at"])
                if isinstance(state.get("edited_at"), str)
                else state.get("edited_at")
            ),
            source_confidentiality_level_id=state.get(
                "source_confidentiality_level_id"
            ),
            source_personal_data_level_id=state.get("source_personal_data_level_id"),
            source_policy_version_id=state.get("source_policy_version_id"),
            source_confidentiality_usable=source_confidentiality_usable,
        )


class DocumentService:
    """Resolve IDs using identity supplied by the existing authenticate_user flow."""

    def __init__(self, repository: DocumentRepository):
        self.repository = repository

    async def resolve_selected_documents(
        self,
        user_info: AuthenticationResult,
        document_ids: Sequence[str],
        *,
        saved_selection: bool = False,
    ) -> DocumentSelection:
        """Revalidate each turn, preserving order after canonicalization/deduplication.

        Explicit invalid/unavailable selections fail as a unit. Saved selections
        keep ready attachments and report missing/foreign/non-ready IDs uniformly
        as unavailable; those IDs never become allowed filesystem paths.
        """
        if isinstance(document_ids, str | bytes) or not isinstance(
            document_ids, Sequence
        ):
            raise InvalidDocumentSelectionError(
                "Document selection must be a list of IDs"
            )
        ids = []
        for document_id in document_ids:
            try:
                if not isinstance(document_id, str):
                    raise ValueError
                canonical_id = str(UUID(document_id))
            except ValueError:
                raise InvalidDocumentSelectionError(
                    "Document selection must contain UUID IDs"
                ) from None
            if canonical_id not in ids:
                ids.append(canonical_id)
            if len(ids) > DOCUMENT_LIMIT:
                raise InvalidDocumentSelectionError("Select at most 10 documents")

        rows = await self.repository.get_ready_documents(user_info.user_id, ids)
        policy = current_catalog(get_settings())
        snapshot_configs = await get_policy_version_configs(
            self.repository.session,
            {
                version_id
                for row in rows
                for version_id in (
                    *_source_snapshot_ids(row),
                    row.final_policy_version_id,
                )
            },
        )
        classified_rows: dict[str, Document] = {}
        for row in rows:
            if not is_document_storage_key(row.id, row.storage_key):
                continue
            source_confidentiality_version, source_personal_data_version = (
                _source_snapshot_ids(row)
            )
            if (
                document_classification_issue(
                    source_confidentiality_level_id=row.source_confidentiality_level_id,
                    source_personal_data_level_id=row.source_personal_data_level_id,
                    confidentiality_level_id=row.confidentiality_level_id,
                    personal_data_level_id=row.personal_data_level_id,
                    config=policy.config,
                    source_confidentiality_config=(
                        snapshot_configs.get(source_confidentiality_version)
                        or policy.config
                    ),
                    source_personal_data_config=(
                        snapshot_configs.get(source_personal_data_version)
                        or policy.config
                    ),
                    final_config=snapshot_configs.get(row.final_policy_version_id),
                )
                is not None
            ):
                continue
            classified_rows[row.id] = row
        ready = {row_id: row for row_id, row in classified_rows.items()}
        unavailable = tuple(
            document_id for document_id in ids if document_id not in ready
        )
        if unavailable and not saved_selection:
            raise DocumentUnavailableError(
                "One or more selected documents are unavailable"
            )
        documents = tuple(
            _selected_document(row)
            for document_id in ids
            if (row := ready.get(document_id)) is not None
        )
        return DocumentSelection(documents=documents, unavailable_ids=unavailable)
