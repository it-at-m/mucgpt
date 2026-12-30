from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from functools import lru_cache
from math import ceil
from time import monotonic
from uuid import UUID

import psycopg
from anyio import (
    CancelScope,
    Semaphore,
    current_effective_deadline,
    fail_after,
    sleep,
)
from psycopg.errors import ConnectionTimeout, QueryCanceled
from sqlalchemy import URL
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from config.settings import get_settings
from core.logtools import getLogger

logger = getLogger()

# Bounds connecting and the non-blocking lock query of the dedicated lock session.
# keep it a constant to avoid overengineering;
# no other db connection timeout is configurable
LOCK_TIMEOUT_SECONDS = 10
RETRY_SECONDS = 0.5


class DocumentLockTimeoutError(TimeoutError):
    """Timeout carrying the lock operation and its budget."""

    def __init__(self, phase: str, timeout: float) -> None:
        self.phase = phase
        self.timeout = timeout
        super().__init__(f"Document {phase} timed out after {timeout:.2f}s")


def remaining_lock_budget(limit: float = LOCK_TIMEOUT_SECONDS) -> float:
    """Return this operation's remaining budget, capped at the given limit.

    Callers run inside their document-operation deadline, so a lock acquisition
    must not outlive it: the earlier of the operation deadline and the fixed lock
    limit applies.
    """
    deadline = current_effective_deadline()
    if deadline == float("inf"):
        return float(limit)
    return max(0.0, min(float(limit), deadline - monotonic()))


@lru_cache(maxsize=1)
def _lock_slots() -> Semaphore:
    return Semaphore(get_settings().db.document_lock_max_size)


@asynccontextmanager
async def _lock_slot(timeout: float) -> AsyncGenerator[None]:
    """Queue for one of this process's lock sessions.

    Lock sessions live outside the connection pools, so without this cap many
    parallel document operations could use up the server's connections.
    """
    slots = _lock_slots()
    budget = remaining_lock_budget(timeout)
    try:
        with fail_after(budget):
            await slots.acquire()
    except TimeoutError as exc:
        raise DocumentLockTimeoutError("work-lock queue", budget) from exc
    try:
        yield
    finally:
        slots.release()


async def _connect(url: URL) -> psycopg.AsyncConnection:
    """Open a lock session, waiting briefly while the server rejects connections."""
    budget = remaining_lock_budget()
    give_up_at = monotonic() + budget
    while True:
        remaining = max(0.0, give_up_at - monotonic())
        # Shielded so a cancelled caller cannot leak a half-opened connection, and
        # bounded so an unreachable database cannot hang the shielded connect forever.
        with CancelScope(shield=True):
            try:
                with fail_after(remaining):
                    return await psycopg.AsyncConnection.connect(
                        host=url.host,
                        port=url.port,
                        dbname=url.database,
                        user=url.username,
                        password=url.password,
                        autocommit=True,
                        connect_timeout=max(1, ceil(remaining)),
                        options=(
                            "-c application_name=mucgpt-document-lock "
                            f"-c statement_timeout={max(1, ceil(budget)) * 1000}"
                        ),
                    )
            except (ConnectionTimeout, TimeoutError) as exc:
                raise DocumentLockTimeoutError("work-lock connection", budget) from exc
            except psycopg.OperationalError as exc:
                # Retried for every cause: a restarting server is as temporary as one
                # without free connections.
                if give_up_at - monotonic() <= RETRY_SECONDS:
                    logger.warning("Document lock connection rejected: %s", exc)
                    raise DocumentLockTimeoutError(
                        "work-lock connection", budget
                    ) from exc
        await sleep(RETRY_SECONDS)


async def _try_lock(connection: psycopg.AsyncConnection, key: str) -> bool:
    # Recompute: queueing and connecting already consumed part of the budget.
    budget = remaining_lock_budget()
    try:
        with fail_after(budget):
            cursor = await connection.execute(
                "SELECT pg_try_advisory_lock(hashtextextended(%s, 0))", (key,)
            )
    except (QueryCanceled, TimeoutError) as exc:
        # Only statement_timeout cancels statements on this private session.
        raise DocumentLockTimeoutError("work-lock query", budget) from exc
    row = await cursor.fetchone()
    if row is None:  # a SELECT always yields a row; fail loudly if not
        raise RuntimeError("Advisory lock query returned no row")
    return row[0]


@asynccontextmanager
async def document_work_lock(
    session_factory: async_sessionmaker[AsyncSession],
    document_id: str,
    *,
    wait_timeout: float | None = None,
) -> AsyncGenerator[bool]:
    """Coordinate document work without holding a catalog transaction.

    A dedicated, unpooled PostgreSQL session owns the advisory lock until close,
    including after process death. It cannot exhaust the catalog transaction pool
    or return a session-level lock to that pool. ``db.document_lock_max_size`` caps
    these sessions per process, so hold the lock only for storage work and never
    while parsing an upload. Operations queue for a session for up to
    ``db.pool_timeout`` and yield ``False`` at once if the document is locked.
    With ``wait_timeout``, they wait that long for both instead.
    """
    key = "mucgpt-document:" + str(UUID(document_id))
    give_up_at = monotonic() + (wait_timeout or 0)
    async with _lock_slot(wait_timeout or get_settings().db.pool_timeout):
        connection = await _connect(session_factory.kw["bind"].url)
        try:
            while not (acquired := await _try_lock(connection, key)):
                if monotonic() >= give_up_at:
                    break
                await sleep(RETRY_SECONDS)
            yield acquired
        finally:
            # close() is synchronous in psycopg (PQfinish), so it cannot stall; ending
            # the session is what releases the session-level advisory lock.
            with CancelScope(shield=True):
                await connection.close()
