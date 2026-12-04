"""Exercise recovery of stale document rows against real catalog SQL."""

from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import cast
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import anyio
import pytest
from deepagents.backends.utils import create_file_data
from langgraph.store.memory import InMemoryStore
from sqlalchemy import Table, create_engine, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import Session

from config.settings import DocumentConfig
from core import document_recovery as recovery_module
from core.document_recovery import DocumentRecoveryService
from core.virtual_file_system_helper import (
    FileStoreManager,
    get_document_namespace,
    get_document_review_storage_key,
    get_document_storage_key,
)
from database.database_models import Base, Document

OWNER = "recovery-user"


class CatalogSessions:
    """Adapt synchronous SQLite transactions to the async session contract."""

    def __init__(self, engine):
        self.engine = engine
        self.locked_ids: set[str] = set()

    @asynccontextmanager
    async def begin(self):
        with Session(self.engine) as session:
            try:
                yield MagicMock(execute=AsyncMock(side_effect=session.execute))
                session.commit()
            except BaseException:
                session.rollback()
                raise

    @asynccontextmanager
    async def __call__(self):
        with Session(self.engine) as session:
            yield MagicMock(execute=AsyncMock(side_effect=session.execute))

    def rows(self):
        with Session(self.engine) as session:
            return list(session.scalars(select(Document)).all())


def add_row(
    engine,
    *,
    status: str,
    document_id: str | None = None,
    slot: int = 0,
    created_at: datetime | None = None,
    retired: tuple[str, ...] = (),
    review_state: dict | None = None,
) -> str:
    document_id = document_id or str(uuid4())
    with Session(engine) as session:
        session.add(
            Document(
                id=document_id,
                user_id=OWNER,
                slot=slot,
                filename="document.txt",
                mime_type="text/plain",
                original_size=1,
                storage_key=get_document_storage_key(document_id),
                status=status,
                created_at=created_at or datetime.now(UTC),
                retired_storage_keys=list(retired) or None,
                review_state=review_state,
            )
        )
        session.commit()
    return document_id


def write_body(store: InMemoryStore, storage_key: str, text: str = "stored text"):
    store.put(get_document_namespace(OWNER), storage_key, create_file_data(text))


def body(store: InMemoryStore, storage_key: str):
    return store.get(get_document_namespace(OWNER), storage_key)


@pytest.fixture
def recovery(monkeypatch):
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine, tables=[cast("Table", Document.__table__)])
    sessions = CatalogSessions(engine)

    @asynccontextmanager
    async def work_lock(_factory, document_id):
        if document_id in sessions.locked_ids:
            yield False
            return
        sessions.locked_ids.add(document_id)
        try:
            yield True
        finally:
            sessions.locked_ids.remove(document_id)

    monkeypatch.setattr(recovery_module, "document_work_lock", work_lock)
    store = InMemoryStore()
    monkeypatch.setattr(FileStoreManager, "_file_store", store)
    service = recovery_module.DocumentRecoveryService(
        cast("async_sessionmaker[AsyncSession]", sessions), DocumentConfig()
    )
    yield service, sessions, store, engine
    engine.dispose()


@pytest.mark.asyncio
async def test_recovers_stale_processing_row_and_its_review_draft(recovery):
    service, sessions, store, engine = recovery
    old = datetime.now(UTC) - timedelta(hours=1)
    document_id = add_row(engine, status="processing", created_at=old)
    # A crash between the record and review publication leaves this shape behind.
    draft_key = get_document_review_storage_key(document_id)
    with Session(engine) as session:
        row = session.get(Document, document_id)
        assert row is not None
        row.retired_storage_keys = [draft_key]
        session.commit()
    write_body(store, draft_key, "sensitive draft")

    report = await service.reconcile_once()

    assert (report.scanned, report.recovered, report.failed) == (1, 1, 0)
    assert sessions.rows() == []
    assert store.search(get_document_namespace(OWNER)) == []


@pytest.mark.asyncio
async def test_recovers_stale_deleting_row_with_all_known_bodies(recovery):
    service, sessions, store, engine = recovery
    old = datetime.now(UTC) - timedelta(hours=1)
    document_id = add_row(engine, status="deleting", created_at=old)
    canonical = get_document_storage_key(document_id)
    retired_key = get_document_review_storage_key(document_id)
    draft_key = get_document_review_storage_key(document_id)
    with Session(engine) as session:
        row = session.get(Document, document_id)
        assert row is not None
        row.retired_storage_keys = [retired_key]
        row.review_state = {"draft_storage_key": draft_key, "draft_cleanup_keys": []}
        session.commit()
    write_body(store, canonical)
    write_body(store, retired_key)
    write_body(store, draft_key, "draft")

    report = await service.reconcile_once()

    assert (report.recovered, report.failed) == (1, 0)
    assert sessions.rows() == []
    assert store.search(get_document_namespace(OWNER)) == []


@pytest.mark.asyncio
async def test_skips_rows_younger_than_the_stale_threshold(recovery):
    service, sessions, store, engine = recovery
    document_id = add_row(engine, status="deleting")
    write_body(store, get_document_storage_key(document_id))

    report = await service.reconcile_once()

    assert report.scanned == 0
    assert [row.id for row in sessions.rows()] == [document_id]
    assert body(store, get_document_storage_key(document_id))


