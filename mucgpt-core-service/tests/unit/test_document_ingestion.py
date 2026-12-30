"""Exercise real catalog SQL and StoreBackend with injected lifecycle failures."""

import asyncio
import io
import threading
from contextlib import asynccontextmanager
from time import monotonic
from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import anyio
import asyncpg
import httpx
import pytest
from fastapi import UploadFile
from langgraph.store.memory import InMemoryStore
from psycopg.errors import QueryCanceled
from psycopg_pool import PoolTimeout
from sqlalchemy import URL, Table, create_engine, select
from sqlalchemy.exc import DBAPIError
from sqlalchemy.exc import TimeoutError as SATimeoutError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import Session
from starlette.datastructures import Headers

from api.exception import is_database_busy
from config.settings import (
    ClassificationsConfig,
    DocumentConfig,
    SensitiveContentGuardrailConfig,
)
from core import document_service as services
from core.auth_models import AuthenticationResult
from core.virtual_file_system_helper import (
    FileStoreManager,
    create_backend,
    create_document_backend,
    get_document_namespace,
)
from database import document_lock
from database.database_models import Base, Document
from database.document_lock import DocumentLockTimeoutError
from database.document_repo import DocumentQuotaExceededError, DocumentRepository
from parsing import xberg


class CatalogSessions:
    """Adapt synchronous SQLite transactions to the async session factory contract."""

    def __init__(self, engine):
        self.engine = engine
        self.active = 0
        self.phases = 0
        self.fail_commit = None
        self.ambiguous_commit = False
        self.locked_ids: set[str] = set()
        self.kw: dict[str, MagicMock] = {}

    @asynccontextmanager
    async def begin(self):
        self.phases += 1
        phase = self.phases
        with Session(self.engine) as session:
            self.active += 1
            try:
                yield MagicMock(execute=AsyncMock(side_effect=session.execute))
                if phase == self.fail_commit and not self.ambiguous_commit:
                    raise RuntimeError("commit failed")
                session.commit()
                if phase == self.fail_commit:
                    raise RuntimeError("commit acknowledgement lost")
            except BaseException:
                session.rollback()
                raise
            finally:
                self.active -= 1

    def rows(self):
        with Session(self.engine) as session:
            return list(session.scalars(select(Document)).all())

    @asynccontextmanager
    async def __call__(self):
        with Session(self.engine) as session:
            yield MagicMock(execute=AsyncMock(side_effect=session.execute))


def user(user_id="demo-user-5"):
    return AuthenticationResult(user_id=user_id, token="test", department="shared")


async def confirm_pending(
    sessions: CatalogSessions,
    settings: DocumentConfig,
    pending: services.PendingDocumentReviewReference,
    owner: AuthenticationResult | None = None,
    guardrail_configs: dict[str, SensitiveContentGuardrailConfig] | None = None,
) -> services.SelectedDocument:
    owner = owner or user()
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions),
        settings,
        guardrail_configs,
    )
    snapshot = await review.start_or_resume(owner, pending.id)
    if snapshot.occurrences:
        decisions = [
            {"occurrence_index": index, "decision": "accept"}
            for index in range(len(snapshot.occurrences))
        ]
        snapshot = await review.submit_decisions(
            owner, pending.id, snapshot.revision, decisions
        )
    return await review.confirm(owner, pending.id, snapshot.revision)


def test_initial_excerpt_redacts_findings_shifted_inside_preview():
    first_sensitive_value = "a" * 40 + "@example.org"
    shifted_sensitive_value = "b@example.org"
    text = (
        first_sensitive_value
        + "x" * (1000 - len(first_sensitive_value))
        + shifted_sensitive_value
    )
    occurrences = [
        {
            "category": "email",
            "start": 0,
            "end": len(first_sensitive_value),
        },
        {
            "category": "email",
            "start": 1000,
            "end": 1000 + len(shifted_sensitive_value),
        },
    ]

    preview = services.create_initial_excerpt(
        text, DocumentConfig(preview_max_chars=1000), occurrences
    )

    assert first_sensitive_value not in preview
    assert shifted_sensitive_value not in preview
    assert preview.count("[REDACTED: EMAIL]") == 2


def test_document_guardrail_resolves_configured_id_and_empty_attachment_disables():
    configured = SensitiveContentGuardrailConfig(disabled_categories=["phone"])
    registry = {"sensitive_content": configured}

    assert (
        services._document_sensitive_content_config(DocumentConfig(), registry)
        is configured
    )
    assert not services._document_sensitive_content_config(
        DocumentConfig(guardrails=[]), registry
    ).enabled


def test_ingestion_fixture_uses_an_isolated_guardrail_registry(ingestion):
    service, sessions, _, _ = ingestion

    assert service.guardrail_configs["sensitive_content"] is (
        service.sensitive_content_guardrail
    )
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    assert review.guardrail_configs is service.guardrail_configs


def upload(
    body=b"original binary",
    *,
    mime="application/pdf",
    size=None,
    filename="document.pdf",
):
    return UploadFile(
        io.BytesIO(body),
        filename=filename,
        size=size,
        headers=Headers({"content-type": mime}),
    )


@pytest.fixture
def ingestion(monkeypatch):
    guardrail_configs = {"sensitive_content": SensitiveContentGuardrailConfig()}
    test_settings = SimpleNamespace(
        documents=DocumentConfig(),
        guardrails=guardrail_configs,
        classifications=ClassificationsConfig(),
    )
    monkeypatch.setattr(services, "get_settings", lambda: test_settings)
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine, tables=[cast("Table", Document.__table__)])
    sessions = CatalogSessions(engine)

    @asynccontextmanager
    async def work_lock(_factory, document_id, **_):
        if document_id in sessions.locked_ids:
            yield False
            return
        sessions.locked_ids.add(document_id)
        try:
            yield True
        finally:
            sessions.locked_ids.remove(document_id)

    monkeypatch.setattr(services, "document_work_lock", work_lock)
    store = InMemoryStore()
    monkeypatch.setattr(FileStoreManager, "_file_store", store)
    parser = MagicMock(
        parse=AsyncMock(return_value="  First line\r\n\nSecond line\n  ")
    )
    monkeypatch.setattr(services, "get_parser", lambda: parser)
    service = services.DocumentIngestionService(
        cast("async_sessionmaker[AsyncSession]", sessions),
        test_settings.documents,
        guardrail_configs,
    )

    async def fake_fenced_store_write(
        user_id, document_id, storage_key, text, *, status="processing", **_
    ):
        async with sessions() as session:
            row = await DocumentRepository(session).get_document(user_id, document_id)
        if row is None or row.status != status:
            raise services.DocumentStoreWriteFencedError(
                "Document is no longer accepting this write"
            )
        return await create_document_backend(user_id).awrite(storage_key, text)

    monkeypatch.setattr(services, "document_store_write", fake_fenced_store_write)
    yield service, sessions, store, parser
    engine.dispose()


@pytest.mark.asyncio
async def test_complete_text_ready_metadata_and_authenticated_namespace(ingestion):
    service, sessions, store, parser = ingestion
    file = upload(size=1)  # Do not trust an understated supplied size.
    text = parser.parse.return_value

    async def parse(received):
        assert sessions.active == 0
        assert (await received.read()) == b"original binary"
        rows = sessions.rows()
        assert len(rows) == 1 and rows[0].status == "processing"
        assert sessions.locked_ids == set()
        assert (
            store.get(get_document_namespace(user().user_id), rows[0].storage_key)
            is None
        )
        return text

    parser.parse.side_effect = parse
    pending = await service.ingest_document(user(), file)
    assert isinstance(pending, services.PendingDocumentReviewReference)
    row = sessions.rows()[0]
    assert sessions.locked_ids == set()
    assert row.status == "pending_review"
    assert row.user_id == "demo-user-5"
    metadata = await confirm_pending(sessions, service.settings, pending)
    row = sessions.rows()[0]
    assert row.status == "ready"
    assert metadata.original_size == len(b"original binary")
    assert metadata.text_length == len(text)
    assert metadata.preview_kind == "initial_excerpt"
    assert text.startswith(metadata.preview)
    assert not hasattr(metadata, "content") and not hasattr(metadata, "user_id")
    assert not file.file.closed
    result = await create_backend(
        user().user_id,
        [metadata.id],
        selected_document_snapshots={metadata.id: text},
    ).aread(metadata.path)
    assert result.error is None
    assert result.file_data is not None
    # StoreBackend retains exact bytes but its line-window reads join lines with LF.
    assert result.file_data["content"] == text.replace("\r\n", "\n")
    assert (
        store.get(get_document_namespace(user().user_id), row.storage_key).value[
            "content"
        ]
        == text
    )
    assert store.get(get_document_namespace("other-user"), row.storage_key) is None

    # Selection uses the same committed metadata and exact authenticated identity.
    async with sessions.begin() as session:
        selection = await services.DocumentService(
            DocumentRepository(session)
        ).resolve_selected_documents(user(), [metadata.id])
    assert selection.documents == (metadata,)


@pytest.mark.asyncio
async def test_safe_namespace_encoding_does_not_change_catalog_owner(ingestion):
    service, sessions, store, _ = ingestion
    owner = user("user/with*characters")
    pending = await service.ingest_document(owner, upload())
    assert isinstance(pending, services.PendingDocumentReviewReference)
    metadata = await confirm_pending(sessions, service.settings, pending, owner)
    assert sessions.rows()[0].user_id == owner.user_id
    assert store.get(get_document_namespace(owner.user_id), metadata.storage_key)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "file, error",
    [
        (upload(filename=""), services.InvalidDocumentUploadError),
        (upload(filename="x" * 256), services.InvalidDocumentUploadError),
        (upload(body=b""), services.InvalidDocumentUploadError),
        (upload(size=100), services.DocumentSizeExceededError),
        (upload(body=b"a" * 17), services.DocumentSizeExceededError),
        (upload(body=b"a" * 17, size=1), services.DocumentSizeExceededError),
    ],
)
async def test_upload_validation_precedes_reservation(ingestion, file, error):
    service, sessions, _, parser = ingestion
    service.settings = DocumentConfig(max_upload_bytes=16)
    with pytest.raises(error):
        await service.ingest_document(user(), file)
    assert sessions.rows() == []
    assert sessions.phases == 0
    parser.parse.assert_not_awaited()


