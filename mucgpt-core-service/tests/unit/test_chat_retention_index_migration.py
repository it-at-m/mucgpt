"""Retry-safety checks for the concurrent chat-retention index migration."""

from contextlib import nullcontext
from importlib import import_module
from unittest.mock import Mock, patch

from sqlalchemy.sql.elements import TextClause

migration = import_module("migrations.versions.0011_chat_retention_index")


def test_upgrade_drops_invalid_concurrent_index_before_recreating_it():
    result = Mock()
    result.scalar_one_or_none.return_value = False
    bind = Mock()
    bind.execute.return_value = result

    with (
        patch.object(migration.op, "get_context") as get_context,
        patch.object(migration.op, "get_bind", return_value=bind),
        patch.object(migration.op, "execute") as execute,
    ):
        get_context.return_value.autocommit_block.return_value = nullcontext()
        migration.upgrade()

    query, parameters = bind.execute.call_args.args
    assert isinstance(query, TextClause)
    assert "pg_index" in str(query)
    assert parameters == {"name": migration.INDEX_NAME}
    statements = [str(call.args[0]) for call in execute.call_args_list]
    assert statements == [
        f"DROP INDEX CONCURRENTLY {migration.INDEX_NAME}",
        (
            f"CREATE INDEX CONCURRENTLY IF NOT EXISTS {migration.INDEX_NAME} "
            "ON chats (last_activity_at, conversation_id) "
            "WHERE deleted_at IS NULL"
        ),
    ]


def test_upgrade_keeps_a_valid_index_and_is_safe_to_retry():
    result = Mock()
    result.scalar_one_or_none.return_value = True
    bind = Mock()
    bind.execute.return_value = result

    with (
        patch.object(migration.op, "get_context") as get_context,
        patch.object(migration.op, "get_bind", return_value=bind),
        patch.object(migration.op, "execute") as execute,
    ):
        get_context.return_value.autocommit_block.return_value = nullcontext()
        migration.upgrade()

    assert execute.call_count == 1
    assert "CREATE INDEX CONCURRENTLY IF NOT EXISTS" in str(execute.call_args.args[0])


def test_downgrade_drops_the_index_concurrently():
    with (
        patch.object(migration.op, "get_context") as get_context,
        patch.object(migration.op, "execute") as execute,
    ):
        get_context.return_value.autocommit_block.return_value = nullcontext()
        migration.downgrade()

    execute.assert_called_once_with(
        f"DROP INDEX CONCURRENTLY IF EXISTS {migration.INDEX_NAME}"
    )
