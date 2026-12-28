from unittest.mock import AsyncMock, MagicMock

import pytest

from config.settings import get_settings
from core import persistance_helpers as persistence


@pytest.mark.asyncio
async def test_checkpoint_pool_checks_connections_before_checkout(monkeypatch):
    monkeypatch.setattr(persistence.PersistanceHelpers, "_pool", None)
    monkeypatch.setattr(persistence.PersistanceHelpers, "_checkpointer", None)
    monkeypatch.setattr(persistence.PersistanceHelpers, "_engine", None)
    monkeypatch.setattr(persistence.PersistanceHelpers, "_session_factory", None)

    pool = MagicMock(open=AsyncMock(), close=AsyncMock())
    engine = MagicMock(dispose=AsyncMock())
    session_factory = MagicMock()
    pool_constructor = MagicMock(return_value=pool)
    pool_constructor.__getitem__.return_value = pool_constructor
    monkeypatch.setattr(persistence, "AsyncConnectionPool", pool_constructor)
    create_engine = MagicMock(return_value=(engine, session_factory))
    monkeypatch.setattr(persistence, "create_engine_and_session_factory", create_engine)
    checkpointer = MagicMock()
    monkeypatch.setattr(
        persistence, "FencedPostgresSaver", MagicMock(return_value=checkpointer)
    )

    settings = get_settings()
    await persistence.PersistanceHelpers.init(settings)

    pool_constructor.assert_called_once_with(
        conninfo="",
        **persistence.psycopg_pool_kwargs(
            settings, settings.db.resolved_pool(settings.db.conversation_pool)
        ),
        open=False,
        check=persistence.AsyncConnectionPool.check_connection,
        kwargs=persistence._create_connection_args(settings, "mucgpt-conversations"),
    )
    pool.open.assert_awaited_once()
    # The engine and the checkpointer pool are distinct resources, so each gets
    # its own label in pg_stat_activity.
    create_engine.assert_called_once_with(
        settings,
        application_name="mucgpt-chats",
        pool_size=settings.db.chats_engine.pool_size,
        max_overflow=settings.db.chats_engine.max_overflow,
    )
    assert persistence.PersistanceHelpers.get_checkpointer() is checkpointer

    await persistence.PersistanceHelpers.close()
    pool.close.assert_awaited_once()
    engine.dispose.assert_awaited_once()
    assert persistence.PersistanceHelpers._pool is None


@pytest.mark.asyncio
async def test_close_clears_resources_when_pool_close_fails(monkeypatch):
    pool = MagicMock(close=AsyncMock(side_effect=RuntimeError("pool close failed")))
    engine = MagicMock(dispose=AsyncMock())
    monkeypatch.setattr(persistence.PersistanceHelpers, "_pool", pool)
    monkeypatch.setattr(persistence.PersistanceHelpers, "_checkpointer", MagicMock())
    monkeypatch.setattr(persistence.PersistanceHelpers, "_engine", engine)
    monkeypatch.setattr(persistence.PersistanceHelpers, "_session_factory", MagicMock())

    with pytest.raises(RuntimeError, match="pool close failed"):
        await persistence.PersistanceHelpers.close()

    engine.dispose.assert_awaited_once()
    assert persistence.PersistanceHelpers._pool is None
    assert persistence.PersistanceHelpers._checkpointer is None
    assert persistence.PersistanceHelpers._engine is None
    assert persistence.PersistanceHelpers._session_factory is None