@pytest.mark.asyncio
async def test_disabled_parser_and_exact_upload_byte_boundary(ingestion, monkeypatch):
    service, sessions, _, parser = ingestion
    monkeypatch.setattr(services, "get_parser", lambda: None)
    with pytest.raises(services.DocumentProcessingDisabledError):
        await service.ingest_document(user(), upload())
    assert sessions.phases == 0
    monkeypatch.setattr(services, "get_parser", lambda: parser)
    service.settings = DocumentConfig(max_upload_bytes=16)
    pending = await service.ingest_document(user(), upload(body=b"a" * 16))
    metadata = await confirm_pending(sessions, service.settings, pending)
    assert metadata.original_size == 16


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "text, error",
    [
        ("", services.EmptyDocumentExtractionError),
        (" \t\r\n", services.EmptyDocumentExtractionError),
        (None, services.InvalidDocumentTextError),
        ("text\x00", services.InvalidDocumentTextError),
        ("bad\ud800", services.InvalidDocumentTextError),
        ("a" * 17, services.DocumentSizeExceededError),
        ("é" * 9, services.DocumentSizeExceededError),
    ],
)
async def test_invalid_extraction_releases_capacity(ingestion, text, error):
    service, sessions, store, parser = ingestion
    service.settings = DocumentConfig(max_text_bytes=16)
    parser.parse.return_value = text
    with pytest.raises(error):
        await service.ingest_document(user(), upload())
    assert sessions.rows() == []
    assert store.search(get_document_namespace(user().user_id)) == []


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "mime", ["application/vnd.ms-excel", "image/tiff", "application/octet-stream", ""]
)
async def test_format_support_is_delegated_to_parser(ingestion, mime):
    service, sessions, _, parser = ingestion
    file = upload(mime=mime, filename="source.data")
    pending = await service.ingest_document(user(), file)
    parser.parse.assert_awaited_once_with(file)
    assert isinstance(pending, services.PendingDocumentReviewReference)
    assert sessions.rows()[0].status == "pending_review"
    metadata = await confirm_pending(sessions, service.settings, pending)
    assert sessions.rows()[0].status == "ready"
    assert metadata.mime_type == (mime or "application/octet-stream")


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "payload",
    [
        {
            "results": [
                {
                    "content": "",
                    "mime_type": "application/pdf",
                    "metadata": {"page_count": 3},
                    "extraction_method": "native",
                }
            ],
            "errors": [],
            "summary": {"inputs": 1, "results": 1, "errors": 0},
        },
        {
            "results": [{"content": " \t\n", "quality_score": 1.0}],
            "errors": [],
            "summary": {"inputs": 1, "results": 1, "errors": 0},
        },
        {
            "results": [],
            "errors": [],
            "summary": {"inputs": 1, "results": 0, "errors": 0},
        },
        [{"content": "", "mime_type": "application/pdf"}],
    ],
    ids=[
        "scanned_pdf_without_text",
        "whitespace_despite_quality_score",
        "no_results",
        "legacy_empty_content",
    ],
)
async def test_empty_xberg_response_releases_reservation(
    ingestion, monkeypatch, payload
):
    service, sessions, store, _ = ingestion
    settings = SimpleNamespace(
        xberg_url="http://xberg.test",
        xberg_timeout=120.0,
        documents=DocumentConfig(),
    )
    monkeypatch.setattr(xberg, "get_settings", lambda: settings)
    parser = xberg.XbergBackend()
    monkeypatch.setattr(services, "get_parser", lambda: parser)
    client_type = httpx.AsyncClient
    transport = httpx.MockTransport(lambda request: httpx.Response(200, json=payload))
    monkeypatch.setattr(
        xberg.httpx, "AsyncClient", lambda: client_type(transport=transport)
    )
    with pytest.raises(services.EmptyDocumentExtractionError, match="no usable text"):
        await service.ingest_document(user(), upload())
    assert sessions.rows() == []
    assert store.search(get_document_namespace(user().user_id)) == []


@pytest.mark.asyncio
async def test_exact_extracted_byte_boundary(ingestion):
    service, sessions, _, parser = ingestion
    service.settings = DocumentConfig(max_text_bytes=16)
    parser.parse.return_value = "é" * 8
    pending = await service.ingest_document(user(), upload())
    metadata = await confirm_pending(sessions, service.settings, pending)
    assert metadata.text_length == 8


@pytest.mark.asyncio
async def test_eleventh_upload_does_not_parse_or_evict(ingestion):
    service, sessions, _, parser = ingestion
    pending_uploads = [
        await service.ingest_document(user(), upload()) for _ in range(10)
    ]
    ids = [item.id for item in pending_uploads]
    for pending in pending_uploads:
        await confirm_pending(sessions, service.settings, pending)
    with pytest.raises(DocumentQuotaExceededError):
        await service.ingest_document(user(), upload())
    assert parser.parse.await_count == 10
    assert {row.id for row in sessions.rows()} == set(ids)
    assert all(row.status == "ready" for row in sessions.rows())


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "error_type",
    [RuntimeError, httpx.ConnectError, httpx.ReadTimeout, asyncio.CancelledError],
)
async def test_parser_errors_and_cancellation_compensate(ingestion, error_type):
    service, sessions, _, parser = ingestion
    parser.parse.side_effect = error_type("parser interrupted")
    with pytest.raises(error_type, match="parser interrupted"):
        await service.ingest_document(user(), upload())
    assert sessions.rows() == []


@pytest.mark.asyncio
async def test_parser_deadline_compensates_and_releases_the_work_lock(ingestion):
    service, sessions, _, parser = ingestion
    service.settings = DocumentConfig(ingestion_timeout=0.05, cleanup_timeout=1)
    parse_started = MagicMock()

    async def parse(_):
        parse_started()
        await anyio.sleep_forever()

    parser.parse.side_effect = parse
    with pytest.raises(services.DocumentOperationTimeoutError, match="ingestion"):
        await service.ingest_document(user(), upload())
    # An earlier reservation timeout would also compensate; prove the deadline
    # expired during parsing, which is the case this test is named for.
    parse_started.assert_called_once()
    assert sessions.rows() == []
    assert sessions.locked_ids == set()


@pytest.mark.asyncio
async def test_storage_deadline_compensates_and_releases_the_work_lock(
    ingestion, monkeypatch
):
    service, sessions, _, _ = ingestion
    service.settings = DocumentConfig(ingestion_timeout=0.05, cleanup_timeout=1)

    async def write(*_, **__):
        await anyio.sleep_forever()

    monkeypatch.setattr(services, "document_store_write", AsyncMock(side_effect=write))
    with pytest.raises(services.DocumentOperationTimeoutError, match="ingestion"):
        await service.ingest_document(user(), upload())
    # The catalog check/write transaction is still pending, so its reservation
    # remains processing and continues to occupy the slot.
    assert sessions.rows()[0].status == "processing"
    assert sessions.locked_ids == set()


@pytest.mark.asyncio
async def test_late_store_write_is_deleted_only_after_it_settles(
    ingestion, monkeypatch
):
    service, sessions, store, _ = ingestion
    service.settings = DocumentConfig(ingestion_timeout=0.05, cleanup_timeout=1)
    real_backend = create_document_backend(user().user_id)
    allow_write = asyncio.Event()
    write_started = asyncio.Event()

    async def delayed_write(_user_id, _document_id, path, text, **_):
        write_started.set()
        await allow_write.wait()
        return await real_backend.awrite(path, text)

    monkeypatch.setattr(
        services, "document_store_write", AsyncMock(side_effect=delayed_write)
    )

    with pytest.raises(services.DocumentOperationTimeoutError, match="ingestion"):
        await service.ingest_document(user(), upload())

    with anyio.fail_after(1):
        await write_started.wait()
    row = sessions.rows()[0]
    assert row.status == "processing"
    assert store.get(get_document_namespace(user().user_id), row.storage_key) is None

    allow_write.set()
    for _ in range(20):
        await anyio.sleep(0)
        if not sessions.rows():
            break
    assert sessions.rows() == []
    assert store.search(get_document_namespace(user().user_id)) == []


@pytest.mark.asyncio
async def test_late_cleanup_compensates_when_the_writer_times_out(
    ingestion, monkeypatch
):
    service, sessions, store, _ = ingestion
    service.settings = DocumentConfig(ingestion_timeout=0.05, cleanup_timeout=0.1)
    allow_write = asyncio.Event()
    write_started = asyncio.Event()

    async def timed_out_write(*_args, **_kwargs):
        write_started.set()
        await allow_write.wait()
        raise TimeoutError("write deadline expired")

    monkeypatch.setattr(
        services, "document_store_write", AsyncMock(side_effect=timed_out_write)
    )
    with pytest.raises(services.DocumentOperationTimeoutError, match="ingestion"):
        await service.ingest_document(user(), upload())
    with anyio.fail_after(1):
        await write_started.wait()
    assert sessions.rows()[0].status == "processing"

    # The writer's own deadline ends the write after the inline cleanup budget.
    # The background cleanup must compensate instead of retaining the slot.
    allow_write.set()
    for _ in range(40):
        await anyio.sleep(0.05)
        if not sessions.rows():
            break
    assert sessions.rows() == []
    assert store.search(get_document_namespace(user().user_id)) == []


