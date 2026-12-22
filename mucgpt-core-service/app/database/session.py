from __future__ import annotations

from typing import Any

from sqlalchemy import URL
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from config.settings import PoolConfig, ResolvedPool, Settings


def psycopg_pool_kwargs(
    settings: Settings, pool: PoolConfig | ResolvedPool
) -> dict[str, Any]:
    """Common sizing kwargs for the two psycopg pools (conversation, document store)."""
    return {
        "min_size": pool.min_size,
        "max_size": pool.max_size,
        "timeout": settings.db.pool_timeout,
        "max_idle": pool.max_idle,
        "max_waiting": pool.max_waiting,
    }


def create_database_url(settings: Settings) -> URL:
    """Create the async SQLAlchemy URL without interpolating credentials."""
    db = settings.db
    return URL.create(
        drivername="postgresql+asyncpg",
        username=db.user,
        password=db.password.get_secret_value(),
        host=db.host,
        port=db.port,
        database=db.name,
    )


def create_engine_and_session_factory(
    settings: Settings,
    *,
    application_name: str = "mucgpt",
    pool_size: int | None = None,
    max_overflow: int | None = None,
) -> tuple[AsyncEngine, async_sessionmaker[AsyncSession]]:
    """Create the engine and sessions used for core-owned tables.

    The application name makes this pool's sessions identifiable in
    ``pg_stat_activity`` next to the document store and lock sessions.
    ``pool_size``/``max_overflow`` default to SQLAlchemy's 5/10 when unset;
    each engine passes its ``db.<engine>_engine`` section explicitly.
    """
    pool_kwargs: dict[str, Any] = {}
    if pool_size is not None:
        pool_kwargs["pool_size"] = pool_size
    if max_overflow is not None:
        pool_kwargs["max_overflow"] = max_overflow
    engine = create_async_engine(
        create_database_url(settings),
        hide_parameters=True,
        pool_pre_ping=True,
        pool_recycle=3600,
        pool_timeout=settings.db.pool_timeout,
        connect_args={
            "timeout": settings.db.connect_timeout,
            "server_settings": {
                "application_name": application_name,
                "statement_timeout": str(
                    max(1, round(settings.db.statement_timeout * 1000))
                ),
            },
        },
        **pool_kwargs,
    )
    return engine, async_sessionmaker(engine, expire_on_commit=False)
