import asyncio
from time import monotonic
from typing import cast
from unittest.mock import AsyncMock, MagicMock
from uuid import UUID

import pytest

from config.settings import get_settings
from core import virtual_file_system_helper as vfs


@pytest.fixture
def store_resources(monkeypatch):
    monkeypatch.setattr(vfs.FileStoreManager, "_pool", None)
    monkeypatch.setattr(vfs.FileStoreManager, "_file_store", None)
    pool = MagicMock(open=AsyncMock(), close=AsyncMock())
    store = MagicMock()
    monkeypatch.setattr(vfs, "AsyncConnectionPool", MagicMock(return_value=pool))
    monkeypatch.setattr(vfs, "AsyncPostgresStore", MagicMock(return_value=store))
    return pool, store


@pytest.mark.asyncio
@pytest.mark.parametrize("error_type", [RuntimeError, asyncio.CancelledError])
async def test_failed_initialization_cleans_up_and_can_retry(
    store_resources, error_type
):
    pool, store = store_resources
    pool.open.side_effect = error_type("startup interrupted")

    with pytest.raises(error_type):
        await vfs.FileStoreManager.init(get_settings())

    pool.close.assert_awaited_once()
    with pytest.raises(RuntimeError, match="not initialized"):
        vfs.FileStoreManager.get_store()

    pool.open.side_effect = None
    await vfs.FileStoreManager.init(get_settings())
    assert vfs.FileStoreManager.get_store() is store
    settings = get_settings()
    cast("MagicMock", vfs.AsyncConnectionPool).assert_called_with(
        conninfo="",
        min_size=settings.db.pool_min_size,
        max_size=settings.db.pool_max_size,
        timeout=settings.db.pool_timeout,
        open=False,
        check=vfs._check_document_store_connection,
        kwargs=vfs._create_connection_args(settings, "mucgpt-document-store"),
    )
    # The monkeypatched constructors are MagicMocks at runtime; the module
    # attributes keep their real class types for the checker.
    cast("MagicMock", vfs.AsyncPostgresStore).assert_called_with(conn=pool)

    # Repeated startup must not replace an already published store/pool.
    calls = cast("MagicMock", vfs.AsyncConnectionPool).call_count
    await vfs.FileStoreManager.init(get_settings())
    assert cast("MagicMock", vfs.AsyncConnectionPool).call_count == calls

    await vfs.FileStoreManager.close()
    with pytest.raises(RuntimeError, match="not initialized"):
        vfs.FileStoreManager.get_store()
    await vfs.FileStoreManager.close()
    assert pool.close.await_count == 2


@pytest.mark.asyncio
async def test_fenced_write_rejects_an_expired_deadline_before_checkout(monkeypatch):
    pool = MagicMock(timeout=30.0)
    monkeypatch.setattr(vfs.FileStoreManager, "_pool", pool)
    document_id = str(UUID(int=1))
    with pytest.raises(TimeoutError, match="expired"):
        await vfs.document_store_write(
            "user",
            document_id,
            vfs.get_document_storage_key(document_id),
            "text",
            deadline=monotonic() - 1,
        )
    # An operation that is already out of time must not queue for a connection.
    pool.connection.assert_not_called()


@pytest.mark.asyncio
async def test_fenced_write_caps_pool_checkout_at_the_remaining_budget(monkeypatch):
    pool = MagicMock(timeout=30.0)
    pool.connection.side_effect = RuntimeError("checkout reached")
    monkeypatch.setattr(vfs.FileStoreManager, "_pool", pool)
    document_id = str(UUID(int=1))
    with pytest.raises(RuntimeError, match="checkout reached"):
        await vfs.document_store_write(
            "user",
            document_id,
            vfs.get_document_storage_key(document_id),
            "text",
            deadline=monotonic() + 5,
        )
    checkout_timeout = pool.connection.call_args.kwargs["timeout"]
    assert 0 < checkout_timeout <= 5


@pytest.mark.asyncio
async def test_fenced_checkout_bounds_health_check_and_resets_context(monkeypatch):
    from contextlib import asynccontextmanager

    started = asyncio.Event()

    async def stalled_check(_connection):
        started.set()
        await asyncio.Event().wait()

    monkeypatch.setattr(vfs.AsyncConnectionPool, "check_connection", stalled_check)

    @asynccontextmanager
    async def checkout(*, timeout):
        await vfs._check_document_store_connection(MagicMock())
        yield MagicMock()

    pool = MagicMock(timeout=30.0, connection=checkout)
    monkeypatch.setattr(vfs.FileStoreManager, "_pool", pool)
    document_id = str(UUID(int=1))
    with pytest.raises(TimeoutError):
        await vfs.document_store_write(
            "user",
            document_id,
            vfs.get_document_storage_key(document_id),
            "text",
            deadline=monotonic() + 0.05,
        )
    assert started.is_set()
    assert vfs._store_checkout_deadline.get() is None


@pytest.mark.asyncio
async def test_close_failure_clears_store_readiness(store_resources):
    pool, _ = store_resources
    await vfs.FileStoreManager.init(get_settings())
    pool.close.side_effect = RuntimeError("close failed")

    with pytest.raises(RuntimeError, match="close failed"):
        await vfs.FileStoreManager.close()

    with pytest.raises(RuntimeError, match="not initialized"):
        vfs.FileStoreManager.get_store()
    assert vfs.FileStoreManager._pool is None


@pytest.mark.asyncio
async def test_store_pool_timeout_logs_pool_counters(monkeypatch):
    from uuid import uuid4

    from psycopg_pool import PoolTimeout

    pool = MagicMock()
    pool.get_stats.return_value = {"pool_available": 0, "requests_waiting": 4}
    store = MagicMock(
        adelete=AsyncMock(
            side_effect=PoolTimeout("couldn't get a connection after 30.00 sec")
        ),
        aget=AsyncMock(side_effect=PoolTimeout("timeout")),
    )
    monkeypatch.setattr(vfs.FileStoreManager, "_pool", pool)
    monkeypatch.setattr(vfs.FileStoreManager, "_file_store", store)
    error = MagicMock()
    monkeypatch.setattr(vfs.logger, "error", error)

    with pytest.raises(PoolTimeout):
        await vfs.delete_document_body("owner", str(uuid4()))

    assert error.call_args.args[1] == "delete document body"
    assert error.call_args.args[2] == {"pool_available": 0, "requests_waiting": 4}