@pytest.mark.asyncio
async def test_pending_write_settling_within_the_budget_is_cleaned_inline(
    ingestion, monkeypatch
):
    service, sessions, store, _ = ingestion
    service.settings = DocumentConfig(ingestion_timeout=0.05, cleanup_timeout=2)
    real_backend = create_document_backend(user().user_id)
    allow_write = asyncio.Event()

    async def delayed_write(_user_id, _document_id, path, text, **_):
        await allow_write.wait()
        return await real_backend.awrite(path, text)

    monkeypatch.setattr(
        services, "document_store_write", AsyncMock(side_effect=delayed_write)
    )
    upload_call = asyncio.create_task(service.ingest_document(user(), upload()))
    await anyio.sleep(0.2)

    # Cleanup keeps the work lock while it waits, so no deletion can race the write.
    assert sessions.locked_ids == {sessions.rows()[0].id}
    allow_write.set()
    with pytest.raises(services.DocumentOperationTimeoutError, match="ingestion"):
        await upload_call

    assert sessions.rows() == []
    assert store.search(get_document_namespace(user().user_id)) == []
    assert sessions.locked_ids == set()
    assert not [
        task
        for task in services._background_tasks
        if task.get_name().startswith("document-late-write-cleanup")
    ]


@pytest.mark.asyncio
async def test_cancelled_late_write_cleanup_keeps_the_row_for_recovery(
    ingestion, monkeypatch
):
    service, sessions, store, _ = ingestion
    service.settings = DocumentConfig(ingestion_timeout=0.05, cleanup_timeout=1)
    real_backend = create_document_backend(user().user_id)
    allow_write = asyncio.Event()
    write_started = asyncio.Event()

    async def delayed_write(_user_id, _document_id, path, text, **_):
        write_started.set()
        await allow_write.wait()
        return await real_backend.awrite(path, text)

    monkeypatch.setattr(
        services, "document_store_write", AsyncMock(side_effect=delayed_write)
    )

    with pytest.raises(services.DocumentOperationTimeoutError, match="ingestion"):
        await service.ingest_document(user(), upload())
    with anyio.fail_after(1):
        await write_started.wait()

    cleanup_tasks = [
        task
        for task in services._background_tasks
        if task.get_name().startswith("document-late-write-cleanup")
    ]
    assert len(cleanup_tasks) == 1
    cleanup_tasks[0].cancel()
    with pytest.raises(asyncio.CancelledError):
        await cleanup_tasks[0]

    # Cancellation is not a settled write: the queued write may still land, so the
    # slot must stay occupied until reconciliation can delete the final body.
    try:
        allow_write.set()
        for _ in range(50):
            await anyio.sleep(0)
            if store.search(get_document_namespace(user().user_id)):
                break
        rows = sessions.rows()
        assert [row.status for row in rows] == ["processing"]
        assert store.get(
            get_document_namespace(user().user_id),
            rows[0].review_state["draft_storage_key"],
        )
    finally:
        allow_write.set()


@pytest.mark.asyncio
async def test_unsettled_late_write_does_not_retain_cleanup_forever(
    ingestion, monkeypatch
):
    service, sessions, _, _ = ingestion
    service.settings = DocumentConfig(ingestion_timeout=0.05, cleanup_timeout=0.05)
    allow_write = asyncio.Event()

    async def stuck_write(*_, **__):
        await allow_write.wait()

    monkeypatch.setattr(
        services, "document_store_write", AsyncMock(side_effect=stuck_write)
    )
    with pytest.raises(services.DocumentOperationTimeoutError, match="ingestion"):
        await service.ingest_document(user(), upload())

    cleanup_tasks = [
        task
        for task in services._background_tasks
        if task.get_name().startswith("document-late-write-cleanup")
    ]
    assert len(cleanup_tasks) == 1
    try:
        with anyio.fail_after(2):
            await asyncio.gather(*cleanup_tasks, return_exceptions=True)
        # The bounded wait gives up; the row and its slot stay for reconciliation.
        assert [row.status for row in sessions.rows()] == ["processing"]
    finally:
        allow_write.set()
        await asyncio.sleep(0)


@pytest.mark.asyncio
async def test_review_draft_key_is_durable_before_its_body_is_written(
    ingestion, monkeypatch
):
    service, sessions, _, parser = ingestion
    parser.parse.return_value = SENSITIVE_TEXT
    real_write = services.document_store_write
    observed_draft_keys: list[object] = []

    async def spy_write(user_id, document_id, path, content, **_):
        observed_draft_keys.append(
            (sessions.rows()[0].review_state or {}).get("draft_storage_key")
        )
        return await real_write(user_id, document_id, path, content)

    monkeypatch.setattr(services, "document_store_write", spy_write)

    pending = await service.ingest_document(user(), upload())
    assert isinstance(pending, services.PendingDocumentReviewReference)
    row = sessions.rows()[0]
    # A crash after the write but before publication must leave the draft key
    # discoverable from the catalog alone.
    assert observed_draft_keys == [row.review_state["draft_storage_key"]]
    assert not row.retired_storage_keys


@pytest.mark.asyncio
async def test_operation_deadline_is_absolute_when_bounded():
    # The writer task cannot read this task's cancel scope, so the caller hands
    # it the absolute deadline instead of a duration measured earlier.
    assert services.operation_deadline() is None
    with anyio.fail_after(0.5):
        deadline = services.operation_deadline()
    assert deadline is not None
    assert 0 < deadline - monotonic() <= 0.5


@pytest.mark.asyncio
async def test_document_deadline_reports_the_nested_lock_timeout(monkeypatch):
    warning = MagicMock()
    monkeypatch.setattr(services.logger, "warning", warning)
    with pytest.raises(services.DocumentOperationTimeoutError, match="work-lock query"):
        async with services.document_deadline(300, "ingestion"):
            raise DocumentLockTimeoutError("work-lock query", 10)
    # Log the measured duration separately from the phase's configured limit.
    args = warning.call_args.args
    assert args[0] == "Document %s timed out after %.2fs (limit %.2fs)"
    assert args[1] == "work-lock query"
    assert args[2] >= 0
    assert args[3] == 10


@pytest.mark.asyncio
async def test_document_deadline_maps_the_database_statement_timeout():
    # The catalog engine is asyncpg, so its statement limit arrives wrapped by
    # SQLAlchemy around QueryCanceledError (SQLSTATE 57014).
    expired = DBAPIError(
        "SELECT 1", {}, asyncpg.exceptions.QueryCanceledError("canceling statement")
    )
    with pytest.raises(services.DocumentOperationTimeoutError, match="ingestion"):
        async with services.document_deadline(300, "ingestion"):
            raise expired


@pytest.mark.asyncio
async def test_document_deadline_maps_the_fenced_write_statement_timeout():
    # The fenced body write runs on psycopg, where the server's limit is
    # reported without a SQLAlchemy wrapper.
    with pytest.raises(services.DocumentOperationTimeoutError, match="ingestion"):
        async with services.document_deadline(300, "ingestion"):
            raise QueryCanceled("canceling statement due to statement timeout")


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "expired",
    [
        SATimeoutError("QueuePool limit reached"),
        PoolTimeout("couldn't get a connection after 30.00 sec"),
    ],
    ids=["sqlalchemy-pool", "store-pool"],
)
async def test_document_deadline_maps_pool_timeouts(expired):
    # Neither pool's checkout timeout is a builtin TimeoutError, so both need
    # explicit handling to keep the documented 503/504 responses.
    with pytest.raises(services.DocumentOperationTimeoutError, match="ingestion"):
        async with services.document_deadline(300, "ingestion"):
            raise expired


@pytest.mark.asyncio
async def test_document_deadline_preserves_other_database_errors():
    # A constraint violation is a real failure, not expiry: do not relabel it.
    failure = DBAPIError(
        "SELECT 1", {}, asyncpg.exceptions.UniqueViolationError("duplicate key")
    )
    with pytest.raises(DBAPIError) as caught:
        async with services.document_deadline(300, "ingestion"):
            raise failure
    assert caught.value is failure


@pytest.mark.asyncio
async def test_publication_deadline_inside_shield_compensates(ingestion, monkeypatch):
    # The shield keeps the operation deadline: a hung publication statement must
    # not hang forever nor fall through and report an unpublished document.
    service, sessions, _, _ = ingestion
    service.settings = DocumentConfig(ingestion_timeout=0.05, cleanup_timeout=1)
    publication_started = MagicMock()

    async def hang(*_args, **_kwargs):
        publication_started()
        await anyio.sleep_forever()

    monkeypatch.setattr(DocumentRepository, "mark_pending_review", hang)
    with pytest.raises(services.DocumentOperationTimeoutError, match="ingestion"):
        await service.ingest_document(user(), upload())
    # An earlier ingestion timeout would also raise and compensate; this proves
    # the deadline expired during publication. Transaction exit needs the
    # PostgreSQL harness.
    publication_started.assert_called_once()
    assert sessions.rows() == []
    assert sessions.locked_ids == set()


@pytest.mark.asyncio
async def test_cleanup_deadline_retains_the_deleting_row(ingestion, monkeypatch):
    service, sessions, _, _ = ingestion
    service.settings = DocumentConfig(cleanup_timeout=0.01, ingestion_timeout=1)
    monkeypatch.setattr(
        DocumentRepository, "mark_pending_review", AsyncMock(return_value=False)
    )

    async def delete_body(*_):
        await anyio.sleep_forever()

    monkeypatch.setattr(services, "delete_document_key", delete_body)
    with pytest.raises(
        services.DocumentStorageError, match="review could not be started"
    ):
        await service.ingest_document(user(), upload())
    assert sessions.rows()[0].status == "deleting"
    assert sessions.locked_ids == set()


