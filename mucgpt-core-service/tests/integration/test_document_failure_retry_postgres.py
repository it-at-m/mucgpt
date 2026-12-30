"""Real PostgreSQL HTTP coverage for durable document failure states."""

import asyncio
import io
import os
from contextlib import asynccontextmanager, contextmanager
from datetime import UTC, datetime, timedelta
from time import monotonic
from types import SimpleNamespace
from typing import Any, cast
from unittest.mock import AsyncMock
from uuid import UUID

import anyio
import psycopg
import pytest
from fastapi import UploadFile
from langgraph.store.base import PutOp
from psycopg import sql
from psycopg.conninfo import make_conninfo
from psycopg_pool import AsyncConnectionPool, PoolTimeout
from sqlalchemy import text, update
from starlette.datastructures import Headers
from tests.integration.postgres_http_harness import postgres_http_harness

import core.document_service as document_service
from config.settings import DocumentConfig, SensitiveContentGuardrailConfig
from core import document_recovery, virtual_file_system_helper
from core.document_recovery import DocumentRecoveryService
from core.virtual_file_system_helper import (
    FileStoreManager,
    create_document_backend,
    get_document_namespace,
    get_document_storage_key,
)
from database.database_models import Document
from database.document_catalog import DocumentCatalogManager
from database.document_lock import document_work_lock
from database.document_repo import DOCUMENT_LIMIT, DocumentRepository

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        not os.getenv("MUCGPT_LIFECYCLE_POSTGRES_HOST"),
        reason="real PostgreSQL opt-in required",
    ),
]


async def _catalog_document(user_id: str, document_id: str) -> Document | None:
    async with DocumentCatalogManager.get_session_factory()() as session:
        return await DocumentRepository(session).get_document(user_id, document_id)


async def _body_exists(user_id: str, document_id: str) -> bool:
    namespace = get_document_namespace(user_id)
    canonical_id = str(UUID(document_id))
    return any(
        item.key == get_document_storage_key(document_id)
        or item.key.startswith(f"/{canonical_id}.review-")
        for item in await FileStoreManager.get_store().asearch(namespace)
    )


def _expire_upload_deadlines(monkeypatch: pytest.MonkeyPatch) -> None:
    """Treat every processing row as older than its upload's ingestion deadline."""
    for module in (document_service, document_recovery):
        monkeypatch.setattr(
            module,
            "earliest_live_upload",
            lambda _settings: datetime.now(UTC) + timedelta(hours=1),
        )


async def _wait_for_blocked_lifecycle_update() -> None:
    """Wait until a lifecycle UPDATE is blocked on another session's row lock."""
    deadline = asyncio.get_running_loop().time() + 5
    statement = text(
        "SELECT count(*) FROM pg_stat_activity "
        "WHERE datname = current_database() "
        "AND wait_event_type = 'Lock' "
        "AND query LIKE 'UPDATE documents%' "
        "AND pid <> pg_backend_pid()"
    )
    while asyncio.get_running_loop().time() < deadline:
        async with DocumentCatalogManager.get_session_factory()() as session:
            blocked = (await session.execute(statement)).scalar_one()
        if blocked:
            return
        await asyncio.sleep(0.02)
    raise AssertionError("the lifecycle update never blocked on the row lock")


@asynccontextmanager
async def _gate_commits(harness, table: str, *, audit: bool = False):
    """Hold deferred COMMIT triggers until the test releases an advisory lock."""
    function = f"gate_{table}_commit"
    lock_id = 15710001
    async with await psycopg.AsyncConnection.connect(
        make_conninfo(**harness.database.connection_args, dbname=harness.database.name),
        autocommit=True,
    ) as connection:
        await connection.execute("SELECT pg_advisory_lock(%s)", (lock_id,))
        if audit:
            await connection.execute(
                "CREATE TABLE document_commit_audit ("
                "id bigserial PRIMARY KEY, op text NOT NULL, "
                "old_status text, new_status text)"
            )
        audit_sql = (
            "INSERT INTO document_commit_audit(op, old_status, new_status) VALUES ("
            "TG_OP, CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.status END, "
            "CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE NEW.status END); "
            if audit
            else ""
        )
        await connection.execute(
            sql.SQL(
                "CREATE FUNCTION {}() RETURNS trigger LANGUAGE plpgsql AS "
                "$$ BEGIN {}PERFORM pg_advisory_xact_lock({}); RETURN NULL; END $$"
            ).format(sql.Identifier(function), sql.SQL(audit_sql), sql.Literal(lock_id))
        )
        await connection.execute(
            sql.SQL(
                "CREATE CONSTRAINT TRIGGER {} AFTER INSERT OR UPDATE OR DELETE ON {} "
                "DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION {}()"
            ).format(
                sql.Identifier(function),
                sql.Identifier(table),
                sql.Identifier(function),
            )
        )

        async def release():
            await connection.execute("SELECT pg_advisory_unlock(%s)", (lock_id,))

        yield release


async def _committing_session_pid() -> int | None:
    """Return the backend pid currently inside COMMIT, if any."""
    async with DocumentCatalogManager.get_session_factory()() as session:
        return await session.scalar(
            text(
                "SELECT pid FROM pg_stat_activity "
                "WHERE datname = current_database() "
                "AND pid <> pg_backend_pid() "
                "AND state = 'active' AND query LIKE 'COMMIT%' "
                "AND wait_event_type = 'Lock' "
                "LIMIT 1"
            )
        )