@pytest.mark.asyncio
async def test_skips_rows_owned_by_a_live_worker(recovery):
    service, sessions, store, engine = recovery
    old = datetime.now(UTC) - timedelta(hours=1)
    document_id = add_row(engine, status="processing", created_at=old)
    sessions.locked_ids.add(document_id)

    report = await service.reconcile_once()

    assert (report.scanned, report.busy, report.recovered) == (1, 1, 0)
    assert [row.status for row in sessions.rows()] == ["processing"]


@pytest.mark.asyncio
async def test_unusable_storage_keys_are_never_deleted(recovery):
    service, sessions, store, engine = recovery
    old = datetime.now(UTC) - timedelta(hours=1)
    document_id = add_row(engine, status="deleting", created_at=old)
    foreign_id = str(uuid4())
    foreign_key = get_document_storage_key(foreign_id)
    with Session(engine) as session:
        row = session.get(Document, document_id)
        assert row is not None
        row.retired_storage_keys = [foreign_key]
        session.commit()
    write_body(store, foreign_key, "another document")

    report = await service.reconcile_once()

    assert report.recovered == 1
    assert sessions.rows() == []
    assert body(store, foreign_key)


@pytest.mark.asyncio
async def test_failed_body_delete_keeps_the_row(recovery, monkeypatch):
    service, sessions, store, engine = recovery
    old = datetime.now(UTC) - timedelta(hours=1)
    add_row(engine, status="deleting", created_at=old)
    monkeypatch.setattr(
        recovery_module,
        "delete_document_key",
        AsyncMock(side_effect=RuntimeError("store unavailable")),
    )

    report = await service.reconcile_once()

    assert (report.scanned, report.failed, report.recovered) == (1, 1, 0)
    assert [row.status for row in sessions.rows()] == ["deleting"]


@pytest.mark.asyncio
async def test_failed_old_row_does_not_starve_later_rows_and_is_retried(
    recovery, monkeypatch
):
    service, sessions, _store, engine = recovery
    service.settings = service.settings.model_copy(update={"recovery_batch_size": 1})
    same_created_at = datetime.now(UTC) - timedelta(hours=1)
    failed_id = "00000000-0000-0000-0000-000000000001"
    later_id = "00000000-0000-0000-0000-000000000002"
    add_row(
        engine,
        status="deleting",
        document_id=failed_id,
        slot=0,
        created_at=same_created_at,
    )
    add_row(
        engine,
        status="deleting",
        document_id=later_id,
        slot=1,
        created_at=same_created_at,
    )
    attempts: dict[str, int] = {}

    async def delete_body(_user_id: str, document_id: str, _storage_key: str) -> None:
        attempts[document_id] = attempts.get(document_id, 0) + 1
        if document_id == failed_id and attempts[document_id] == 1:
            raise RuntimeError("temporary store outage")

    monkeypatch.setattr(recovery_module, "delete_document_key", delete_body)

    first = await service.reconcile_once()
    second = await service.reconcile_once()
    end_of_cycle = await service.reconcile_once()
    retry = await service.reconcile_once()

    assert (first.scanned, first.failed, first.recovered) == (1, 1, 0)
    assert (second.scanned, second.failed, second.recovered) == (1, 0, 1)
    assert end_of_cycle.scanned == 0
    assert (retry.scanned, retry.failed, retry.recovered) == (1, 0, 1)
    assert attempts == {failed_id: 2, later_id: 1}
    assert sessions.rows() == []


@pytest.mark.asyncio
async def test_busy_old_row_does_not_starve_later_rows(recovery):
    service, sessions, _store, engine = recovery
    service.settings = service.settings.model_copy(update={"recovery_batch_size": 1})
    same_created_at = datetime.now(UTC) - timedelta(hours=1)
    busy_id = "00000000-0000-0000-0000-000000000001"
    later_id = "00000000-0000-0000-0000-000000000002"
    add_row(
        engine,
        status="processing",
        document_id=busy_id,
        slot=0,
        created_at=same_created_at,
    )
    add_row(
        engine,
        status="deleting",
        document_id=later_id,
        slot=1,
        created_at=same_created_at,
    )
    sessions.locked_ids.add(busy_id)

    busy = await service.reconcile_once()
    later = await service.reconcile_once()

    assert (busy.scanned, busy.busy, busy.recovered) == (1, 1, 0)
    assert (later.scanned, later.busy, later.recovered) == (1, 0, 1)
    assert [row.id for row in sessions.rows()] == [busy_id]


@pytest.mark.asyncio
async def test_runner_respects_the_feature_flag_and_stops_cleanly(monkeypatch):
    from types import SimpleNamespace

    from config.settings import Settings
    from core.document_recovery import DocumentRecoveryRunner

    calls = 0

    async def reconcile(_self):
        nonlocal calls
        calls += 1

    monkeypatch.setattr(DocumentRecoveryService, "reconcile_once", reconcile)
    monkeypatch.setattr(
        recovery_module.DocumentCatalogManager,
        "get_session_factory",
        staticmethod(lambda: MagicMock()),
    )
    documents = DocumentConfig(recovery_enabled=False, recovery_interval_seconds=0.01)
    settings = cast("Settings", SimpleNamespace(documents=documents))

    DocumentRecoveryRunner.start(settings)
    assert DocumentRecoveryRunner._task is None

    documents.recovery_enabled = True
    DocumentRecoveryRunner.start(settings)
    assert DocumentRecoveryRunner._task is not None
    await anyio.sleep(0.05)
    await DocumentRecoveryRunner.stop()
    assert DocumentRecoveryRunner._task is None
    assert calls >= 1