@pytest.mark.asyncio
async def test_anyio_level_cancellation_shields_compensation(ingestion):
    service, sessions, _, parser = ingestion
    with anyio.CancelScope() as scope:

        async def parse(_):
            scope.cancel()
            await anyio.sleep(0)

        parser.parse.side_effect = parse
        await service.ingest_document(user(), upload())
    assert scope.cancelled_caught
    assert sessions.rows() == []


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "failure",
    [
        "before_write",
        "after_write",
        "error_result",
        "ready_false",
        "ready_commit",
        "ready_ambiguous_commit",
        "reservation_commit",
        "reservation_ambiguous_commit",
    ],
)
async def test_storage_and_finalization_failures_compensate(
    ingestion, monkeypatch, failure
):
    service, sessions, store, parser = ingestion
    real_backend = create_document_backend(user().user_id)

    async def write(_user_id, _document_id, path, text, **_):
        assert sessions.active == 0
        assert sessions.rows()[0].status == "processing"
        assert sessions.rows()[0].id in sessions.locked_ids
        assert sessions.rows()[0].review_state["draft_storage_key"] == path
        if failure == "before_write":
            raise RuntimeError("write failed")
        result = await real_backend.awrite(path, text)
        if failure == "after_write":
            raise asyncio.CancelledError("write interrupted after storage")
        if failure == "error_result":
            result.error = "storage unavailable"
        return result

    monkeypatch.setattr(services, "document_store_write", AsyncMock(side_effect=write))
    if failure == "ready_false":
        monkeypatch.setattr(
            DocumentRepository, "mark_pending_review", AsyncMock(return_value=False)
        )
    if "commit" in failure:
        sessions.fail_commit = 1 if failure.startswith("reservation") else 3
        sessions.ambiguous_commit = "ambiguous" in failure
    with pytest.raises(
        (RuntimeError, asyncio.CancelledError, services.DocumentStorageError)
    ):
        await service.ingest_document(user(), upload())
    assert sessions.rows() == []
    assert store.search(get_document_namespace(user().user_id)) == []
    if failure.startswith("reservation"):
        parser.parse.assert_not_awaited()


@pytest.mark.asyncio
async def test_parsing_holds_no_work_lock_but_storage_does(ingestion, monkeypatch):
    service, sessions, _, parser = ingestion
    store_write = services.document_store_write

    async def parse(_):
        assert sessions.rows()[0].status == "processing"
        assert sessions.locked_ids == set()
        return "text"

    async def write(user_id, document_id, *args, **kwargs):
        assert sessions.locked_ids == {document_id}
        return await store_write(user_id, document_id, *args, **kwargs)

    parser.parse.side_effect = parse
    monkeypatch.setattr(services, "document_store_write", write)
    await service.ingest_document(user(), upload())
    assert sessions.rows()[0].status == "pending_review"
    assert sessions.locked_ids == set()


@pytest.mark.asyncio
async def test_parsed_upload_outwaits_the_pool_timeout_for_a_lock_session(
    ingestion, monkeypatch
):
    service, sessions, _, _ = ingestion
    db = SimpleNamespace(document_lock_max_size=1, pool_timeout=0.02)
    monkeypatch.setattr(document_lock, "get_settings", lambda: SimpleNamespace(db=db))
    monkeypatch.setattr(
        services, "document_work_lock", document_lock.document_work_lock
    )
    cursor = MagicMock(fetchone=AsyncMock(return_value=(True,)))
    connection = MagicMock(execute=AsyncMock(return_value=cursor), close=AsyncMock())
    monkeypatch.setattr(
        document_lock.psycopg.AsyncConnection,
        "connect",
        AsyncMock(return_value=connection),
    )
    sessions.kw = {"bind": MagicMock(url=URL.create("postgresql+asyncpg"))}
    document_lock._lock_slots.cache_clear()
    try:
        async with document_lock.document_work_lock(
            cast("async_sessionmaker[AsyncSession]", sessions), str(uuid4())
        ):
            upload_task = asyncio.create_task(service.ingest_document(user(), upload()))
            await asyncio.sleep(0.2)
            assert not upload_task.done()
        await upload_task
    finally:
        document_lock._lock_slots.cache_clear()
    assert sessions.rows()[0].status == "pending_review"


def rejected_connection():
    return DBAPIError("connect", {}, asyncpg.exceptions.TooManyConnectionsError("full"))


@pytest.mark.asyncio
@pytest.mark.parametrize("rejected_phase", [1, 2, 3])
async def test_upload_survives_a_briefly_rejected_catalog_connection(
    ingestion, monkeypatch, rejected_phase
):
    service, sessions, _, parser = ingestion
    monkeypatch.setattr(services, "RETRY_SECONDS", 0.01)
    begin, attempts = sessions.begin, 0

    @asynccontextmanager
    async def begin_after_rejection():
        nonlocal attempts
        attempts += 1
        if attempts == rejected_phase:
            raise rejected_connection()
        async with begin() as session:
            yield session

    monkeypatch.setattr(sessions, "begin", begin_after_rejection)
    await service.ingest_document(user(), upload())
    assert [row.status for row in sessions.rows()] == ["pending_review"]
    parser.parse.assert_awaited_once()


@pytest.mark.asyncio
async def test_failed_upload_is_cleaned_up_despite_a_rejected_connection(
    ingestion, monkeypatch
):
    service, sessions, _, parser = ingestion
    monkeypatch.setattr(services, "RETRY_SECONDS", 0.01)
    parser.parse.side_effect = RuntimeError("parser failed")
    begin, attempts = sessions.begin, 0

    @asynccontextmanager
    async def begin_after_rejection():
        nonlocal attempts
        attempts += 1
        if attempts == 2:
            raise rejected_connection()
        async with begin() as session:
            yield session

    monkeypatch.setattr(sessions, "begin", begin_after_rejection)
    with pytest.raises(RuntimeError, match="parser failed"):
        await service.ingest_document(user(), upload())
    assert sessions.rows() == []


@pytest.mark.asyncio
async def test_stalled_review_operation_frees_its_work_lock(ingestion, monkeypatch):
    service, sessions, _, _ = ingestion
    pending = await service.ingest_document(user(), upload())
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions),
        DocumentConfig(review_timeout=0.05),
    )
    monkeypatch.setattr(
        services, "read_document_storage_text", lambda *_: asyncio.sleep(60)
    )
    operations = [
        lambda: review.start_or_resume(user(), pending.id),
        lambda: review.save_text(user(), pending.id, "revision", "text"),
        lambda: review.submit_decisions(user(), pending.id, "revision", []),
        lambda: review.confirm(user(), pending.id, "revision"),
    ]
    for operation in operations:
        with anyio.fail_after(2), pytest.raises(services.DocumentOperationTimeoutError):
            await operation()
        assert sessions.locked_ids == set()


@pytest.mark.asyncio
@pytest.mark.parametrize("operation", ["start", "save", "redact", "confirm"])
async def test_slow_text_processing_releases_the_work_lock_at_the_deadline(
    ingestion, monkeypatch, operation
):
    service, sessions, _, parser = ingestion
    parser.parse.return_value = "Contact: first@example.org"
    pending = await service.ingest_document(user(), upload())
    factory = cast("async_sessionmaker[AsyncSession]", sessions)
    review = services.DocumentReviewService(factory)
    revision = (await review.get_review(user(), pending.id)).revision
    keep = [{"occurrence_index": 0, "decision": "accept"}]
    redact = [{"occurrence_index": 0, "decision": "redact"}]
    if operation in {"start", "confirm"}:
        await review.submit_decisions(user(), pending.id, revision, keep)
    if operation == "start":
        await review.confirm(user(), pending.id, revision)

    release, finished = threading.Event(), threading.Event()

    def stuck(*_):
        release.wait(5)
        finished.set()

    monkeypatch.setattr(services, "scan_document_text", stuck)
    monkeypatch.setattr(services, "create_initial_excerpt", stuck)
    limited = services.DocumentReviewService(
        factory, DocumentConfig(review_timeout=0.2)
    )
    calls = {
        "start": lambda: limited.start_or_resume(user(), pending.id),
        "save": lambda: limited.save_text(user(), pending.id, revision, "New text"),
        "redact": lambda: limited.submit_decisions(
            user(), pending.id, revision, redact
        ),
        "confirm": lambda: limited.confirm(user(), pending.id, revision),
    }
    state = sessions.rows()[0].review_state
    try:
        with pytest.raises(services.DocumentOperationTimeoutError):
            await calls[operation]()
        assert not finished.is_set()
        assert sessions.locked_ids == set()
    finally:
        release.set()
    if operation != "confirm":
        assert sessions.rows()[0].review_state == state


@pytest.mark.asyncio
async def test_publication_reports_a_rejected_connection_as_busy(
    ingestion, monkeypatch
):
    service, sessions, _, _ = ingestion
    pending = await service.ingest_document(user(), upload())
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions)
    )
    revision = (await review.get_review(user(), pending.id)).revision
    monkeypatch.setattr(
        DocumentRepository,
        "publish_review",
        AsyncMock(side_effect=rejected_connection()),
    )
    with pytest.raises(Exception) as error:
        await review.confirm(user(), pending.id, revision)
    assert is_database_busy(error.value)


@pytest.mark.asyncio
async def test_loading_a_review_needs_no_work_lock(ingestion):
    service, sessions, _, _ = ingestion
    pending = await service.ingest_document(user(), upload())
    sessions.locked_ids.add(pending.id)
    snapshot = await services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions)
    ).get_review(user(), pending.id)
    assert snapshot.text


@pytest.mark.asyncio
@pytest.mark.parametrize("edited", [True, False])
async def test_loading_a_review_reports_a_concurrent_edit_as_busy(
    ingestion, monkeypatch, edited
):
    service, sessions, _, _ = ingestion
    pending = await service.ingest_document(user(), upload())
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions)
    )
    revision = (await review.get_review(user(), pending.id)).revision
    read = services.read_document_storage_text
    interrupted = False

    async def read_after_edit(owner, storage_key):
        nonlocal interrupted
        if interrupted:
            return await read(owner, storage_key)
        interrupted = True
        if edited:
            await review.save_text(user(), pending.id, revision, "Edited text")
        raise ValueError("Document body is unavailable")

    monkeypatch.setattr(services, "read_document_storage_text", read_after_edit)
    expected = (
        services.DocumentProcessingError if edited else services.DocumentStorageError
    )
    with pytest.raises(expected):
        await review.get_review(user(), pending.id)


@pytest.mark.asyncio
@pytest.mark.parametrize("error_type", [RuntimeError, asyncio.CancelledError])
async def test_storage_failure_is_compensated_under_the_work_lock(
    ingestion, monkeypatch, error_type
):
    service, sessions, _, _ = ingestion
    compensate = service._compensate

    async def cleanup(owner, document_id, written_keys):
        assert document_id in sessions.locked_ids
        await compensate(owner, document_id, written_keys)

    monkeypatch.setattr(service, "_compensate", cleanup)
    monkeypatch.setattr(
        services, "document_store_write", AsyncMock(side_effect=error_type("failed"))
    )
    with pytest.raises(error_type):
        await service.ingest_document(user(), upload())
    assert sessions.rows() == []
    assert sessions.locked_ids == set()


