import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import anyio
import psycopg
import pytest
from psycopg.errors import QueryCanceled
from sqlalchemy import URL

from api.exception import is_database_busy
from database import document_lock
from database.document_lock import (
    LOCK_TIMEOUT_SECONDS,
    DocumentLockTimeoutError,
    document_work_lock,
)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "acquired, failure", [(True, False), (False, False), (True, True)]
)
async def test_lock_uses_unpooled_autocommit_session_and_closes_on_all_exits(
    monkeypatch, acquired, failure
):
    connection = MagicMock(
        execute=AsyncMock(
            return_value=MagicMock(fetchone=AsyncMock(return_value=(acquired,)))
        ),
        close=AsyncMock(),
    )
    connect = AsyncMock(return_value=connection)
    monkeypatch.setattr(
        "database.document_lock.psycopg.AsyncConnection.connect", connect
    )
    url = URL.create(
        "postgresql+asyncpg",
        username="user",
        password="secret",
        host="db",
        port=5432,
        database="catalog",
    )
    factory = MagicMock(kw={"bind": MagicMock(url=url)})
    document_id = str(uuid4())
    try:
        async with document_work_lock(factory, document_id.upper()) as result:
            assert result is acquired
            if failure:
                raise asyncio.CancelledError()
    except asyncio.CancelledError:
        assert failure
    connect.assert_awaited_once_with(
        host="db",
        port=5432,
        dbname="catalog",
        user="user",
        password="secret",
        autocommit=True,
        connect_timeout=10,
        options="-c application_name=mucgpt-document-lock -c statement_timeout=10000",
    )
    connection.execute.assert_awaited_once_with(
        "SELECT pg_try_advisory_lock(hashtextextended(%s, 0))",
        ("mucgpt-document:" + document_id,),
    )
    connection.close.assert_awaited_once()


@pytest.mark.asyncio
async def test_acquisition_error_closes_connection(monkeypatch):
    connection = MagicMock(
        execute=AsyncMock(side_effect=RuntimeError("database disconnected")),
        close=AsyncMock(),
    )
    monkeypatch.setattr(
        "database.document_lock.psycopg.AsyncConnection.connect",
        AsyncMock(return_value=connection),
    )
    factory = MagicMock(kw={"bind": MagicMock(url=URL.create("postgresql+asyncpg"))})
    with pytest.raises(RuntimeError, match="disconnected"):
        async with document_work_lock(factory, str(uuid4())):
            pytest.fail("An unsuccessful acquisition must not run document work")
    connection.close.assert_awaited_once()


@pytest.mark.asyncio
async def test_statement_timeout_becomes_a_timeout_and_closes_connection(monkeypatch):
    # Match by error class, not by the server's (locale-dependent) message text.
    connection = MagicMock(
        execute=AsyncMock(side_effect=QueryCanceled("Anweisung storniert")),
        close=AsyncMock(),
    )
    monkeypatch.setattr(
        "database.document_lock.psycopg.AsyncConnection.connect",
        AsyncMock(return_value=connection),
    )
    factory = MagicMock(kw={"bind": MagicMock(url=URL.create("postgresql+asyncpg"))})
    with pytest.raises(DocumentLockTimeoutError, match="work-lock query"):
        async with document_work_lock(factory, str(uuid4())):
            pytest.fail("A timed-out acquisition must not run document work")
    connection.close.assert_awaited_once()


@pytest.mark.asyncio
async def test_connect_timeout_includes_the_lock_phase_and_budget(monkeypatch):
    monkeypatch.setattr(
        "database.document_lock.psycopg.AsyncConnection.connect",
        AsyncMock(side_effect=TimeoutError()),
    )
    factory = MagicMock(kw={"bind": MagicMock(url=URL.create("postgresql+asyncpg"))})

    with pytest.raises(DocumentLockTimeoutError) as error:
        async with document_work_lock(factory, str(uuid4())):
            pytest.fail("Timed-out lock acquisition must not run document work")

    assert error.value.phase == "work-lock connection"
    assert error.value.timeout == LOCK_TIMEOUT_SECONDS


def lock_connection():
    return MagicMock(
        execute=AsyncMock(
            return_value=MagicMock(fetchone=AsyncMock(return_value=(True,)))
        ),
        close=AsyncMock(),
    )


