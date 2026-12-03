from contextlib import asynccontextmanager
from math import ceil
from time import monotonic
from uuid import UUID

import psycopg
from anyio import CancelScope, current_effective_deadline, fail_after
from psycopg.errors import ConnectionTimeout, QueryCanceled
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

# Bounds connecting and the non-blocking lock query of the dedicated lock session.
# keep it a constant to avoid overengineering;
# no other db connection timeout is configurable
LOCK_TIMEOUT_SECONDS = 10


class DocumentLockTimeoutError(TimeoutError):
    """Timeout carrying the lock operation and its budget."""

    def __init__(self, phase: str, timeout: float) -> None:
        self.phase = phase
        self.timeout = timeout
        super().__init__(f"Document {phase} timed out after {timeout:.2f}s")


def remaining_lock_budget() -> float:
    """Return this operation's remaining budget, capped at the lock limit.

    Callers run inside their document-operation deadline, so a lock acquisition
    must not outlive it: the earlier of the operation deadline and the fixed lock
    limit applies.
    """
    deadline = current_effective_deadline()
    if deadline == float("inf"):
        return float(LOCK_TIMEOUT_SECONDS)
    return max(0.0, min(float(LOCK_TIMEOUT_SECONDS), deadline - monotonic()))


@asynccontextmanager
async def document_work_lock(
    session_factory: async_sessionmaker[AsyncSession],
    document_id: str,
    *,
    shared: bool = False,
):
    """Coordinate document work without holding a catalog transaction.

    A dedicated, unpooled PostgreSQL session owns the advisory lock until close,
    including after process death. It cannot exhaust the catalog transaction pool
    or return a session-level lock to that pool. Writers use an exclusive lock;
    readers may request a shared lock so independent chats can snapshot the same
    document concurrently while still excluding writers.
    """
    url = session_factory.kw["bind"].url
    key = "mucgpt-document:" + str(UUID(document_id))
    budget = remaining_lock_budget()
    # Shielded so a cancelled caller cannot leak a half-opened connection, and
    # bounded so an unreachable database cannot hang the shielded connect forever.
    with CancelScope(shield=True):
        try:
            with fail_after(budget):
                connection = await psycopg.AsyncConnection.connect(
                    host=url.host,
                    port=url.port,
                    dbname=url.database,
                    user=url.username,
                    password=url.password,
                    autocommit=True,
                    connect_timeout=max(1, ceil(budget)),
                    options=(
                        "-c application_name=mucgpt-document-lock "
                        f"-c statement_timeout={max(1, ceil(budget)) * 1000}"
                    ),
                )
        except (ConnectionTimeout, TimeoutError) as exc:
            raise DocumentLockTimeoutError("work-lock connection", budget) from exc
    try:
        try:
            # Recompute: the connect above already consumed part of the budget.
            query_budget = remaining_lock_budget()
            with fail_after(query_budget):
                lock_function = (
                    "pg_try_advisory_lock_shared" if shared else "pg_try_advisory_lock"
                )
                cursor = await connection.execute(
                    f"SELECT {lock_function}(hashtextextended(%s, 0))", (key,)
                )
        except (QueryCanceled, TimeoutError) as exc:
            # Only statement_timeout cancels statements on this private session.
            raise DocumentLockTimeoutError("work-lock query", query_budget) from exc
        row = await cursor.fetchone()
        if row is None:  # a SELECT always yields a row; fail loudly if not
            raise RuntimeError("Advisory lock query returned no row")
        yield row[0]
    finally:
        # close() is synchronous in psycopg (PQfinish), so it cannot stall; ending
        # the session is what releases the session-level advisory lock.
        with CancelScope(shield=True):
            await connection.close()
