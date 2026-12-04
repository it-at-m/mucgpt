"""Real PostgreSQL HTTP coverage for durable document failure states."""

import asyncio
import io
import os
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import UUID

import anyio
import pytest
from fastapi import UploadFile
from langgraph.store.base import PutOp
from sqlalchemy import update
from starlette.datastructures import Headers
from tests.integration.postgres_http_harness import postgres_http_harness

import core.document_service as document_service
from config.settings import DocumentConfig
from core import virtual_file_system_helper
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
    return (
        await FileStoreManager.get_store().aget(
            get_document_namespace(user_id), get_document_storage_key(document_id)
        )
        is not None
    )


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
                DocumentRepository, "mark_ready", AsyncMock(return_value=False)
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
        original_mark_ready = DocumentRepository.mark_ready
        monkeypatch.setattr(
            DocumentRepository, "mark_ready", AsyncMock(return_value=False)
        )
        original_delete = virtual_file_system_helper.delete_document_body
        original_remove = DocumentRepository.remove_after_cleanup
        if cleanup_failure == "body":
            monkeypatch.setattr(
                virtual_file_system_helper,
                "delete_document_body",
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
            virtual_file_system_helper, "delete_document_body", original_delete
        )
        monkeypatch.setattr(DocumentRepository, "mark_ready", original_mark_ready)
        monkeypatch.setattr(DocumentRepository, "remove_after_cleanup", original_remove)

        # The retained deleting row is unavailable and still occupies its quota slot.
        for number in range(1, DOCUMENT_LIMIT):
            uploaded = await harness.upload_document(f"document-{number}.txt")
            assert uploaded.status_code == 201
        assert (await harness.upload_document("over-limit.txt")).status_code == 409

        retried = await harness.client.delete(f"/v1/documents/{document_id}")
        assert retried.status_code == 204
        assert await _catalog_document(harness.owner.user_id, document_id) is None
        assert not await _body_exists(harness.owner.user_id, document_id)
        assert (await harness.upload_document("replacement.txt")).status_code == 201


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
        assert (await harness.upload_document("replacement.txt")).status_code == 201


@pytest.mark.asyncio
async def test_corrupt_storage_key_never_deletes_an_unrelated_body(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A catalog corruption remains visible but cannot expand cleanup scope."""
    async with postgres_http_harness(monkeypatch) as harness:
        uploaded = await harness.upload_document()
        assert uploaded.status_code == 201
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
        uploaded = await harness.upload_document()
        assert uploaded.status_code == 201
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
            lambda: SimpleNamespace(documents=settings),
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
            await anyio.sleep(0.1)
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
