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
    created_at: datetime | None = None,
    retired: tuple[str, ...] = (),
    review_state: dict | None = None,
    slot: int = 0,
) -> str:
    document_id = str(uuid4())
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
    original_key = get_document_review_storage_key(document_id)
    with Session(engine) as session:
        row = session.get(Document, document_id)
        assert row is not None
        row.retired_storage_keys = [retired_key]
        row.review_state = {
            "draft_storage_key": draft_key,
            "original_storage_key": original_key,
            "draft_cleanup_keys": [],
        }
        session.commit()
    write_body(store, canonical)
    write_body(store, retired_key)
    write_body(store, draft_key, "draft")
    write_body(store, original_key, "original upload")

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
async def test_non_string_storage_keys_are_counted_and_do_not_block_recovery(
    recovery, monkeypatch
):
    """A JSON object or array in a key list is unusable, not an exception."""
    service, sessions, store, engine = recovery
    old = datetime.now(UTC) - timedelta(hours=1)
    document_id = add_row(engine, status="deleting", created_at=old)
    own_key = get_document_storage_key(document_id)
    with Session(engine) as session:
        row = session.get(Document, document_id)
        assert row is not None
        row.retired_storage_keys = cast(
            "list[str]", [own_key, {"nested": "key"}, [own_key], own_key]
        )
        session.commit()
    write_body(store, own_key, "own body")
    warning = MagicMock()
    monkeypatch.setattr(recovery_module.logger, "warning", warning)

    report = await service.reconcile_once()

    assert report.recovered == 1
    assert sessions.rows() == []
    assert body(store, own_key) is None
    # The object and the array count individually; the duplicated own key is
    # deduplicated and valid.
    warnings = session_warnings(warning)
    assert len(warnings) == 1
    assert warnings[0].args[2] == 2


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
async def test_runner_respects_the_feature_flag_and_stops_cleanly(monkeypatch):
    from types import SimpleNamespace

    from config.settings import Settings
    from core.document_recovery import DocumentRecoveryRunner

    swept = anyio.Event()

    async def reconcile(_self):
        swept.set()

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
    try:
        assert DocumentRecoveryRunner._task is not None
        with anyio.fail_after(2):
            await swept.wait()
    finally:
        await DocumentRecoveryRunner.stop()
    assert DocumentRecoveryRunner._task is None


@pytest.mark.asyncio
async def test_row_published_between_selection_and_lock_keeps_its_body(
    recovery, monkeypatch
):
    """A row that became ready must not lose the body it just published."""
    service, sessions, store, engine = recovery
    old = datetime.now(UTC) - timedelta(hours=1)
    document_id = add_row(engine, status="processing", created_at=old)
    with Session(engine) as session:
        row = session.get(Document, document_id)
        assert row is not None
        row.status = "ready"
        row.text_length = 12
        row.preview = "published"
        row.preview_kind = "initial_excerpt"
        session.commit()
    write_body(store, get_document_storage_key(document_id), "published")
    monkeypatch.setattr(
        recovery_module.DocumentRepository,
        "list_stale_lifecycle_rows",
        AsyncMock(return_value=[(document_id, OWNER, old)]),
    )

    report = await service.reconcile_once()

    assert (report.recovered, report.busy) == (0, 1)
    assert [row.status for row in sessions.rows()] == ["ready"]
    assert body(store, get_document_storage_key(document_id))


@pytest.mark.asyncio
async def test_normal_processing_row_reports_no_unusable_keys(recovery, monkeypatch):
    """Only explicitly recorded malformed or foreign keys are counted."""
    service, sessions, store, engine = recovery
    old = datetime.now(UTC) - timedelta(hours=1)
    add_row(engine, status="processing", created_at=old)
    warning = MagicMock()
    monkeypatch.setattr(recovery_module.logger, "warning", warning)

    report = await service.reconcile_once()

    assert report.recovered == 1
    assert not session_warnings(warning)


def session_warnings(warning: MagicMock) -> list:
    return [
        call
        for call in warning.call_args_list
        if "unusable storage keys" in str(call.args[0])
    ]