@pytest.mark.asyncio
@pytest.mark.parametrize("busy", [False, True])
async def test_unavailable_work_lock_frees_the_reserved_slot(
    ingestion, monkeypatch, busy
):
    service, sessions, store, _ = ingestion

    @asynccontextmanager
    async def unavailable_lock(_factory, _document_id, **_):
        if busy:
            raise DocumentLockTimeoutError("work-lock queue", 30)
        yield False

    monkeypatch.setattr(services, "document_work_lock", unavailable_lock)
    expected = (
        services.DocumentOperationTimeoutError
        if busy
        else services.DocumentStorageError
    )
    with pytest.raises(expected, match="lock"):
        await service.ingest_document(user(), upload())
    assert sessions.rows() == []
    assert store.search(get_document_namespace(user().user_id)) == []


@pytest.mark.asyncio
async def test_deletion_cannot_interrupt_an_upload_that_is_still_parsing(ingestion):
    service, sessions, _, parser = ingestion
    library = services.DocumentLibraryService(sessions)

    async def parse(_):
        with pytest.raises(services.DocumentProcessingError, match="busy"):
            await library.delete_document(user(), sessions.rows()[0].id)
        return "text"

    parser.parse.side_effect = parse
    await service.ingest_document(user(), upload())
    assert sessions.rows()[0].status == "pending_review"


@pytest.mark.asyncio
async def test_failed_body_cleanup_retains_tracking_and_slot_then_retry_frees_it(
    ingestion, monkeypatch
):
    service, sessions, store, _ = ingestion
    monkeypatch.setattr(
        DocumentRepository, "mark_pending_review", AsyncMock(return_value=False)
    )
    real_delete = InMemoryStore.adelete
    monkeypatch.setattr(
        InMemoryStore,
        "adelete",
        AsyncMock(side_effect=RuntimeError("delete unavailable")),
    )
    with pytest.raises(
        services.DocumentStorageError, match="review could not be started"
    ):
        await service.ingest_document(user(), upload())
    row = sessions.rows()[0]
    assert row.status == "deleting" and row.slot == 0
    draft_key = row.retired_storage_keys[0]
    assert store.get(get_document_namespace(user().user_id), draft_key)
    async with sessions.begin() as session:
        assert (
            await DocumentRepository(session).get_ready_documents(
                user().user_id, [row.id]
            )
            == []
        )
        replacement = await DocumentRepository(session).reserve_document(
            user().user_id,
            filename="next.pdf",
            mime_type="application/pdf",
            original_size=1,
        )
        assert replacement.slot == 1
        replacement_id = replacement.id
    monkeypatch.setattr(InMemoryStore, "adelete", real_delete)
    await service._compensate(user().user_id, row.id, {draft_key})
    await service._compensate(user().user_id, row.id, {draft_key})
    assert [item.id for item in sessions.rows()] == [replacement_id]
    assert store.get(get_document_namespace(user().user_id), draft_key) is None


@pytest.mark.asyncio
async def test_failed_pending_upload_cleanup_tracks_review_draft_for_library_retry(
    ingestion, monkeypatch
):
    service, sessions, store, parser = ingestion
    parser.parse.return_value = SENSITIVE_TEXT
    # Reservation, planned-draft record, then review publication.
    sessions.fail_commit = 3
    real_delete = InMemoryStore.adelete
    monkeypatch.setattr(
        InMemoryStore,
        "adelete",
        AsyncMock(side_effect=RuntimeError("delete unavailable")),
    )

    with pytest.raises(RuntimeError, match="commit failed"):
        await service.ingest_document(user(), upload())

    row = sessions.rows()[0]
    draft_key = row.retired_storage_keys[0]
    assert row.status == "deleting"
    assert store.get(get_document_namespace(user().user_id), draft_key)

    monkeypatch.setattr(InMemoryStore, "adelete", real_delete)
    library = services.DocumentLibraryService(
        cast("async_sessionmaker[AsyncSession]", sessions)
    )
    await library.delete_document(user(), row.id)
    assert sessions.rows() == []
    assert store.search(get_document_namespace(user().user_id)) == []


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "phase, status, body_present", [(4, "processing", True), (5, "deleting", False)]
)
async def test_catalog_cleanup_failure_keeps_a_recoverable_row(
    ingestion, monkeypatch, phase, status, body_present
):
    service, sessions, store, _ = ingestion
    monkeypatch.setattr(
        DocumentRepository, "mark_pending_review", AsyncMock(return_value=False)
    )
    sessions.fail_commit = phase
    with pytest.raises(
        services.DocumentStorageError, match="review could not be started"
    ):
        await service.ingest_document(user(), upload())
    row = sessions.rows()[0]
    assert row.status == status and row.slot == 0
    assert bool(store.search(get_document_namespace(user().user_id))) == body_present
    written_keys = {
        item.key for item in store.search(get_document_namespace(user().user_id))
    }
    await service._compensate(user().user_id, row.id, written_keys)
    assert sessions.rows() == []
    assert store.search(get_document_namespace(user().user_id)) == []


SENSITIVE_TEXT = (
    "Bitte überweisen an DE89 3704 0044 0532 0130 00.\nPassword = Sommer2024!"
)


async def resolve(sessions, document_ids, **kwargs):
    async with sessions.begin() as session:
        return await services.DocumentService(
            DocumentRepository(session),
        ).resolve_selected_documents(user(), document_ids, **kwargs)


@pytest.mark.asyncio
async def test_flagged_upload_remains_pending_and_occupies_quota(ingestion):
    service, sessions, store, parser = ingestion
    parser.parse.return_value = SENSITIVE_TEXT

    pending = await service.ingest_document(user(), upload())

    assert isinstance(pending, services.PendingDocumentReviewReference)
    row = sessions.rows()[0]
    assert row.status == "pending_review" and row.slot == 0
    assert row.review_state["revision"].startswith("r1-")
    assert row.review_state["occurrences"]
    assert row.review_state.get("text") is None
    namespace = get_document_namespace(user().user_id)
    assert store.get(namespace, row.storage_key) is None
    draft = store.get(namespace, row.review_state["draft_storage_key"])
    assert draft is not None and draft.value["content"] == SENSITIVE_TEXT


@pytest.mark.asyncio
async def test_review_decisions_redact_rescan_and_publish(ingestion):
    service, sessions, store, parser = ingestion
    parser.parse.return_value = SENSITIVE_TEXT
    pending = await service.ingest_document(user(), upload())
    assert isinstance(pending, services.PendingDocumentReviewReference)
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    snapshot = await review.start_or_resume(user(), pending.id)
    assert "Sommer2024!" in snapshot.text
    assert snapshot.occurrences
    resumed = await review.start_or_resume(user(), pending.id)
    assert resumed.revision == snapshot.revision
    assert resumed.text == snapshot.text
    decisions = [
        {"occurrence_index": index, "decision": "redact"}
        for index in range(len(snapshot.occurrences))
    ]
    updated = await review.submit_decisions(
        user(), pending.id, snapshot.revision, decisions
    )
    assert "Sommer2024!" not in updated.text
    assert "[REDACTED: CREDENTIAL_ASSIGNMENT]" in updated.text
    assert updated.redacted
    assert not updated.occurrences
    assert updated.original_text == updated.text
    resumed_after_redaction = await review.start_or_resume(user(), pending.id)
    assert resumed_after_redaction.original_text == updated.original_text
    assert resumed_after_redaction.text == updated.text
    metadata = await review.confirm(user(), pending.id, updated.revision)
    assert metadata.guardrails.sensitive_content.confirmed_at
    row = sessions.rows()[0]
    assert row.guardrails["sensitive_content"]["occurrences"] == []
    assert row.guardrails["sensitive_content"]["redacted"] is True
    assert row.status == "ready"
    assert (
        store.get(get_document_namespace(user().user_id), row.storage_key).value[
            "content"
        ]
        == updated.text
    )
    owner = user()
    service.sensitive_content_guardrail.enabled = False
    library = services.DocumentLibraryService(
        cast("async_sessionmaker[AsyncSession]", sessions.begin),
    )
    listed = await library.list_documents(owner)
    assert (
        listed[0].guardrails.sensitive_content.findings
        == metadata.guardrails.sensitive_content.findings
    )
    assert (await resolve(sessions, [metadata.id])).document_ids == (metadata.id,)


@pytest.mark.asyncio
async def test_edit_then_redact_then_cancel_cleans_every_new_upload_draft(ingestion):
    service, sessions, store, parser = ingestion
    parser.parse.return_value = "Contact user@example.org for assistance."
    pending = await service.ingest_document(user(), upload())
    assert isinstance(pending, services.PendingDocumentReviewReference)
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    snapshot = await review.start_or_resume(user(), pending.id)
    namespace = get_document_namespace(user().user_id)
    original_key = sessions.rows()[0].review_state["original_storage_key"]

    edited = await review.save_text(
        user(), pending.id, snapshot.revision, "Please contact user@example.org."
    )
    decisions = [
        {"occurrence_index": index, "decision": "redact"}
        for index in range(len(edited.occurrences))
    ]
    redacted = await review.submit_decisions(
        user(), pending.id, edited.revision, decisions
    )

    row = sessions.rows()[0]
    assert (
        row.review_state["original_storage_key"]
        == row.review_state["draft_storage_key"]
    )
    assert store.get(namespace, original_key) is None
    assert "user@example.org" not in redacted.text

    await review.cancel(user(), pending.id)

    assert sessions.rows() == []
    assert store.search(namespace) == []


