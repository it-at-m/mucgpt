from contextlib import asynccontextmanager
from uuid import UUID

import psycopg
from anyio import CancelScope
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker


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
    with CancelScope(shield=True):
        connection = await psycopg.AsyncConnection.connect(
            host=url.host,
            port=url.port,
            dbname=url.database,
            user=url.username,
            password=url.password,
            autocommit=True,
        )
    try:
        lock_function = (
            "pg_try_advisory_lock_shared" if shared else "pg_try_advisory_lock"
        )
        cursor = await connection.execute(
            f"SELECT {lock_function}(hashtextextended(%s, 0))", (key,)
        )
        row = await cursor.fetchone()
        if row is None:  # a SELECT always yields a row; fail loudly if not
            raise RuntimeError("Advisory lock query returned no row")
        yield row[0]
    finally:
        with CancelScope(shield=True):
            await connection.close()