@pytest.mark.asyncio
async def test_a_stalled_cleanup_releases_the_lock_and_the_sweep_continues(
    recovery, monkeypatch
):
    """One stalled delete must not hold its document lock for the whole sweep."""
    service, sessions, store, engine = recovery
    service.settings = DocumentConfig(deletion_timeout=0.05)
    old = datetime.now(UTC) - timedelta(hours=1)
    stalled_id = add_row(engine, status="deleting", created_at=old)
    add_row(engine, status="deleting", created_at=old + timedelta(seconds=1), slot=1)
    real_delete = recovery_module.delete_document_key

    async def stall_for_one(user_id, document_id, storage_key):
        if document_id == stalled_id:
            await anyio.sleep_forever()
        await real_delete(user_id, document_id, storage_key)

    monkeypatch.setattr(recovery_module, "delete_document_key", stall_for_one)

    report = await service.reconcile_once()

    assert (report.scanned, report.failed, report.recovered) == (2, 1, 1)
    assert [row.id for row in sessions.rows()] == [stalled_id]
    assert sessions.locked_ids == set()


@pytest.mark.asyncio
async def test_a_failing_row_does_not_starve_newer_stale_rows(recovery, monkeypatch):
    """The bounded batch rotates so a poison row cannot block later rows."""
    service, sessions, store, engine = recovery
    service.settings = DocumentConfig(recovery_batch_size=1)
    old = datetime.now(UTC) - timedelta(hours=1)
    poison_id = add_row(engine, status="deleting", created_at=old)
    add_row(engine, status="deleting", created_at=old + timedelta(seconds=1), slot=1)
    real_delete = recovery_module.delete_document_key

    async def fail_for_poison(user_id, document_id, storage_key):
        if document_id == poison_id:
            raise RuntimeError("store rejected the key")
        await real_delete(user_id, document_id, storage_key)

    monkeypatch.setattr(recovery_module, "delete_document_key", fail_for_poison)

    first = await service.reconcile_once()
    second = await service.reconcile_once()

    assert (first.scanned, first.failed) == (1, 1)
    assert [row.id for row in sessions.rows()] == [poison_id]
    # The window rotated onto the newer row instead of retrying the poison row.
    assert (second.scanned, second.recovered) == (1, 1)
    assert [row.id for row in sessions.rows()] == [poison_id]

    # An exhausted window restarts, so the poison row stays eligible.
    assert (await service.reconcile_once()).scanned == 0
    assert service._cursor is None
    retried = await service.reconcile_once()
    assert (retried.scanned, retried.failed) == (1, 1)


@pytest.mark.asyncio
async def test_successful_recoveries_do_not_skip_the_next_batch(recovery):
    service, sessions, _store, engine = recovery
    service.settings = DocumentConfig(recovery_batch_size=2)
    old = datetime.now(UTC) - timedelta(hours=1)
    ids = [
        add_row(
            engine,
            status="deleting",
            created_at=old + timedelta(seconds=i),
            slot=i,
        )
        for i in range(5)
    ]

    first = await service.reconcile_once()
    assert (first.scanned, first.recovered) == (2, 2)
    assert {row.id for row in sessions.rows()} == set(ids[2:])

    second = await service.reconcile_once()
    assert (second.scanned, second.recovered) == (2, 2)
    assert {row.id for row in sessions.rows()} == {ids[4]}

    third = await service.reconcile_once()
    assert (third.scanned, third.recovered) == (1, 1)
    assert sessions.rows() == []
    assert service._cursor is None


@pytest.mark.asyncio
async def test_cursor_uses_document_id_to_break_timestamp_ties(recovery, monkeypatch):
    service, sessions, _store, engine = recovery
    service.settings = DocumentConfig(recovery_batch_size=1)
    old = datetime.now(UTC) - timedelta(hours=1)
    ids = [add_row(engine, status="deleting", created_at=old, slot=i) for i in range(3)]
    recovered_ids = []
    real_delete = recovery_module.delete_document_key

    async def record_delete(user_id, document_id, storage_key):
        recovered_ids.append(document_id)
        await real_delete(user_id, document_id, storage_key)

    monkeypatch.setattr(recovery_module, "delete_document_key", record_delete)

    for _ in ids:
        report = await service.reconcile_once()
        assert (report.scanned, report.recovered) == (1, 1)

    assert recovered_ids == sorted(ids)
    assert sessions.rows() == []