async def _wait_for_commit() -> int:
    with anyio.fail_after(10):
        while (pid := await _committing_session_pid()) is None:
            await anyio.sleep(0.01)
        return pid


async def _expire_scopes(*scopes: anyio.CancelScope) -> None:
    """Start a short deadline only after COMMIT is observed, and await expiry."""
    deadline = anyio.current_time() + 0.05
    for scope in scopes:
        scope.deadline = deadline
    with anyio.fail_after(5):
        while not all(scope.cancel_called for scope in scopes):
            await anyio.sleep(0.01)


async def _assert_lock_released(document_id: str) -> None:
    async with document_work_lock(
        DocumentCatalogManager.get_session_factory(), document_id
    ) as acquired:
        assert acquired


@pytest.mark.asyncio
@pytest.mark.parametrize("failure", ["parser", "store", "finalization"])
async def test_failed_upload_phases_leave_no_durable_document(
    monkeypatch: pytest.MonkeyPatch, failure: str
) -> None:
    """Failures before or during publication fully compensate their reservation."""
    async with postgres_http_harness(monkeypatch) as harness:
        if failure == "parser":
            harness.parser.parse = AsyncMock(side_effect=RuntimeError("parser failed"))
        elif failure == "store":
            monkeypatch.setattr(
                document_service,
                "document_store_write",
                AsyncMock(side_effect=RuntimeError("write failed")),
            )
        else:
            monkeypatch.setattr(
                DocumentRepository,
                "mark_pending_review",
                AsyncMock(return_value=False),
            )

        response = await harness.upload_document()

        assert response.status_code == 500
        assert response.json() == {"detail": "Document could not be stored."}
        assert (await harness.client.get("/v1/documents")).json() == []
        async with DocumentCatalogManager.get_session_factory()() as session:
            assert (
                await DocumentRepository(session).list_documents(harness.owner.user_id)
                == []
            )
        namespace = get_document_namespace(harness.owner.user_id)
        assert await FileStoreManager.get_store().asearch(namespace) == []


@pytest.mark.asyncio
@pytest.mark.parametrize("cleanup_failure", ["body", "catalog"])
async def test_failed_ingestion_cleanup_retains_a_retryable_deleting_row(
    monkeypatch: pytest.MonkeyPatch, cleanup_failure: str
) -> None:
    """A failed compensation keeps its slot until an HTTP deletion retry succeeds."""
    async with postgres_http_harness(monkeypatch) as harness:
        original_mark_pending_review = DocumentRepository.mark_pending_review
        monkeypatch.setattr(
            DocumentRepository,
            "mark_pending_review",
            AsyncMock(return_value=False),
        )
        original_delete_key = virtual_file_system_helper.delete_document_storage_key
        original_remove = DocumentRepository.remove_after_cleanup
        if cleanup_failure == "body":
            monkeypatch.setattr(
                virtual_file_system_helper,
                "delete_document_storage_key",
                AsyncMock(side_effect=RuntimeError("body cleanup failed")),
            )
        else:
            monkeypatch.setattr(
                DocumentRepository,
                "remove_after_cleanup",
                AsyncMock(side_effect=RuntimeError("catalog cleanup failed")),
            )

        response = await harness.upload_document()
        assert response.status_code == 500
        entries = (await harness.client.get("/v1/documents")).json()
        assert len(entries) == 1
        document_id = str(UUID(entries[0]["id"]))
        assert entries[0]["status"] == "deleting"
        assert await _body_exists(harness.owner.user_id, document_id) is (
            cleanup_failure == "body"
        )
        await _assert_lock_released(document_id)
        monkeypatch.setattr(
            virtual_file_system_helper,
            "delete_document_storage_key",
            original_delete_key,
        )
        monkeypatch.setattr(
            DocumentRepository,
            "mark_pending_review",
            original_mark_pending_review,
        )
        monkeypatch.setattr(DocumentRepository, "remove_after_cleanup", original_remove)

        # The retained deleting row is unavailable and still occupies its quota slot.
        for number in range(1, DOCUMENT_LIMIT):
            uploaded = await harness.upload_confirmed_document(f"document-{number}.txt")
            assert uploaded.status_code == 200
        assert (await harness.upload_document("over-limit.txt")).status_code == 409

        retried = await harness.client.delete(f"/v1/documents/{document_id}")
        assert retried.status_code == 204
        assert await _catalog_document(harness.owner.user_id, document_id) is None
        assert not await _body_exists(harness.owner.user_id, document_id)
        assert (
            await harness.upload_confirmed_document("replacement.txt")
        ).status_code == 200


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["processing", "ready", "deleting"])
async def test_deletion_cleans_each_stale_lifecycle_state(
    monkeypatch: pytest.MonkeyPatch, status: str
) -> None:
    """Unlocked processing and deleting rows are recoverable through normal deletion."""
    async with postgres_http_harness(monkeypatch) as harness:
        document_id = "0f1cc6f2-4e9e-4c98-93b5-c3cd2f7f1b01"
        async with DocumentCatalogManager.get_session_factory().begin() as session:
            repository = DocumentRepository(session)
            await repository.reserve_document(
                harness.owner.user_id,
                filename="stale.txt",
                mime_type="text/plain",
                original_size=1,
                document_id=document_id,
            )
            if status != "processing":
                assert await repository.mark_ready(
                    harness.owner.user_id, document_id, text_length=5, preview="stale"
                )
            if status == "deleting":
                assert await repository.mark_deleting(
                    harness.owner.user_id, document_id
                )
        if status == "ready":
            result = await create_document_backend(harness.owner.user_id).awrite(
                get_document_storage_key(document_id), "stale"
            )
            assert result.error is None

        if status == "processing":
            # A live upload may still be parsing until its deadline has passed.
            busy = await harness.client.delete(f"/v1/documents/{document_id}")
            assert busy.status_code == 409
            _expire_upload_deadlines(monkeypatch)
        deleted = await harness.client.delete(f"/v1/documents/{document_id}")

        assert deleted.status_code == 204
        assert await _catalog_document(harness.owner.user_id, document_id) is None
        assert not await _body_exists(harness.owner.user_id, document_id)
        await _assert_lock_released(document_id)