@pytest.fixture
def lock_settings(monkeypatch):
    db = SimpleNamespace(document_lock_max_size=2, pool_timeout=5)
    monkeypatch.setattr(document_lock, "get_settings", lambda: SimpleNamespace(db=db))
    document_lock._lock_slots.cache_clear()
    yield db
    document_lock._lock_slots.cache_clear()


@pytest.mark.asyncio
async def test_parallel_operations_queue_for_a_bounded_number_of_sessions(
    monkeypatch, lock_settings
):
    open_sessions = peak = 0

    async def connect(**_):
        nonlocal open_sessions, peak
        open_sessions += 1
        peak = max(peak, open_sessions)
        connection = lock_connection()

        async def close():
            nonlocal open_sessions
            open_sessions -= 1

        connection.close = close
        return connection

    monkeypatch.setattr(document_lock.psycopg.AsyncConnection, "connect", connect)
    factory = MagicMock(kw={"bind": MagicMock(url=URL.create("postgresql+asyncpg"))})

    async def work():
        async with document_work_lock(factory, str(uuid4())) as acquired:
            await asyncio.sleep(0.01)
            return acquired

    assert all(await asyncio.gather(*(work() for _ in range(10))))
    assert (peak, open_sessions) == (2, 0)


@pytest.mark.asyncio
async def test_queue_timeout_opens_no_session_and_frees_its_place(
    monkeypatch, lock_settings
):
    lock_settings.pool_timeout = 0.02
    connect = AsyncMock(side_effect=lambda **_: lock_connection())
    monkeypatch.setattr(document_lock.psycopg.AsyncConnection, "connect", connect)
    factory = MagicMock(kw={"bind": MagicMock(url=URL.create("postgresql+asyncpg"))})

    async with (
        document_work_lock(factory, str(uuid4())),
        document_work_lock(factory, str(uuid4())),
    ):
        with pytest.raises(DocumentLockTimeoutError, match="work-lock queue") as error:
            async with document_work_lock(factory, str(uuid4())):
                pytest.fail("A full queue must not run document work")
        assert connect.await_count == 2
    assert is_database_busy(error.value)
    async with document_work_lock(factory, str(uuid4())) as acquired:
        assert acquired


@pytest.mark.asyncio
@pytest.mark.parametrize("recovers", [True, False])
async def test_rejected_connections_are_retried_within_the_budget(
    monkeypatch, lock_settings, recovers
):
    rejected = psycopg.OperationalError("remaining connection slots are reserved")
    connect = AsyncMock(
        side_effect=[rejected, rejected, lock_connection()] if recovers else rejected
    )
    monkeypatch.setattr(document_lock.psycopg.AsyncConnection, "connect", connect)
    monkeypatch.setattr(document_lock, "RETRY_SECONDS", 0.01)
    factory = MagicMock(kw={"bind": MagicMock(url=URL.create("postgresql+asyncpg"))})

    if recovers:
        async with document_work_lock(factory, str(uuid4())) as acquired:
            assert acquired
        assert connect.await_count == 3
        return
    with pytest.raises(DocumentLockTimeoutError, match="work-lock connection"):
        with anyio.move_on_after(0.1):
            async with document_work_lock(factory, str(uuid4())):
                pytest.fail("A rejected connection must not run document work")
    assert connect.await_count > 1


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "wait_timeout, acquired, attempts", [(None, False, 1), (5, True, 3)]
)
async def test_only_waiting_operations_retry_a_held_lock(
    monkeypatch, lock_settings, wait_timeout, acquired, attempts
):
    fetchone = AsyncMock(side_effect=[(False,), (False,), (True,)])
    connection = MagicMock(
        execute=AsyncMock(return_value=MagicMock(fetchone=fetchone)),
        close=AsyncMock(),
    )
    monkeypatch.setattr(
        document_lock.psycopg.AsyncConnection,
        "connect",
        AsyncMock(return_value=connection),
    )
    monkeypatch.setattr(document_lock, "RETRY_SECONDS", 0.01)
    factory = MagicMock(kw={"bind": MagicMock(url=URL.create("postgresql+asyncpg"))})

    async with document_work_lock(
        factory, str(uuid4()), wait_timeout=wait_timeout
    ) as result:
        assert result is acquired
    assert fetchone.await_count == attempts
    connection.close.assert_awaited_once()