@pytest.mark.asyncio
async def test_redacted_upload_stays_pending_until_superseded_drafts_are_removed(
    ingestion, monkeypatch
):
    service, sessions, store, parser = ingestion
    parser.parse.return_value = "Contact user@example.org for assistance."
    pending = await service.ingest_document(user(), upload())
    assert isinstance(pending, services.PendingDocumentReviewReference)
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    snapshot = await review.start_or_resume(user(), pending.id)
    namespace = get_document_namespace(user().user_id)
    original_key = sessions.rows()[0].review_state["original_storage_key"]
    real_delete = InMemoryStore.adelete
    monkeypatch.setattr(
        InMemoryStore,
        "adelete",
        AsyncMock(side_effect=RuntimeError("temporary storage failure")),
    )
    redacted = await review.submit_decisions(
        user(),
        pending.id,
        snapshot.revision,
        [
            {"occurrence_index": index, "decision": "redact"}
            for index in range(len(snapshot.occurrences))
        ],
    )
    assert store.get(namespace, original_key) is not None

    with pytest.raises(services.DocumentStorageError, match="could not be removed"):
        await review.confirm(user(), pending.id, redacted.revision)

    row = sessions.rows()[0]
    assert row.status == "pending_review"
    assert row.review_state is not None
    assert store.get(namespace, original_key) is not None

    monkeypatch.setattr(InMemoryStore, "adelete", real_delete)
    published = await review.confirm(user(), pending.id, redacted.revision)

    assert sessions.rows()[0].status == "ready"
    assert store.get(namespace, original_key) is None
    published_body = store.get(namespace, published.storage_key)
    assert published_body is not None
    assert published_body.value["content"] == redacted.text


@pytest.mark.asyncio
async def test_accepted_sensitive_value_is_excluded_from_document_previews(ingestion):
    service, sessions, store, parser = ingestion
    text = "Contact user@example.org for assistance."
    parser.parse.return_value = text
    pending = await service.ingest_document(user(), upload())
    assert isinstance(pending, services.PendingDocumentReviewReference)
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    snapshot = await review.start_or_resume(user(), pending.id)
    decisions = [
        {"occurrence_index": index, "decision": "accept"}
        for index in range(len(snapshot.occurrences))
    ]
    decided = await review.submit_decisions(
        user(), pending.id, snapshot.revision, decisions
    )
    metadata = await review.confirm(user(), pending.id, decided.revision)
    listed = await services.DocumentLibraryService(
        cast("async_sessionmaker[AsyncSession]", sessions)
    ).list_documents(user())

    assert (
        store.get(get_document_namespace(user().user_id), metadata.storage_key).value[
            "content"
        ]
        == text
    )
    assert "user@example.org" not in metadata.preview
    assert listed[0].preview is not None
    assert "user@example.org" not in listed[0].preview
    assert "[REDACTED: EMAIL]" in metadata.preview


@pytest.mark.asyncio
async def test_manual_rereview_without_scanning_preserves_known_preview_mask(ingestion):
    service, sessions, _, parser = ingestion
    parser.parse.return_value = "Contact user@example.org for assistance."
    pending = await service.ingest_document(user(), upload())
    assert isinstance(pending, services.PendingDocumentReviewReference)
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    snapshot = await review.start_or_resume(user(), pending.id)
    accepted = await review.submit_decisions(
        user(),
        pending.id,
        snapshot.revision,
        [
            {"occurrence_index": index, "decision": "accept"}
            for index in range(len(snapshot.occurrences))
        ],
    )
    published = await review.confirm(user(), pending.id, accepted.revision)
    prior_scan = published.guardrails.sensitive_content
    assert prior_scan.occurrences
    assert "user@example.org" not in published.preview

    service.sensitive_content_guardrail.enabled = False
    rereview = await review.start_or_resume(user(), pending.id)
    assert rereview.occurrences == ()
    unchanged = await review.confirm(user(), pending.id, rereview.revision)

    assert unchanged.preview == published.preview
    assert unchanged.guardrails.sensitive_content.occurrences == prior_scan.occurrences
    assert (
        unchanged.guardrails.sensitive_content.confirmed_at == prior_scan.confirmed_at
    )

    changed_review = await review.start_or_resume(user(), pending.id)
    with pytest.raises(services.DocumentScanError):
        await review.save_text(
            user(),
            pending.id,
            changed_review.revision,
            changed_review.text.replace("assistance", "help"),
        )


@pytest.mark.asyncio
@pytest.mark.parametrize("stored_preview", ["[REDACTED] transfer", None])
@pytest.mark.parametrize("coverage", ["incomplete", "failed"])
async def test_manual_rereview_without_scanning_does_not_rebuild_legacy_preview(
    ingestion, stored_preview, coverage
):
    service, sessions, _, parser = ingestion
    parser.parse.return_value = SENSITIVE_TEXT
    pending = await service.ingest_document(user(), upload())
    assert isinstance(pending, services.PendingDocumentReviewReference)
    published = await confirm_pending(sessions, service.settings, pending)
    findings = [
        finding.model_dump()
        for finding in published.guardrails.sensitive_content.findings or ()
    ]
    assert findings

    async with sessions.begin() as session:
        row = await DocumentRepository(session).get_document(user().user_id, pending.id)
        assert row is not None
        row.preview = "[REDACTED] transfer"
        row.preview_kind = "initial_excerpt"
        row.guardrails = {
            "sensitive_content": {
                "legacy_findings": findings,
                "occurrences": None,
                "confirmed_at": None,
                "coverage": coverage,
            }
        }

    service.sensitive_content_guardrail.enabled = False
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    snapshot = await review.start_or_resume(user(), pending.id)
    with pytest.raises(services.DocumentScanError, match="cannot be checked safely"):
        await review.save_text(
            user(), pending.id, snapshot.revision, f"{snapshot.text} edited"
        )

    if stored_preview is None:
        async with sessions.begin() as session:
            row = await DocumentRepository(session).get_document(
                user().user_id, pending.id
            )
            assert row is not None and row.review_state is not None
            state = dict(row.review_state)
            previous = dict(state["previous"])
            previous["preview"] = None
            state["previous"] = previous
            row.review_state = state
            row.preview = None
            row.preview_kind = None
        with pytest.raises(services.DocumentScanError, match="preview"):
            await review.confirm(user(), pending.id, snapshot.revision)
        assert sessions.rows()[0].status == "pending_review"
        return

    unchanged = await review.confirm(user(), pending.id, snapshot.revision)

    assert unchanged.preview == stored_preview
    assert "Sommer2024!" not in unchanged.preview
    assert "DE89 3704 0044 0532 0130 00" not in unchanged.preview
    assert unchanged.guardrails.sensitive_content.findings
    assert sessions.rows()[0].guardrails["sensitive_content"]["coverage"] == coverage


@pytest.mark.asyncio
async def test_manual_review_without_prior_scan_can_still_edit_text(ingestion):
    service, sessions, _, parser = ingestion
    service.sensitive_content_guardrail.enabled = False
    parser.parse.return_value = "Plain extracted text."
    pending = await service.ingest_document(user(), upload())
    assert isinstance(pending, services.PendingDocumentReviewReference)
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    published = await confirm_pending(sessions, service.settings, pending)
    snapshot = await review.start_or_resume(user(), published.id)

    edited = await review.save_text(
        user(), published.id, snapshot.revision, "Updated plain extracted text."
    )
    result = await review.confirm(user(), published.id, edited.revision)

    assert result.preview.startswith("Updated plain extracted text.")
    assert result.guardrails.sensitive_content.occurrences is None


@pytest.mark.asyncio
async def test_committed_review_edit_survives_cleanup_bookkeeping_failure_and_retries(
    ingestion,
):
    service, sessions, store, parser = ingestion
    parser.parse.return_value = "Plain extracted text."
    service.sensitive_content_guardrail.enabled = True
    pending = await service.ingest_document(user(), upload())
    ready = await confirm_pending(sessions, service.settings, pending)
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    snapshot = await review.start_or_resume(user(), ready.id)
    namespace = get_document_namespace(user().user_id)
    first_edit = await review.save_text(
        user(), ready.id, snapshot.revision, "First edited text."
    )
    retired_draft = sessions.rows()[0].review_state["draft_storage_key"]
    sessions.fail_commit = sessions.phases + 3

    edited = await review.save_text(
        user(), ready.id, first_edit.revision, "Updated extracted text."
    )

    row = sessions.rows()[0]
    assert row.review_state["revision"] == edited.revision
    assert retired_draft in row.review_state["draft_cleanup_keys"]
    assert store.get(namespace, retired_draft) is None

    retried = await review.save_text(
        user(), ready.id, edited.revision, "Updated extracted text again."
    )

    row = sessions.rows()[0]
    assert retried.text == "Updated extracted text again."
    assert retired_draft not in row.review_state["draft_cleanup_keys"]
    assert store.get(namespace, retired_draft) is None


@pytest.mark.asyncio
async def test_review_edit_still_reports_failure_before_state_commit(ingestion):
    service, sessions, store, parser = ingestion
    parser.parse.return_value = "Plain extracted text."
    service.sensitive_content_guardrail.enabled = True
    pending = await service.ingest_document(user(), upload())
    ready = await confirm_pending(sessions, service.settings, pending)
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    snapshot = await review.start_or_resume(user(), ready.id)
    original_key = sessions.rows()[0].review_state["draft_storage_key"]
    sessions.fail_commit = sessions.phases + 2

    with pytest.raises(RuntimeError, match="commit failed"):
        await review.save_text(
            user(), ready.id, snapshot.revision, "Updated extracted text."
        )

    row = sessions.rows()[0]
    assert row.review_state["revision"] == snapshot.revision
    assert row.review_state["draft_storage_key"] == original_key
    assert (
        store.get(get_document_namespace(user().user_id), original_key).value["content"]
        == snapshot.text
    )