@pytest.mark.asyncio
async def test_deletion_of_ready_document_with_missing_body_frees_its_slot(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """An absent exact body is an idempotent cleanup, not a permanently stuck row."""
    async with postgres_http_harness(monkeypatch) as harness:
        document_id = "9f1cc6f2-4e9e-4c98-93b5-c3cd2f7f1b01"
        async with DocumentCatalogManager.get_session_factory().begin() as session:
            repository = DocumentRepository(session)
            await repository.reserve_document(
                harness.owner.user_id,
                filename="missing-body.txt",
                mime_type="text/plain",
                original_size=1,
                document_id=document_id,
            )
            assert await repository.mark_ready(
                harness.owner.user_id,
                document_id,
                text_length=5,
                preview="stale",
            )

        deleted = await harness.client.delete(f"/v1/documents/{document_id}")

        assert deleted.status_code == 204
        assert await _catalog_document(harness.owner.user_id, document_id) is None
        assert not await _body_exists(harness.owner.user_id, document_id)
        assert (
            await harness.upload_confirmed_document("replacement.txt")
        ).status_code == 200


@pytest.mark.asyncio
async def test_corrupt_storage_key_never_deletes_an_unrelated_body(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A catalog corruption remains visible but cannot expand cleanup scope."""
    async with postgres_http_harness(monkeypatch) as harness:
        uploaded = await harness.upload_confirmed_document()
        assert uploaded.status_code == 200
        document_id = str(UUID(uploaded.json()["id"]))
        foreign_id = "cf05806a-a8bc-4c4b-b972-617753cfdc04"
        foreign_key = get_document_storage_key(foreign_id)
        result = await create_document_backend(harness.owner.user_id).awrite(
            foreign_key, "unrelated body"
        )
        assert result.error is None
        async with DocumentCatalogManager.get_session_factory().begin() as session:
            await session.execute(
                update(Document)
                .where(Document.id == document_id)
                .values(storage_key=foreign_key)
            )

        deleted = await harness.client.delete(f"/v1/documents/{document_id}")

        assert deleted.status_code == 500
        assert await _catalog_document(harness.owner.user_id, document_id) is not None
        assert await _body_exists(harness.owner.user_id, document_id)
        assert await _body_exists(harness.owner.user_id, foreign_id)
        await _assert_lock_released(document_id)


@pytest.mark.asyncio
async def test_cancelled_deletion_finishes_cleanup_and_releases_its_lock(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A cancelled HTTP caller cannot strand document cleanup or its advisory lock."""
    async with postgres_http_harness(monkeypatch) as harness:
        uploaded = await harness.upload_confirmed_document()
        assert uploaded.status_code == 200
        document_id = str(UUID(uploaded.json()["id"]))
        original_delete = virtual_file_system_helper.delete_document_body

        with anyio.CancelScope() as caller:

            async def cancel_after_body(user_id: str, requested_id: str) -> None:
                await original_delete(user_id, requested_id)
                caller.cancel()
                await anyio.sleep(0)

            monkeypatch.setattr(
                virtual_file_system_helper, "delete_document_body", cancel_after_body
            )
            await harness.client.delete(f"/v1/documents/{document_id}")

        assert caller.cancel_called
        assert await _catalog_document(harness.owner.user_id, document_id) is None
        assert not await _body_exists(harness.owner.user_id, document_id)
        await _assert_lock_released(document_id)


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["processing", "deleting"])
async def test_recovery_reclaims_a_stale_row_and_its_body(
    monkeypatch: pytest.MonkeyPatch, status: str
) -> None:
    """A row left by a dead worker is finished once no worker owns its lock."""
    async with postgres_http_harness(monkeypatch) as harness:
        document_id = "6b9c4f2e-3e58-4a1b-9f13-2b7f0c7f9d21"
        async with DocumentCatalogManager.get_session_factory().begin() as session:
            repository = DocumentRepository(session)
            await repository.reserve_document(
                harness.owner.user_id,
                filename="stale.txt",
                mime_type="text/plain",
                original_size=1,
                document_id=document_id,
            )
            if status == "deleting":
                assert await repository.mark_deleting(
                    harness.owner.user_id, document_id
                )
            await session.execute(
                update(Document)
                .where(Document.id == document_id)
                .values(created_at=datetime.now(UTC) - timedelta(hours=1))
            )
        result = await create_document_backend(harness.owner.user_id).awrite(
            get_document_storage_key(document_id), "stale"
        )
        assert result.error is None

        report = await DocumentRecoveryService(
            DocumentCatalogManager.get_session_factory()
        ).reconcile_once()

        assert (report.recovered, report.failed) == (1, 0)
        assert await _catalog_document(harness.owner.user_id, document_id) is None
        assert not await _body_exists(harness.owner.user_id, document_id)
        assert (await harness.client.get("/v1/documents")).json() == []
        await _assert_lock_released(document_id)


@pytest.mark.asyncio
async def test_recovery_leaves_a_row_owned_by_a_live_worker(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The advisory lock keeps recovery away from in-flight work."""
    async with postgres_http_harness(monkeypatch) as harness:
        document_id = "d0f2a9a1-6a2e-4f43-b4d3-1f4f2a1f9d10"
        async with DocumentCatalogManager.get_session_factory().begin() as session:
            repository = DocumentRepository(session)
            await repository.reserve_document(
                harness.owner.user_id,
                filename="busy.txt",
                mime_type="text/plain",
                original_size=1,
                document_id=document_id,
            )
            await session.execute(
                update(Document)
                .where(Document.id == document_id)
                .values(created_at=datetime.now(UTC) - timedelta(hours=1))
            )
        async with document_work_lock(
            DocumentCatalogManager.get_session_factory(), document_id
        ) as acquired:
            assert acquired
            report = await DocumentRecoveryService(
                DocumentCatalogManager.get_session_factory()
            ).reconcile_once()

        assert (report.recovered, report.failed) == (0, 0)
        assert report.busy == 1
        document = await _catalog_document(harness.owner.user_id, document_id)
        assert document is not None and document.status == "processing"


@pytest.mark.asyncio
async def test_rejected_deletion_does_not_fail_the_upload_it_overlaps(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Parsing ends while a deletion still holds the lock for its status check."""
    async with postgres_http_harness(monkeypatch) as harness:
        parsing, checking = asyncio.Event(), asyncio.Event()
        upload_in_progress = DocumentRepository.upload_in_progress

        async def parse(file):
            parsing.set()
            await checking.wait()
            return "Parsed text"

        async def slow_check(self, *args):
            checking.set()
            await asyncio.sleep(0.3)
            return await upload_in_progress(self, *args)

        harness.parser.parse = parse
        monkeypatch.setattr(DocumentRepository, "upload_in_progress", slow_check)
        upload = asyncio.create_task(harness.upload_document())
        await parsing.wait()
        async with DocumentCatalogManager.get_session_factory()() as session:
            document_id = await session.scalar(text("SELECT id FROM documents"))

        with pytest.raises(document_service.DocumentProcessingError, match="busy"):
            await document_service.DocumentLibraryService(
                DocumentCatalogManager.get_session_factory()
            ).delete_document(harness.owner, document_id)

        assert (await upload).status_code == 202
        document = await _catalog_document(harness.owner.user_id, document_id)
        assert document is not None and document.status == "pending_review"


@pytest.mark.asyncio
@pytest.mark.parametrize("reclaimer", ["deletion", "recovery"])
async def test_late_store_write_is_fenced_from_deletion_and_recovery(
    monkeypatch: pytest.MonkeyPatch, reclaimer: str
) -> None:
    """Deletion/recovery waits for a pending upload's catalog-row transaction."""
    async with postgres_http_harness(monkeypatch) as harness:
        settings = DocumentConfig(
            ingestion_timeout=10,
            cleanup_timeout=0.05,
            deletion_timeout=10,
            recovery_stale_after_seconds=0.01,
        )
        monkeypatch.setattr(
            document_service,
            "get_settings",
            lambda: SimpleNamespace(
                documents=settings,
                guardrails={"sensitive_content": SensitiveContentGuardrailConfig()},
            ),
        )

        write_started = anyio.Event()
        allow_write = anyio.Event()
        original_abatch = virtual_file_system_helper.AsyncPostgresStore.abatch

        async def paused_abatch(store, ops):
            operations = list(ops)
            if any(isinstance(operation, PutOp) for operation in operations):
                write_started.set()
                await allow_write.wait()
            return await original_abatch(store, operations)

        monkeypatch.setattr(
            virtual_file_system_helper.AsyncPostgresStore, "abatch", paused_abatch
        )
        upload = UploadFile(
            io.BytesIO(b"source"),
            filename="late-write.txt",
            headers=Headers({"content-type": "text/plain"}),
        )
        ingestion = document_service.DocumentIngestionService(settings=settings)

        ingestion_task = asyncio.create_task(
            ingestion.ingest_document(harness.owner, upload)
        )
        reclamation_task: asyncio.Task | None = None
        cleanup_tasks: list[asyncio.Task] = []
        try:
            with anyio.fail_after(2):
                await write_started.wait()
            ingestion_task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await ingestion_task
            cleanup_tasks = [
                task
                for task in document_service._background_tasks
                if task.get_name().startswith("document-late-write-cleanup")
            ]
            assert len(cleanup_tasks) == 1
            cleanup_tasks[0].cancel()
            await asyncio.gather(cleanup_tasks[0], return_exceptions=True)

            async with DocumentCatalogManager.get_session_factory()() as session:
                rows = await DocumentRepository(session).list_documents(
                    harness.owner.user_id
                )
            assert len(rows) == 1
            document_id = rows[0].id
            assert rows[0].status == "processing"
            assert not await _body_exists(harness.owner.user_id, document_id)

            _expire_upload_deadlines(monkeypatch)
            if reclaimer == "deletion":
                reclamation_task = asyncio.create_task(
                    document_service.DocumentLibraryService().delete_document(
                        harness.owner, document_id
                    )
                )
            else:
                # An advanced clock nominates the row despite the pending write.
                recovery = DocumentRecoveryService(
                    DocumentCatalogManager.get_session_factory(), settings
                )
                reclamation_task = asyncio.create_task(
                    recovery.reconcile_once(now=datetime.now(UTC) + timedelta(days=1))
                )
            # Prove the reclaimer reached the catalog row before releasing the
            # writer; a fixed sleep could pass without overlap.
            await _wait_for_blocked_lifecycle_update()
            assert not reclamation_task.done()
            row = await _catalog_document(harness.owner.user_id, document_id)
            assert row is not None and row.status == "processing"

            allow_write.set()
            result = await asyncio.wait_for(reclamation_task, timeout=5)
            if reclaimer == "recovery":
                assert result.recovered == 1
            assert await _catalog_document(harness.owner.user_id, document_id) is None
            assert not await _body_exists(harness.owner.user_id, document_id)
        finally:
            allow_write.set()
            if not ingestion_task.done():
                ingestion_task.cancel()
                await asyncio.gather(ingestion_task, return_exceptions=True)
            for cleanup_task in cleanup_tasks:
                if not cleanup_task.done():
                    cleanup_task.cancel()
            if cleanup_tasks:
                await asyncio.gather(*cleanup_tasks, return_exceptions=True)
            if reclamation_task is not None and not reclamation_task.done():
                try:
                    await asyncio.wait_for(asyncio.shield(reclamation_task), timeout=5)
                except TimeoutError:
                    reclamation_task.cancel()
                    await asyncio.gather(reclamation_task, return_exceptions=True)


@pytest.mark.asyncio
async def test_timed_out_publication_cannot_overwrite_the_redacted_release(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A stalled first release must not restore text the owner redacted since."""
    async with postgres_http_harness(monkeypatch) as harness:
        address = "first@example.org"
        harness.parser.text = f"Contact: {address}"
        uploaded = await harness.upload_document("contact.txt", b"source")
        document_id = uploaded.json()["id"]
        publish_key = get_document_storage_key(document_id)

        write_started = anyio.Event()
        allow_write = anyio.Event()
        write_ended = anyio.Event()
        original_abatch = virtual_file_system_helper.AsyncPostgresStore.abatch

        async def pause_first_publication(store, ops):
            operations = list(ops)
            if not any(
                isinstance(operation, PutOp)
                and operation.key == publish_key
                and operation.value is not None
                and address in operation.value["content"]
                for operation in operations
            ):
                return await original_abatch(store, operations)
            write_started.set()
            try:
                await allow_write.wait()
                return await original_abatch(store, operations)
            finally:
                write_ended.set()

        monkeypatch.setattr(
            virtual_file_system_helper.AsyncPostgresStore,
            "abatch",
            pause_first_publication,
        )
        limited = document_service.DocumentReviewService(
            settings=DocumentConfig(review_timeout=2)
        )
        review = document_service.DocumentReviewService()
        revision = (await review.get_review(harness.owner, document_id)).revision
        try:
            await review.submit_decisions(
                harness.owner,
                document_id,
                revision,
                [{"occurrence_index": 0, "decision": "accept"}],
            )
            with pytest.raises(document_service.DocumentOperationTimeoutError):
                await limited.confirm(harness.owner, document_id, revision)
            assert write_started.is_set()

            # Each replica has its own store, so the retry is not queued behind
            # the write that stalled on the first one.
            monkeypatch.setattr(
                FileStoreManager,
                "_file_store",
                virtual_file_system_helper.AsyncPostgresStore(
                    conn=cast("Any", FileStoreManager.get_pool())
                ),
            )
            redacted = await review.submit_decisions(
                harness.owner,
                document_id,
                revision,
                [{"occurrence_index": 0, "decision": "redact"}],
            )
            await review.confirm(harness.owner, document_id, redacted.revision)

            allow_write.set()
            with anyio.fail_after(5):
                await write_ended.wait()
            released = await virtual_file_system_helper.read_document_storage_text(
                harness.owner.user_id, publish_key
            )
            assert address not in released
            assert released == redacted.text
        finally:
            allow_write.set()


@pytest.mark.asyncio
async def test_late_review_write_is_rejected_after_the_review_moved_on(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with postgres_http_harness(monkeypatch) as harness:
        uploaded = await harness.upload_document("notes.txt", b"source")
        document_id = uploaded.json()["id"]
        review = document_service.DocumentReviewService()
        before = (await review.get_review(harness.owner, document_id)).revision
        late_key = virtual_file_system_helper.get_document_review_storage_key(
            document_id
        )

        async def late_write(status, revision):
            await virtual_file_system_helper.document_store_write(
                harness.owner.user_id,
                document_id,
                late_key,
                "late text",
                status=status,
                revision=revision,
            )

        async def set_review_state(**changes) -> None:
            row = await _catalog_document(harness.owner.user_id, document_id)
            assert row is not None and row.review_state is not None
            async with DocumentCatalogManager.get_session_factory().begin() as session:
                await DocumentRepository(session).update_review_state(
                    harness.owner.user_id, document_id, {**row.review_state, **changes}
                )

        fenced = virtual_file_system_helper.DocumentStoreWriteFencedError
        with pytest.raises(fenced):
            await late_write("pending_review", before)

        await set_review_state(draft_cleanup_keys=[late_key])
        await late_write("pending_review", before)
        assert (
            await virtual_file_system_helper.read_document_storage_text(
                harness.owner.user_id, late_key
            )
            == "late text"
        )

        saved = await review.save_text(
            harness.owner, document_id, before, "Corrected text"
        )
        await set_review_state(draft_cleanup_keys=[late_key])
        with pytest.raises(fenced):
            await late_write("pending_review", before)

        await review.confirm(harness.owner, document_id, saved.revision)
        for status in ("pending_review", "ready"):
            with pytest.raises(fenced):
                await late_write(status, saved.revision)
        with pytest.raises(ValueError):
            await virtual_file_system_helper.read_document_storage_text(
                harness.owner.user_id, late_key
            )


@pytest.mark.asyncio
async def test_stalled_fenced_write_ends_itself_at_its_deadline(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A writer paused between statements cancels itself and releases the row lock."""
    async with postgres_http_harness(monkeypatch) as harness:
        document_id = str(UUID(int=2))
        storage_key = get_document_storage_key(document_id)
        async with DocumentCatalogManager.get_session_factory().begin() as session:
            await DocumentRepository(session).reserve_document(
                harness.owner.user_id,
                filename="stalled.txt",
                mime_type="text/plain",
                original_size=1,
                document_id=document_id,
            )

        write_started = anyio.Event()
        allow_write = anyio.Event()
        original_abatch = virtual_file_system_helper.AsyncPostgresStore.abatch

        async def paused_abatch(store, ops):
            operations = list(ops)
            if any(isinstance(operation, PutOp) for operation in operations):
                write_started.set()
                await allow_write.wait()
            return await original_abatch(store, operations)

        monkeypatch.setattr(
            virtual_file_system_helper.AsyncPostgresStore, "abatch", paused_abatch
        )
        started = monotonic()
        writer = asyncio.create_task(
            virtual_file_system_helper.document_store_write(
                harness.owner.user_id,
                document_id,
                storage_key,
                "stalled body",
                deadline=started + 1.0,
            )
        )
        try:
            with anyio.fail_after(5):
                await write_started.wait()

            # The task runs outside any caller scope, so only its own budget can
            # end a stall between statements. Assert elapsed time, not just that
            # it eventually finished: a one-second deadline with a little
            # scheduling slack, not an effectively unbounded wait.
            done, _ = await asyncio.wait({writer}, timeout=4)
            assert done, "the writer outlived its own deadline"
            assert monotonic() - started < 3.0
            with pytest.raises(TimeoutError):
                writer.result()

            # The cancelled transaction released the row lock: another session
            # can lock the row immediately, and the row and body are unchanged.
            async with DocumentCatalogManager.get_session_factory().begin() as session:
                status = await session.scalar(
                    text(
                        "SELECT status FROM documents WHERE id = :id FOR UPDATE NOWAIT"
                    ),
                    {"id": document_id},
                )
            assert status == "processing"
            assert not await _body_exists(harness.owner.user_id, document_id)
        finally:
            allow_write.set()
            if not writer.done():
                writer.cancel()
            await asyncio.gather(writer, return_exceptions=True)


@pytest.mark.asyncio
async def test_fenced_checkout_health_check_deadline_recovers_pool(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Repeated stalled checks return or replace the pool's only connection."""
    async with postgres_http_harness(monkeypatch) as harness:
        document_id = str(UUID(int=10))
        storage_key = get_document_storage_key(document_id)
        async with DocumentCatalogManager.get_session_factory().begin() as session:
            await DocumentRepository(session).reserve_document(
                harness.owner.user_id,
                filename="checkout.txt",
                mime_type="text/plain",
                original_size=1,
                document_id=document_id,
            )

        original_execute = psycopg.AsyncConnection.execute

        async def stalled_check(connection, query, *args, **kwargs):
            if query == "":
                # Stall inside psycopg's real query path, not in a mock await.
                return await original_execute(connection, "SELECT pg_sleep(30)")
            return await original_execute(connection, query, *args, **kwargs)

        async with AsyncConnectionPool(
            conninfo="",
            min_size=1,
            max_size=1,
            timeout=5,
            open=False,
            check=virtual_file_system_helper._check_document_store_connection,
            kwargs=virtual_file_system_helper._create_connection_args(
                harness.database.settings, "mucgpt-document-store-check-test"
            ),
        ) as pool:
            with monkeypatch.context() as pool_patch:
                pool_patch.setattr(FileStoreManager, "_pool", pool)
                for attempt in range(3):
                    with monkeypatch.context() as check_patch:
                        check_patch.setattr(
                            psycopg.AsyncConnection, "execute", stalled_check
                        )
                        writer = asyncio.create_task(
                            virtual_file_system_helper.document_store_write(
                                harness.owner.user_id,
                                document_id,
                                storage_key,
                                f"body {attempt}",
                                deadline=monotonic() + 2,
                            )
                        )
                        try:
                            # Confirm PostgreSQL is executing the check before
                            # its deadline, rather than timing out in checkout.
                            with anyio.fail_after(5):
                                while True:
                                    async with (
                                        DocumentCatalogManager.get_session_factory()()
                                    ) as session:
                                        running = await session.scalar(
                                            text(
                                                "SELECT count(*) FROM pg_stat_activity "
                                                "WHERE datname = current_database() "
                                                "AND query = 'SELECT pg_sleep(30)' "
                                                "AND state = 'active'"
                                            )
                                        )
                                    if running:
                                        break
                                    await anyio.sleep(0.01)
                                with pytest.raises((TimeoutError, PoolTimeout)):
                                    await writer
                        finally:
                            if not writer.done():
                                writer.cancel()
                            await asyncio.gather(writer, return_exceptions=True)

                    row = await _catalog_document(harness.owner.user_id, document_id)
                    assert row is not None and row.status == "processing"
                    if attempt == 0:
                        assert not await _body_exists(
                            harness.owner.user_id, document_id
                        )
                    # With max_size=1, this write cannot succeed if the timed-out
                    # checkout leaked the connection or failed to replace it.
                    with anyio.fail_after(5):
                        result = await virtual_file_system_helper.document_store_write(
                            harness.owner.user_id,
                            document_id,
                            storage_key,
                            f"body {attempt}",
                            deadline=monotonic() + 5,
                        )
                    assert not result.error
                    assert pool.get_stats()["pool_available"] == 1

        assert await _body_exists(harness.owner.user_id, document_id)


@pytest.mark.asyncio
async def test_stalled_catalog_commit_compensates_and_releases_the_work_lock(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A COMMIT the server finishes after the deadline still leaves no row behind."""
    async with postgres_http_harness(monkeypatch) as harness:
        settings = DocumentConfig(
            ingestion_timeout=30, cleanup_timeout=5, deletion_timeout=5
        )
        monkeypatch.setattr(
            document_service,
            "get_settings",
            lambda: SimpleNamespace(
                documents=settings,
                guardrails={"sensitive_content": SensitiveContentGuardrailConfig()},
            ),
        )
        document_id = str(UUID(int=7))
        monkeypatch.setattr(document_service, "uuid4", lambda: UUID(document_id))
        service = document_service.DocumentIngestionService(settings=settings)
        upload = UploadFile(
            io.BytesIO(b"source"),
            filename="commit-stall.txt",
            headers=Headers({"content-type": "text/plain"}),
        )

        operation_scopes: list[anyio.CancelScope] = []
        shield_scopes: list[anyio.CancelScope] = []
        real_cancel_scope = document_service.CancelScope

        @contextmanager
        def capture_deadline(timeout):
            with anyio.fail_after(timeout) as scope:
                if timeout == settings.ingestion_timeout:
                    operation_scopes.append(scope)
                yield scope

        def capture_shield(*args, **kwargs):
            scope = real_cancel_scope(*args, **kwargs)
            if kwargs.get("shield") and "deadline" in kwargs:
                shield_scopes.append(scope)
            return scope

        with monkeypatch.context() as patch:
            patch.setattr(document_service, "fail_after", capture_deadline)
            patch.setattr(document_service, "CancelScope", capture_shield)
            async with _gate_commits(harness, "documents", audit=True) as release:
                task = asyncio.create_task(
                    service.ingest_document(harness.owner, upload)
                )
                released = False
                try:
                    await _wait_for_commit()
                    assert len(operation_scopes) == len(shield_scopes) == 1
                    await _expire_scopes(operation_scopes[0], shield_scopes[0])
                    await release()
                    released = True
                    with anyio.fail_after(10):
                        with pytest.raises(
                            document_service.DocumentOperationTimeoutError,
                            match="ingestion",
                        ):
                            await task
                finally:
                    if not released:
                        await release()
                    if not task.done():
                        task.cancel()
                    await asyncio.gather(task, return_exceptions=True)

        # The audit is written at commit time, so it proves the reservation
        # COMMIT was reached and that compensation then saw the committed
        # processing row instead of timing out before it was published.
        async with DocumentCatalogManager.get_session_factory()() as session:
            audit = [
                tuple(row)
                for row in (
                    await session.execute(
                        text(
                            "SELECT op, old_status, new_status "
                            "FROM document_commit_audit ORDER BY id"
                        )
                    )
                ).all()
            ]
            assert (
                await DocumentRepository(session).list_documents(harness.owner.user_id)
                == []
            )
        assert ("INSERT", None, "processing") in audit
        assert ("UPDATE", "processing", "deleting") in audit
        assert ("DELETE", "deleting", None) in audit

        # The row, its stored body, the work lock and the slot are all clear.
        assert await _catalog_document(harness.owner.user_id, document_id) is None
        assert not await _body_exists(harness.owner.user_id, document_id)
        await _assert_lock_released(document_id)


@pytest.mark.asyncio
@pytest.mark.parametrize("stop", ["cancel", "deadline"])
async def test_writer_commit_stop_keeps_the_slot_and_recovers_the_pool(
    monkeypatch: pytest.MonkeyPatch, stop: str
) -> None:
    """Ending the fenced writer inside COMMIT leaves a consistent row and pool."""
    async with postgres_http_harness(monkeypatch) as harness:
        document_id = str(UUID(int=8))
        storage_key = get_document_storage_key(document_id)
        async with DocumentCatalogManager.get_session_factory().begin() as session:
            await DocumentRepository(session).reserve_document(
                harness.owner.user_id,
                filename="cancelled-commit.txt",
                mime_type="text/plain",
                original_size=1,
                document_id=document_id,
            )

        pid: int | None = None
        writer_scopes: list[anyio.CancelScope] = []

        @contextmanager
        def capture_writer_deadline(timeout):
            with anyio.fail_after(timeout) as scope:
                writer_scopes.append(scope)
                yield scope

        with monkeypatch.context() as patch:
            patch.setattr(
                virtual_file_system_helper, "fail_after", capture_writer_deadline
            )
            async with _gate_commits(harness, "store") as release:
                deadline = monotonic() + 30 if stop == "deadline" else None
                writer = asyncio.create_task(
                    virtual_file_system_helper.document_store_write(
                        harness.owner.user_id,
                        document_id,
                        storage_key,
                        "cancelled body",
                        deadline=deadline,
                    )
                )
                released = False
                try:
                    pid = await _wait_for_commit()
                    assert writer_scopes
                    if stop == "cancel":
                        writer.cancel()
                    else:
                        await _expire_scopes(writer_scopes[-1])
                    await release()
                    released = True
                    with anyio.fail_after(10):
                        with pytest.raises(
                            asyncio.CancelledError if stop == "cancel" else TimeoutError
                        ):
                            await writer
                finally:
                    if not released:
                        await release()
                    if not writer.done():
                        writer.cancel()
                    await asyncio.gather(writer, return_exceptions=True)

        # The cancelled connection must be discarded (session gone) or recovered
        # (idle, not left inside a transaction) before the pools close. Each poll
        # uses a fresh session so the statistics snapshot cannot go stale.
        with anyio.fail_after(5):
            while True:
                async with DocumentCatalogManager.get_session_factory()() as session:
                    state = await session.scalar(
                        text("SELECT state FROM pg_stat_activity WHERE pid = :pid"),
                        {"pid": pid},
                    )
                assert state not in (
                    "idle in transaction",
                    "idle in transaction (aborted)",
                ), state
                if state is None or state == "idle":
                    break
                await anyio.sleep(0.02)

        # The catalogue row still holds its slot: whether the delayed COMMIT
        # landed or rolled back, the fence never published the document, and the
        # row lock is gone with the cancelled transaction.
        row = await _catalog_document(harness.owner.user_id, document_id)
        assert row is not None and row.status == "processing"
        async with DocumentCatalogManager.get_session_factory().begin() as session:
            assert (
                await session.scalar(
                    text(
                        "SELECT status FROM documents WHERE id = :id FOR UPDATE NOWAIT"
                    ),
                    {"id": document_id},
                )
                == "processing"
            )

        # The pool either recovered that connection or discarded it: a second
        # fenced write must still work.
        other_id = str(UUID(int=9))
        async with DocumentCatalogManager.get_session_factory().begin() as session:
            await DocumentRepository(session).reserve_document(
                harness.owner.user_id,
                filename="after-cancel.txt",
                mime_type="text/plain",
                original_size=1,
                document_id=other_id,
            )
        result = await virtual_file_system_helper.document_store_write(
            harness.owner.user_id,
            other_id,
            get_document_storage_key(other_id),
            "recovered body",
        )
        assert not result.error

        # Deleting the stalled document removes any body the cancelled commit
        # left behind and frees its slot, which is the order callers rely on.
        _expire_upload_deadlines(monkeypatch)
        await document_service.DocumentLibraryService().delete_document(
            harness.owner, document_id
        )
        assert await _catalog_document(harness.owner.user_id, document_id) is None
        assert not await _body_exists(harness.owner.user_id, document_id)


@pytest.mark.asyncio
async def test_fenced_store_write_rejects_a_row_already_marked_deleting(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A writer arriving after deletion starts cannot recreate the document body."""
    async with postgres_http_harness(monkeypatch) as harness:
        document_id = str(UUID(int=1))
        storage_key = get_document_storage_key(document_id)
        async with DocumentCatalogManager.get_session_factory().begin() as session:
            repository = DocumentRepository(session)
            await repository.reserve_document(
                harness.owner.user_id,
                filename="deleted.txt",
                mime_type="text/plain",
                original_size=1,
                document_id=document_id,
            )
            assert await repository.mark_deleting(harness.owner.user_id, document_id)

        with pytest.raises(virtual_file_system_helper.DocumentStoreWriteFencedError):
            await virtual_file_system_helper.document_store_write(
                harness.owner.user_id, document_id, storage_key, "late body"
            )

        assert not await _body_exists(harness.owner.user_id, document_id)
