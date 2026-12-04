from unittest.mock import AsyncMock, Mock

import pytest
from sqlalchemy.dialects import postgresql

from database.conversation_repo import ConversationRepository


def _compiled(statement) -> str:
    return str(
        statement.compile(
            dialect=postgresql.dialect(),
            compile_kwargs={"literal_binds": True},
        )
    )


@pytest.mark.unit
@pytest.mark.asyncio
async def test_verify_user_upsert_refreshes_only_the_owner() -> None:
    session = AsyncMock()
    session.execute.side_effect = [
        Mock(),
        Mock(scalar_one_or_none=Mock(return_value=True)),
    ]
    repository = ConversationRepository(session)

    assert await repository.verify_user_in_conversation("owner", "conversation")

    statement = session.execute.await_args_list[0].args[0]
    sql = _compiled(statement)
    assert "ON CONFLICT (conversation_id) DO UPDATE" in sql
    assert "WHERE chats.user_id = excluded.user_id" in sql
    assert "updated_at = now()" in sql


@pytest.mark.unit
@pytest.mark.asyncio
async def test_assistant_association_is_preserved_and_owner_guarded() -> None:
    session = AsyncMock()
    session.execute.side_effect = [
        Mock(),
        Mock(scalar_one_or_none=Mock(return_value=True)),
    ]
    repository = ConversationRepository(session)

    assert await repository.verify_user_in_conversation(
        "owner", "conversation", "assistant-123"
    )

    sql = _compiled(session.execute.await_args_list[0].args[0])
    assert "'assistant-123'" in sql
    assert "assistant_id = coalesce(chats.assistant_id, excluded.assistant_id)" in sql
    assert "WHERE chats.user_id = excluded.user_id" in sql


@pytest.mark.unit
@pytest.mark.asyncio
async def test_title_upsert_is_guarded_by_owner() -> None:
    session = AsyncMock()
    session.execute.return_value = Mock(
        scalar_one_or_none=Mock(return_value="conversation")
    )
    repository = ConversationRepository(session)

    assert await repository.set_chat_title_for_conversation(
        "conversation", "owner", "A title"
    )

    statement = session.execute.await_args.args[0]
    sql = _compiled(statement)
    assert "chat_title = excluded.chat_title" in sql
    assert "WHERE chats.user_id = excluded.user_id" in sql
    assert "RETURNING chats.conversation_id" in sql


@pytest.mark.unit
@pytest.mark.asyncio
@pytest.mark.parametrize("updated_id", ["conversation", None])
async def test_manual_rename_only_updates_live_owned_rows(
    updated_id: str | None,
) -> None:
    session = AsyncMock()
    session.execute.return_value = Mock(
        scalar_one_or_none=Mock(return_value=updated_id)
    )
    repository = ConversationRepository(session)

    assert await repository.rename_conversation(
        "conversation", "owner", "New title"
    ) is (updated_id is not None)

    sql = _compiled(session.execute.await_args.args[0])
    assert sql.startswith("UPDATE chats SET")
    assert "chat_title='New title'" in sql
    assert "updated_at=now()" in sql
    assert "chats.conversation_id = 'conversation'" in sql
    assert "chats.user_id = 'owner'" in sql
    assert "chats.deleted_at IS NULL" in sql
    assert "RETURNING chats.conversation_id" in sql


@pytest.mark.unit
@pytest.mark.asyncio
async def test_assistant_rebind_only_updates_live_owned_rows() -> None:
    session = AsyncMock()
    session.execute.return_value = Mock(
        scalar_one_or_none=Mock(return_value="conversation")
    )
    repository = ConversationRepository(session)

    assert await repository.set_conversation_assistant(
        "conversation", "owner", "assistant-456"
    )

    sql = _compiled(session.execute.await_args.args[0])
    assert sql.startswith("UPDATE chats SET")
    assert "assistant_id='assistant-456'" in sql
    assert "updated_at=now()" in sql
    assert "chats.conversation_id = 'conversation'" in sql
    assert "chats.user_id = 'owner'" in sql
    assert "chats.deleted_at IS NULL" in sql
    assert "RETURNING chats.conversation_id" in sql


@pytest.mark.unit
@pytest.mark.asyncio
async def test_delete_is_scoped_to_owner() -> None:
    session = AsyncMock()
    session.execute.return_value = Mock(
        scalar_one_or_none=Mock(return_value="conversation")
    )
    repository = ConversationRepository(session)

    assert await repository.delete_conversation_mapping("conversation", "owner")

    sql = _compiled(session.execute.await_args.args[0])
    assert "UPDATE chats SET deleted_at=now()" in sql
    assert "chats.conversation_id = 'conversation'" in sql
    assert "chats.user_id = 'owner'" in sql


@pytest.mark.unit
@pytest.mark.asyncio
async def test_approved_images_replacement_is_scoped_to_live_owned_rows() -> None:
    session = AsyncMock()
    session.execute.return_value = Mock(
        scalar_one_or_none=Mock(return_value="conversation")
    )
    repository = ConversationRepository(session)

    assert await repository.set_approved_images(
        "owner",
        "conversation",
        ["https://example.com/a.png"],
        ["https://example.com/r.png"],
    )

    sql = str(session.execute.await_args.args[0].compile(dialect=postgresql.dialect()))
    assert "rejected_images" in sql
    assert "chats.user_id = %(user_id_1)s" in sql
    assert "chats.deleted_at IS NULL" in sql
    assert "RETURNING chats.conversation_id" in sql


@pytest.mark.unit
@pytest.mark.asyncio
async def test_favorite_replacement_is_scoped_to_live_owned_rows_without_refreshing_activity() -> (
    None
):
    session = AsyncMock()
    session.execute.return_value = Mock(
        scalar_one_or_none=Mock(return_value="conversation")
    )
    repository = ConversationRepository(session)

    assert await repository.set_favorite("owner", "conversation", True)

    sql = _compiled(session.execute.await_args.args[0])
    assert "favorite=true" in sql
    assert "chats.user_id = 'owner'" in sql
    assert "chats.deleted_at IS NULL" in sql
    assert "updated_at" not in sql
    assert "RETURNING chats.conversation_id" in sql