@pytest.mark.asyncio
async def test_publication_database_failure_does_not_log_sensitive_values(
    ingestion, monkeypatch
):
    service, sessions, _, parser = ingestion
    sensitive_value = "user@example.org"
    parser.parse.return_value = f"Contact {sensitive_value} for assistance."
    pending = await service.ingest_document(user(), upload())
    assert isinstance(pending, services.PendingDocumentReviewReference)
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    snapshot = await review.start_or_resume(user(), pending.id)
    decisions = [
        {"occurrence_index": index, "decision": "accept"}
        for index in range(len(snapshot.occurrences))
    ]
    decided = await review.submit_decisions(
        user(), pending.id, snapshot.revision, decisions
    )
    safe_log = MagicMock()
    monkeypatch.setattr(services.logger, "error", safe_log)
    monkeypatch.setattr(
        DocumentRepository,
        "publish_review",
        AsyncMock(side_effect=RuntimeError(sensitive_value)),
    )

    with pytest.raises(services.DocumentStorageError, match="could not be published"):
        await review.confirm(user(), pending.id, decided.revision)

    assert sensitive_value not in str(safe_log.call_args)


@pytest.mark.asyncio
async def test_confirm_retry_does_not_delete_the_published_body(ingestion, monkeypatch):
    service, sessions, store, parser = ingestion
    text = "A clean document."
    parser.parse.return_value = text
    pending = await service.ingest_document(user(), upload())
    assert isinstance(pending, services.PendingDocumentReviewReference)
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    snapshot = await review.start_or_resume(user(), pending.id)
    real_publish_review = DocumentRepository.publish_review
    failed = False

    async def fail_first_publish(self, *args, **kwargs):
        nonlocal failed
        if not failed:
            failed = True
            raise RuntimeError("temporary publication failure")
        return await real_publish_review(self, *args, **kwargs)

    monkeypatch.setattr(DocumentRepository, "publish_review", fail_first_publish)

    with pytest.raises(services.DocumentStorageError, match="could not be published"):
        await review.confirm(user(), pending.id, snapshot.revision)

    row = sessions.rows()[0]
    publish_key = row.review_state["draft_cleanup_keys"][0]
    assert store.get(get_document_namespace(user().user_id), publish_key) is not None

    published = await review.confirm(user(), pending.id, snapshot.revision)

    body = store.get(get_document_namespace(user().user_id), published.storage_key)
    assert published.storage_key == publish_key
    assert body is not None and body.value["content"] == text
    assert published.storage_key not in sessions.rows()[0].retired_storage_keys


@pytest.mark.asyncio
async def test_edited_upload_can_retry_publication_after_original_draft_cleanup(
    ingestion, monkeypatch
):
    service, sessions, store, parser = ingestion
    parser.parse.return_value = "Contact user@example.org for assistance."
    pending = await service.ingest_document(user(), upload())
    assert isinstance(pending, services.PendingDocumentReviewReference)
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    snapshot = await review.start_or_resume(user(), pending.id)
    original_key = sessions.rows()[0].review_state["original_storage_key"]
    edited = await review.save_text(
        user(), pending.id, snapshot.revision, "Contact user@example.org for help."
    )
    decided = await review.submit_decisions(
        user(),
        pending.id,
        edited.revision,
        [
            {"occurrence_index": index, "decision": "accept"}
            for index in range(len(edited.occurrences))
        ],
    )
    real_publish_review = DocumentRepository.publish_review
    failed = False

    async def fail_first_publish(self, *args, **kwargs):
        nonlocal failed
        if not failed:
            failed = True
            raise RuntimeError("temporary publication failure")
        return await real_publish_review(self, *args, **kwargs)

    monkeypatch.setattr(DocumentRepository, "publish_review", fail_first_publish)

    with pytest.raises(services.DocumentStorageError, match="could not be published"):
        await review.confirm(user(), pending.id, decided.revision)

    namespace = get_document_namespace(user().user_id)
    assert store.get(namespace, original_key) is None
    row = sessions.rows()[0]
    assert row.status == "pending_review"
    assert (
        row.review_state["original_storage_key"]
        == row.review_state["draft_storage_key"]
    )
    assert original_key in row.review_state["draft_cleanup_keys"]

    published = await review.confirm(user(), pending.id, decided.revision)

    body = store.get(namespace, published.storage_key)
    assert sessions.rows()[0].status == "ready"
    assert body is not None and body.value["content"] == decided.text


@pytest.mark.asyncio
async def test_failed_redaction_state_update_tracks_staged_draft(ingestion):
    service, sessions, store, parser = ingestion
    parser.parse.return_value = SENSITIVE_TEXT
    pending = await service.ingest_document(user(), upload())
    assert isinstance(pending, services.PendingDocumentReviewReference)
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    snapshot = await review.start_or_resume(user(), pending.id)
    sessions.fail_commit = sessions.phases + 2
    decisions = [
        {"occurrence_index": index, "decision": "redact"}
        for index in range(len(snapshot.occurrences))
    ]

    with pytest.raises(RuntimeError, match="commit failed"):
        await review.submit_decisions(user(), pending.id, snapshot.revision, decisions)

    row = sessions.rows()[0]
    active_key = row.review_state["draft_storage_key"]
    staged_keys = row.review_state["draft_cleanup_keys"]
    assert len(staged_keys) == 1 and staged_keys[0] != active_key
    assert store.get(get_document_namespace(user().user_id), staged_keys[0])

    await review.cancel(user(), pending.id)
    assert sessions.rows() == []
    assert store.search(get_document_namespace(user().user_id)) == []


@pytest.mark.asyncio
async def test_cancel_new_review_removes_pending_document(ingestion):
    service, sessions, store, parser = ingestion
    parser.parse.return_value = SENSITIVE_TEXT
    pending = await service.ingest_document(user(), upload())
    assert isinstance(pending, services.PendingDocumentReviewReference)
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )

    await review.cancel(user(), pending.id)

    assert sessions.rows() == []
    assert store.search(get_document_namespace(user().user_id)) == []


@pytest.mark.asyncio
async def test_cancel_new_review_retries_cleanup_of_deleting_row(
    ingestion, monkeypatch
):
    service, sessions, store, parser = ingestion
    parser.parse.return_value = SENSITIVE_TEXT
    pending = await service.ingest_document(user(), upload())
    assert isinstance(pending, services.PendingDocumentReviewReference)
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    real_delete = InMemoryStore.adelete
    monkeypatch.setattr(
        InMemoryStore,
        "adelete",
        AsyncMock(side_effect=RuntimeError("delete unavailable")),
    )

    with pytest.raises(RuntimeError, match="delete unavailable"):
        await review.cancel(user(), pending.id)
    row = sessions.rows()[0]
    assert row.status == "deleting" and row.review_state["mode"] == "new"

    monkeypatch.setattr(InMemoryStore, "adelete", real_delete)
    await review.cancel(user(), pending.id)
    assert sessions.rows() == []
    assert store.search(get_document_namespace(user().user_id)) == []


@pytest.mark.asyncio
async def test_review_is_owner_only_and_rejects_stale_revisions(ingestion):
    service, sessions, _, parser = ingestion
    parser.parse.return_value = SENSITIVE_TEXT
    pending = await service.ingest_document(user(), upload())
    assert isinstance(pending, services.PendingDocumentReviewReference)
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )

    with pytest.raises(services.DocumentUnavailableError):
        await review.start_or_resume(user("another-owner"), pending.id)

    snapshot = await review.start_or_resume(user(), pending.id)
    stale_revision = "r1-stale"
    decisions = [
        {"occurrence_index": index, "decision": "accept"}
        for index, _ in enumerate(snapshot.occurrences)
    ]
    with pytest.raises(services.DocumentReviewConflictError):
        await review.submit_decisions(user(), pending.id, stale_revision, decisions)
    with pytest.raises(services.DocumentReviewConflictError):
        await review.confirm(user(), pending.id, stale_revision)

    assert sessions.rows()[0].status == "pending_review"


@pytest.mark.asyncio
async def test_clean_upload_text_edits_rescan_preserve_original_and_require_fresh_review(
    ingestion,
):
    service, sessions, store, parser = ingestion
    original = "🙂 extracted\r\nsecond line"
    parser.parse.return_value = original
    pending = await service.ingest_document(user(), upload())
    assert isinstance(pending, services.PendingDocumentReviewReference)
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    snapshot = await review.start_or_resume(user(), pending.id)
    assert snapshot.original_text == original
    assert snapshot.text == original
    assert snapshot.occurrences == ()

    edited_text = "🙂 corrected new@example.org\r\nsecond line"
    updated = await review.save_text(user(), pending.id, snapshot.revision, edited_text)
    assert updated.original_text == original
    assert updated.text == edited_text
    assert updated.edited is True
    assert updated.edited_by == user().user_id
    assert updated.edited_at is not None
    assert updated.revision != snapshot.revision
    assert len(updated.occurrences) == 1
    assert updated.occurrences[0].start == edited_text.index("new@example.org")

    namespace = get_document_namespace(user().user_id)
    row = sessions.rows()[0]
    assert row.status == "pending_review"
    assert (
        store.get(namespace, row.review_state["original_storage_key"]).value["content"]
        == original
    )
    assert (
        store.get(namespace, row.review_state["draft_storage_key"]).value["content"]
        == edited_text
    )
    with pytest.raises(services.DocumentReviewConflictError):
        await review.save_text(user(), pending.id, snapshot.revision, "stale text")
    with pytest.raises(services.DocumentReviewConflictError):
        await review.confirm(user(), pending.id, snapshot.revision)
    with pytest.raises(services.InvalidDocumentReviewDecisionsError):
        await review.confirm(user(), pending.id, updated.revision)

    decided = await review.submit_decisions(
        user(),
        pending.id,
        updated.revision,
        [{"occurrence_index": 0, "decision": "accept"}],
    )
    published = await review.confirm(user(), pending.id, decided.revision)
    stored = store.get(namespace, published.storage_key)
    assert stored is not None and stored.value["content"] == edited_text
    assert published.guardrails.sensitive_content.edited is True
    assert published.guardrails.sensitive_content.edited_by == user().user_id
    assert published.guardrails.sensitive_content.edited_at is not None


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "text,error",
    [
        ("", services.EmptyDocumentExtractionError),
        ("invalid\x00text", services.InvalidDocumentTextError),
        ("é" * 9, services.DocumentSizeExceededError),
    ],
)
async def test_text_edit_enforces_extracted_text_constraints(ingestion, text, error):
    service, sessions, _, parser = ingestion
    service.settings = DocumentConfig(max_text_bytes=16)
    parser.parse.return_value = "safe"
    pending = await service.ingest_document(user(), upload())
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    snapshot = await review.start_or_resume(user(), pending.id)

    with pytest.raises(error):
        await review.save_text(user(), pending.id, snapshot.revision, text)

    assert (await review.get_review(user(), pending.id)).revision == snapshot.revision