@pytest.mark.asyncio
async def test_busy_and_earlier_rows_are_revisited_after_wraparound(recovery):
    service, sessions, _store, engine = recovery
    service.settings = DocumentConfig(recovery_batch_size=1)
    old = datetime.now(UTC) - timedelta(hours=1)
    busy_id = add_row(engine, status="deleting", created_at=old)
    later_id = add_row(
        engine, status="deleting", created_at=old + timedelta(seconds=1), slot=1
    )
    sessions.locked_ids.add(busy_id)

    first = await service.reconcile_once()
    assert (first.scanned, first.busy) == (1, 1)

    # A row can become eligible or be inserted behind the cursor between sweeps.
    earlier_id = add_row(
        engine, status="deleting", created_at=old - timedelta(seconds=1), slot=2
    )
    second = await service.reconcile_once()
    assert (second.scanned, second.recovered) == (1, 1)
    assert {row.id for row in sessions.rows()} == {busy_id, earlier_id}
    assert later_id not in {row.id for row in sessions.rows()}

    assert (await service.reconcile_once()).scanned == 0
    assert service._cursor is None
    sessions.locked_ids.remove(busy_id)
    assert (await service.reconcile_once()).recovered == 1
    assert {row.id for row in sessions.rows()} == {busy_id}
    assert (await service.reconcile_once()).recovered == 1
    assert sessions.rows() == []


@pytest.mark.asyncio
async def test_continuously_eligible_rows_do_not_prevent_a_pass_from_wrapping(recovery):
    service, sessions, _store, engine = recovery
    service.settings = DocumentConfig(recovery_batch_size=1)
    now = datetime.now(UTC)
    cutoff = now - timedelta(seconds=service.settings.recovery_stale_after_seconds)
    busy_id = add_row(
        engine, status="deleting", created_at=cutoff - timedelta(seconds=3)
    )
    later_id = add_row(
        engine, status="deleting", created_at=cutoff - timedelta(seconds=2), slot=1
    )
    sessions.locked_ids.add(busy_id)

    assert (await service.reconcile_once(now=now)).busy == 1
    # These rows become eligible between sweeps. Without a fixed pass cutoff,
    # each would fill the next batch and the busy row would never be retried.
    first_new = add_row(
        engine, status="deleting", created_at=cutoff + timedelta(seconds=1), slot=2
    )
    assert (await service.reconcile_once(now=now + timedelta(seconds=2))).recovered == 1
    assert later_id not in {row.id for row in sessions.rows()}
    second_new = add_row(
        engine, status="deleting", created_at=cutoff + timedelta(seconds=3), slot=1
    )
    assert (await service.reconcile_once(now=now + timedelta(seconds=4))).scanned == 0
    sessions.locked_ids.remove(busy_id)
    assert (await service.reconcile_once(now=now + timedelta(seconds=4))).recovered == 1
    assert busy_id not in {row.id for row in sessions.rows()}
    assert (await service.reconcile_once(now=now + timedelta(seconds=4))).recovered == 1
    assert (await service.reconcile_once(now=now + timedelta(seconds=4))).recovered == 1
    assert first_new not in {row.id for row in sessions.rows()}
    assert second_new not in {row.id for row in sessions.rows()}


@pytest.mark.asyncio
async def test_recovery_leaves_a_parsing_upload_alone_until_its_deadline(recovery):
    service, sessions, _, engine = recovery
    service.settings = DocumentConfig(
        ingestion_timeout=600, recovery_stale_after_seconds=60
    )
    now = datetime.now(UTC)
    parsing = add_row(
        engine, status="processing", created_at=now - timedelta(seconds=300)
    )
    add_row(
        engine, status="processing", created_at=now - timedelta(seconds=900), slot=1
    )

    report = await service.reconcile_once()

    assert (report.recovered, report.busy) == (1, 1)
    assert [row.id for row in sessions.rows()] == [parsing]
