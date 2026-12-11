from __future__ import annotations

from typing import Any

from sqlalchemy import case, cast, func, select, update
from sqlalchemy.dialects.postgresql import JSONB, insert
from sqlalchemy.ext.asyncio import AsyncSession

from .database_models import Chat


def _retention_activity():
    """Never move activity backwards when transactions wait on a row lock."""
    return case(
        (Chat.last_activity_at < func.now(), func.now()),
        else_=Chat.last_activity_at,
    )


class ConversationRepository:
    """Database operations for conversation ownership and metadata."""

    def __init__(self, session: AsyncSession):
        """Use the caller's session; transaction ownership remains with the caller."""
        self.session = session

    async def verify_user_in_conversation(
        self,
        user_id: str,
        conversation_id: str,
        assistant_id: str | None = None,
        *,
        refresh_activity: bool = True,
    ) -> bool:
        """Claim a fresh ID or authorize a live owner; reject foreign/retired IDs.

        ``refresh_activity`` is disabled during chat preparation so failures
        before a completed run do not reorder the user's conversation history.
        """
        statement = insert(Chat).values(
            conversation_id=conversation_id,
            user_id=user_id,
            assistant_id=assistant_id,
        )
        updates = {
            # Preserve the original association. Fill a missing one for
            # legacy conversations or rows created by title generation.
            "assistant_id": func.coalesce(
                Chat.assistant_id, statement.excluded.assistant_id
            ),
        }
        if refresh_activity:
            updates["updated_at"] = func.now()
        statement = statement.on_conflict_do_update(
            index_elements=[Chat.conversation_id],
            set_=updates,
            where=(Chat.user_id == statement.excluded.user_id)
            & Chat.deleted_at.is_(None),
        )
        await self.session.execute(statement)
        return await self.is_user_in_conversation(user_id, conversation_id)

    async def is_user_in_conversation(self, user_id: str, conversation_id: str) -> bool:
        """Check live ownership without claiming, refreshing, or reviving an ID."""
        result = await self.session.execute(
            select(Chat.conversation_id).where(
                Chat.conversation_id == conversation_id,
                Chat.user_id == user_id,
                Chat.deleted_at.is_(None),
            )
        )
        return result.scalar_one_or_none() is not None

    async def touch_conversation_activity(
        self, user_id: str, conversation_id: str
    ) -> bool:
        """Refresh activity only for a live conversation owned by the caller."""
        result = await self.session.execute(
            update(Chat)
            .values(updated_at=func.now(), last_activity_at=_retention_activity())
            .where(
                Chat.conversation_id == conversation_id,
                Chat.user_id == user_id,
                Chat.deleted_at.is_(None),
            )
            .returning(Chat.conversation_id)
        )
        return result.scalar_one_or_none() is not None

    async def mark_retention_activity(self, user_id: str, conversation_id: str) -> bool:
        """Record use without changing the history ordering timestamp."""
        result = await self.session.execute(
            update(Chat)
            .values(last_activity_at=_retention_activity())
            .where(
                Chat.conversation_id == conversation_id,
                Chat.user_id == user_id,
                Chat.deleted_at.is_(None),
            )
            .returning(Chat.conversation_id)
        )
        return result.scalar_one_or_none() is not None

    async def get_conversations_for_user(self, user_id: str) -> list[dict[str, Any]]:
        """List live metadata for one owner, ordered by descending activity time."""
        result = await self.session.execute(
            select(
                Chat.conversation_id,
                Chat.chat_title.label("title"),
                Chat.assistant_id,
                Chat.created_at,
                Chat.updated_at,
                Chat.document_ids,
                Chat.document_names,
                Chat.approved_images,
                Chat.rejected_images,
                Chat.favorite,
            )
            .where(Chat.user_id == user_id, Chat.deleted_at.is_(None))
            .order_by(Chat.updated_at.desc())
        )
        return [dict(row) for row in result.mappings().all()]

    async def conversation_exists(self, conversation_id: str) -> bool:
        """Report whether a live or retired ownership mapping exists for the ID."""
        result = await self.session.execute(
            select(Chat.conversation_id).where(Chat.conversation_id == conversation_id)
        )
        return result.scalar_one_or_none() is not None

    async def set_document_ids(
        self,
        user_id: str,
        conversation_id: str,
        document_ids: list[str],
        document_names: dict[str, str] | None = None,
    ) -> bool:
        """Replace a live owner's validated selection; retain IDs after document deletion."""
        result = await self.session.execute(
            update(Chat)
            .values(
                document_ids=document_ids,
                document_names=document_names or {},
                last_activity_at=case(
                    (
                        cast(Chat.document_ids, JSONB).is_distinct_from(
                            cast(document_ids, JSONB)
                        )
                        | cast(Chat.document_names, JSONB).is_distinct_from(
                            cast(document_names or {}, JSONB)
                        ),
                        _retention_activity(),
                    ),
                    else_=Chat.last_activity_at,
                ),
            )
            .where(
                Chat.conversation_id == conversation_id,
                Chat.user_id == user_id,
                Chat.deleted_at.is_(None),
            )
            .returning(Chat.conversation_id)
        )
        return result.scalar_one_or_none() is not None

    async def set_approved_images(
        self,
        user_id: str,
        conversation_id: str,
        approved_images: list[str],
        rejected_images: list[str],
    ) -> bool:
        """Replace a live owner's approved and rejected image URL lists wholesale."""
        result = await self.session.execute(
            update(Chat)
            .values(
                approved_images=approved_images,
                rejected_images=rejected_images,
                last_activity_at=case(
                    (
                        cast(Chat.approved_images, JSONB).is_distinct_from(
                            cast(approved_images, JSONB)
                        )
                        | cast(Chat.rejected_images, JSONB).is_distinct_from(
                            cast(rejected_images, JSONB)
                        ),
                        _retention_activity(),
                    ),
                    else_=Chat.last_activity_at,
                ),
            )
            .where(
                Chat.conversation_id == conversation_id,
                Chat.user_id == user_id,
                Chat.deleted_at.is_(None),
            )
            .returning(Chat.conversation_id)
        )
        return result.scalar_one_or_none() is not None

    async def set_favorite(
        self, user_id: str, conversation_id: str, favorite: bool
    ) -> bool:
        """Protect a favorite; removing an existing favorite starts a fresh period."""
        result = await self.session.execute(
            update(Chat)
            .values(
                favorite=favorite,
                last_activity_at=case(
                    (Chat.favorite.is_(True) & (not favorite), _retention_activity()),
                    else_=Chat.last_activity_at,
                ),
            )
            .where(
                Chat.conversation_id == conversation_id,
                Chat.user_id == user_id,
                Chat.deleted_at.is_(None),
            )
            .returning(Chat.conversation_id)
        )
        return result.scalar_one_or_none() is not None

    async def set_chat_title_for_conversation(
        self, conversation_id: str, user_id: str, title: str
    ) -> bool:
        """Create/title an owned live row; reject foreign ownership and retirement."""
        statement = insert(Chat).values(
            conversation_id=conversation_id,
            user_id=user_id,
            chat_title=title,
        )
        statement = statement.on_conflict_do_update(
            index_elements=[Chat.conversation_id],
            set_={
                "chat_title": statement.excluded.chat_title,
                "updated_at": func.now(),
                "last_activity_at": case(
                    (
                        Chat.chat_title.is_distinct_from(statement.excluded.chat_title),
                        _retention_activity(),
                    ),
                    else_=Chat.last_activity_at,
                ),
            },
            where=(Chat.user_id == statement.excluded.user_id)
            & Chat.deleted_at.is_(None),
        ).returning(Chat.conversation_id)
        result = await self.session.execute(statement)
        return result.scalar_one_or_none() is not None

    async def rename_conversation(
        self, conversation_id: str, user_id: str, title: str
    ) -> bool:
        """Rename an existing live owned conversation without claiming a new ID."""
        result = await self.session.execute(
            update(Chat)
            .values(
                chat_title=title,
                updated_at=func.now(),
                last_activity_at=case(
                    (Chat.chat_title.is_distinct_from(title), _retention_activity()),
                    else_=Chat.last_activity_at,
                ),
            )
            .where(
                Chat.conversation_id == conversation_id,
                Chat.user_id == user_id,
                Chat.deleted_at.is_(None),
            )
            .returning(Chat.conversation_id)
        )
        return result.scalar_one_or_none() is not None

    async def set_conversation_assistant(
        self, conversation_id: str, user_id: str, assistant_id: str
    ) -> bool:
        """Re-bind an existing live owned conversation to another assistant.

        Used when chats move to a different assistant. Unlike the upsert
        paths, an explicit re-bind intentionally overrides the preserved
        original association. Never claims, revives, or retires the
        conversation.
        """
        result = await self.session.execute(
            update(Chat)
            .values(
                assistant_id=assistant_id,
                updated_at=func.now(),
                last_activity_at=case(
                    (
                        Chat.assistant_id.is_distinct_from(assistant_id),
                        _retention_activity(),
                    ),
                    else_=Chat.last_activity_at,
                ),
            )
            .where(
                Chat.conversation_id == conversation_id,
                Chat.user_id == user_id,
                Chat.deleted_at.is_(None),
            )
            .returning(Chat.conversation_id)
        )
        return result.scalar_one_or_none() is not None

    async def delete_conversation_mapping(
        self, conversation_id: str, user_id: str
    ) -> bool:
        """Retire an owned mapping without erasing checkpoints or committing.

        This metadata-only operation does not establish completed erasure.
        Application deletion must use PersistanceHelpers.erase_conversation to
        coordinate checkpoint cleanup and retirement in the same transaction.
        """
        result = await self.session.execute(
            update(Chat)
            .values(deleted_at=func.now())
            .where(
                Chat.conversation_id == conversation_id,
                Chat.user_id == user_id,
            )
            .returning(Chat.conversation_id)
        )
        return result.scalar_one_or_none() is not None