@pytest.mark.asyncio
async def test_submit_decisions_enforces_text_byte_limit(ingestion):
    service, sessions, _, parser = ingestion
    service.settings = DocumentConfig(max_text_bytes=12)
    parser.parse.return_value = "a@b.de"
    pending = await service.ingest_document(user(), upload())
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    snapshot = await review.start_or_resume(user(), pending.id)
    assert len(snapshot.occurrences) == 1

    with pytest.raises(services.DocumentSizeExceededError):
        await review.submit_decisions(
            user(),
            pending.id,
            snapshot.revision,
            [{"occurrence_index": 0, "decision": "redact"}],
        )

    unchanged = await review.get_review(user(), pending.id)
    assert unchanged.text == snapshot.text
    assert unchanged.revision == snapshot.revision


@pytest.mark.asyncio
async def test_text_edit_scan_failure_leaves_the_previous_revision_unchanged(
    ingestion, monkeypatch
):
    service, sessions, _, parser = ingestion
    parser.parse.return_value = "safe extracted text"
    pending = await service.ingest_document(user(), upload())
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    snapshot = await review.start_or_resume(user(), pending.id)

    def fail_scan(*_args, **_kwargs):
        raise RuntimeError("private scanner failure")

    monkeypatch.setattr(services, "scan_text", fail_scan)
    with pytest.raises(services.DocumentScanError):
        await review.save_text(
            user(), pending.id, snapshot.revision, "safe edited text"
        )

    unchanged = await review.get_review(user(), pending.id)
    assert unchanged.text == snapshot.text
    assert unchanged.revision == snapshot.revision


@pytest.mark.asyncio
async def test_review_hides_lock_state_from_non_owners(ingestion):
    service, sessions, _, parser = ingestion
    parser.parse.return_value = SENSITIVE_TEXT
    pending = await service.ingest_document(user(), upload())
    assert isinstance(pending, services.PendingDocumentReviewReference)
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    sessions.locked_ids.add(pending.id)

    with pytest.raises(services.DocumentUnavailableError):
        await review.start_or_resume(user("another-owner"), pending.id)
    with pytest.raises(services.DocumentProcessingError):
        await review.start_or_resume(user(), pending.id)


@pytest.mark.asyncio
async def test_every_released_version_gets_its_own_storage_key(ingestion):
    """Chats read without a lock and detect a new version only by its new key."""
    service, sessions, store, _ = ingestion
    pending = await service.ingest_document(user(), upload())
    released = [await confirm_pending(sessions, service.settings, pending)]
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    for text in ("Second version.", "Third version."):
        snapshot = await review.start_or_resume(user(), pending.id)
        edited = await review.save_text(user(), pending.id, snapshot.revision, text)
        released.append(await review.confirm(user(), pending.id, edited.revision))
        body = store.get(
            get_document_namespace(user().user_id), released[-1].storage_key
        )
        assert body.value["content"] == text

    assert len({document.storage_key for document in released}) == 3


@pytest.mark.asyncio
async def test_cancelling_manual_review_restores_previous_ready_document(ingestion):
    service, sessions, store, parser = ingestion
    parser.parse.return_value = "Plain extracted text"
    service.sensitive_content_guardrail.enabled = True
    pending = await service.ingest_document(user(), upload())
    ready = await confirm_pending(sessions, service.settings, pending)
    original_body = store.get(
        get_document_namespace(user().user_id), ready.storage_key
    ).value["content"]
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )

    snapshot = await review.start_or_resume(user(), ready.id)
    assert snapshot.text == original_body
    assert sessions.rows()[0].status == "pending_review"
    await review.cancel(user(), ready.id)

    row = sessions.rows()[0]
    assert row.status == "ready"
    assert row.retired_storage_keys == []
    assert row.storage_key == ready.storage_key
    assert row.text_length == ready.text_length
    assert row.preview == ready.preview
    assert (
        store.get(get_document_namespace(user().user_id), ready.storage_key).value[
            "content"
        ]
        == original_body
    )


@pytest.mark.asyncio
async def test_failed_manual_review_cancel_retains_draft_for_library_cleanup(
    ingestion, monkeypatch
):
    service, sessions, store, parser = ingestion
    parser.parse.return_value = "Plain extracted text"
    service.sensitive_content_guardrail.enabled = True
    pending = await service.ingest_document(user(), upload())
    ready = await confirm_pending(sessions, service.settings, pending)
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )
    await review.start_or_resume(user(), ready.id)
    row = sessions.rows()[0]
    draft_key = row.review_state["draft_storage_key"]
    real_delete = InMemoryStore.adelete
    monkeypatch.setattr(
        InMemoryStore,
        "adelete",
        AsyncMock(side_effect=RuntimeError("delete unavailable")),
    )

    with pytest.raises(RuntimeError, match="delete unavailable"):
        await review.cancel(user(), ready.id)

    row = sessions.rows()[0]
    assert row.status == "ready" and row.review_state is None
    assert draft_key in row.retired_storage_keys
    assert store.get(get_document_namespace(user().user_id), draft_key)

    monkeypatch.setattr(InMemoryStore, "adelete", real_delete)
    library = services.DocumentLibraryService(
        cast("async_sessionmaker[AsyncSession]", sessions)
    )
    await library.delete_document(user(), ready.id)
    assert sessions.rows() == []
    assert store.search(get_document_namespace(user().user_id)) == []


@pytest.mark.asyncio
async def test_failed_manual_review_transition_tracks_written_draft(ingestion):
    service, sessions, store, parser = ingestion
    parser.parse.return_value = "Plain extracted text"
    service.sensitive_content_guardrail.enabled = True
    pending = await service.ingest_document(user(), upload())
    ready = await confirm_pending(sessions, service.settings, pending)
    sessions.fail_commit = sessions.phases + 2
    review = services.DocumentReviewService(
        cast("async_sessionmaker[AsyncSession]", sessions), service.settings
    )

    with pytest.raises(RuntimeError, match="commit failed"):
        await review.start_or_resume(user(), ready.id)

    row = sessions.rows()[0]
    assert row.status == "ready"
    assert len(row.retired_storage_keys) == 1
    draft_key = row.retired_storage_keys[0]
    assert (
        store.get(get_document_namespace(user().user_id), draft_key).value["content"]
        == "Plain extracted text"
    )


def test_redaction_offsets_are_unicode_code_point_offsets():
    text = "🙂 user@example.org"
    start = text.index("user")
    result = services._redact_occurrences(
        text,
        [{"category": "email", "start": start, "end": start + len("user@example.org")}],
        {0},
    )

    assert result == "🙂 [REDACTED: EMAIL]"


def test_overlapping_redactions_preserve_all_entity_types():
    text = "shared-sensitive-value"
    occurrences = [
        {"category": "email", "start": 0, "end": len(text)},
        {"category": "phone", "start": 0, "end": len(text)},
        {"category": "email", "start": 0, "end": len(text)},
    ]

    result = services._redact_occurrences(text, occurrences, {0})

    assert result == "[REDACTED: EMAIL, PHONE]"


def test_adjacent_redactions_keep_separate_entity_markers():
    result = services._redact_occurrences(
        "emailphone",
        [
            {"category": "email", "start": 0, "end": 5},
            {"category": "phone", "start": 5, "end": 10},
        ],
        {0, 1},
    )

    assert result == "[REDACTED: EMAIL][REDACTED: PHONE]"


@pytest.mark.parametrize(
    "category",
    [
        "email",
        "phone",
        "iban",
        "credit_card",
        "tax_id",
        "social_security_number",
        "id_document_number",
        "date_of_birth",
        "private_key",
        "access_token",
        "jwt",
        "connection_string",
        "credential_assignment",
        "high_entropy_secret",
    ],
)
def test_redaction_marker_supports_each_sensitive_content_category(category):
    result = services._redact_occurrences(
        "sensitive", [{"category": category, "start": 0, "end": 9}], {0}
    )

    assert result == f"[REDACTED: {category.upper()}]"


def test_redaction_uses_generic_marker_for_missing_category():
    result = services._redact_occurrences("sensitive", [{"start": 0, "end": 9}], {0})

    assert result == "[REDACTED]"


@pytest.mark.asyncio
async def test_disabled_scan_stores_no_findings(ingestion):
    _, sessions, _, parser = ingestion
    parser.parse.return_value = SENSITIVE_TEXT
    guardrail_configs = {
        "sensitive_content": SensitiveContentGuardrailConfig(enabled=False)
    }
    service = services.DocumentIngestionService(
        cast("async_sessionmaker[AsyncSession]", sessions),
        DocumentConfig(),
        guardrail_configs,
    )

    pending = await service.ingest_document(user(), upload())
    assert isinstance(pending, services.PendingDocumentReviewReference)
    metadata = await confirm_pending(
        sessions, service.settings, pending, guardrail_configs=guardrail_configs
    )

    assert isinstance(metadata, services.SelectedDocument)
    assert metadata.guardrails.sensitive_content == services.NOT_SCANNED
    assert sessions.rows()[0].guardrails["sensitive_content"]["coverage"] == "disabled"
    assert sessions.rows()[0].guardrails["sensitive_content"]["occurrences"] is None
    assert (await resolve(sessions, [metadata.id])).document_ids == (metadata.id,)


@pytest.mark.asyncio
async def test_scanner_failure_releases_reservation_and_blocks_upload(
    ingestion, monkeypatch
):
    service, sessions, _, parser = ingestion
    parser.parse.return_value = SENSITIVE_TEXT

    def fail(*_args, **_kwargs):
        raise RuntimeError("scanner bug")

    monkeypatch.setattr(services, "scan_text", fail)

    with pytest.raises(services.DocumentScanError):
        await service.ingest_document(user(), upload())
    assert sessions.rows() == []
