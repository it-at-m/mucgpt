from collections.abc import Sequence
from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import and_, delete, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from core.virtual_file_system_helper import (
    get_document_namespace,
    get_document_storage_key,
)
from database.database_models import Document

DOCUMENT_LIMIT = 10


class DocumentQuotaExceededError(ValueError):
    """All ten catalog slots are occupied for this owner."""


class DocumentRepository:
    """Owner-scoped catalog operations; the caller owns the transaction.

    No method commits or touches stored bodies. Keep reservation transactions
    short and commit before parsing. Mark ready only after a successful file
    write. Deleting rows retain their slot until the caller completes cleanup.
    """

    def __init__(self, session: AsyncSession):
        self.session = session

    async def reserve_document(
        self,
        user_id: str,
        *,
        filename: str,
        mime_type: str,
        original_size: int,
        document_id: str | None = None,
        source_confidentiality_level_id: str | None = None,
        source_personal_data_level_id: str | None = None,
        source_policy_version_id: int | None = None,
        source_confidentiality_policy_version_id: int | None = None,
        source_personal_data_policy_version_id: int | None = None,
    ) -> Document:
        """Allocate a server UUID and a slot using database uniqueness arbitration.

        The unique (user_id, slot) index also indexes ownership. Concurrent
        instances cannot allocate the same slot; no count-then-insert is used.
        Ingestion may preallocate the server UUID to lock it before publication.
        """
        get_document_namespace(user_id)
        if original_size < 0:
            raise ValueError("Original size must be nonnegative")
        document_id = (
            str(UUID(document_id)) if document_id is not None else str(uuid4())
        )
        for slot in range(DOCUMENT_LIMIT):
            result = await self.session.execute(
                insert(Document)
                .values(
                    id=document_id,
                    user_id=user_id,
                    slot=slot,
                    filename=filename,
                    mime_type=mime_type,
                    original_size=original_size,
                    source_confidentiality_level_id=source_confidentiality_level_id,
                    source_personal_data_level_id=source_personal_data_level_id,
                    source_policy_version_id=source_policy_version_id,
                    source_confidentiality_policy_version_id=(
                        source_confidentiality_policy_version_id
                    ),
                    source_personal_data_policy_version_id=(
                        source_personal_data_policy_version_id
                    ),
                    storage_key=get_document_storage_key(document_id),
                    status="processing",
                )
                .on_conflict_do_nothing(
                    index_elements=[Document.user_id, Document.slot]
                )
                .returning(Document)
            )
            document = result.scalar_one_or_none()
            if document is not None:
                return document
        raise DocumentQuotaExceededError("Document library limit of 10 reached")

    async def list_documents(self, user_id: str) -> list[Document]:
        """Return only this owner's metadata, including pending lifecycle states."""
        get_document_namespace(user_id)
        result = await self.session.execute(
            select(Document)
            .where(Document.user_id == user_id)
            .order_by(Document.created_at, Document.id)
            .execution_options(populate_existing=True)
        )
        return list(result.scalars().all())

    async def get_ready_documents(
        self, user_id: str, document_ids: Sequence[str]
    ) -> list[Document]:
        """Missing, foreign, processing, and deleting IDs are all unavailable."""
        get_document_namespace(user_id)
        ids = [str(UUID(document_id)) for document_id in document_ids]
        if not ids:
            return []
        result = await self.session.execute(
            select(Document)
            .where(
                Document.user_id == user_id,
                Document.id.in_(ids),
                Document.status == "ready",
            )
            .execution_options(populate_existing=True)
        )
        return list(result.scalars().all())

    async def get_document(self, user_id: str, document_id: str) -> Document | None:
        """Return owned lifecycle metadata; foreign and missing IDs are indistinguishable."""
        get_document_namespace(user_id)
        result = await self.session.execute(
            select(Document)
            .where(Document.user_id == user_id, Document.id == str(UUID(document_id)))
            .execution_options(populate_existing=True)
        )
        return result.scalar_one_or_none()

    async def upload_in_progress(
        self, user_id: str, document_id: str, started_after: datetime
    ) -> bool:
        """Return whether a live upload may still own this row.

        Uploads hold the work lock only while storing, so before that the ingestion
        deadline is what tells a running upload from an abandoned row.
        """
        get_document_namespace(user_id)
        result = await self.session.execute(
            select(Document.id).where(
                Document.id == str(UUID(document_id)),
                Document.user_id == user_id,
                Document.status == "processing",
                Document.created_at > started_after,
            )
        )
        return result.scalar_one_or_none() is not None

    async def mark_ready(
        self,
        user_id: str,
        document_id: str,
        *,
        text_length: int,
        preview: str,
        guardrails: dict[str, Any] | None = None,
    ) -> bool:
        """Finalize owned processing metadata after the caller has stored the body."""
        get_document_namespace(user_id)
        if text_length <= 0 or not isinstance(preview, str):
            raise ValueError("Ready documents require nonempty text and an excerpt")
        result = await self.session.execute(
            update(Document)
            .where(
                Document.id == str(UUID(document_id)),
                Document.user_id == user_id,
                Document.status == "processing",
            )
            .values(
                status="ready",
                text_length=text_length,
                preview=preview,
                preview_kind="initial_excerpt",
                guardrails=guardrails,
            )
            .returning(Document.id)
        )
        return result.scalar_one_or_none() is not None

    async def mark_pending_review(
        self,
        user_id: str,
        document_id: str,
        *,
        review_state: dict[str, Any],
        from_status: str = "processing",
        retired_storage_keys: list[str] | None = None,
    ) -> bool:
        """Publish a review draft without making it attachable."""
        get_document_namespace(user_id)
        values: dict[str, Any] = {
            "status": "pending_review",
            "review_state": review_state,
        }
        if retired_storage_keys is not None:
            values["retired_storage_keys"] = retired_storage_keys
        result = await self.session.execute(
            update(Document)
            .where(
                Document.id == str(UUID(document_id)),
                Document.user_id == user_id,
                Document.status == from_status,
            )
            .values(**values)
            .returning(Document.id)
        )
        return result.scalar_one_or_none() is not None

    async def record_processing_review_draft_key(
        self, user_id: str, document_id: str, storage_key: str
    ) -> bool:
        """Record an upload draft before storage writes so stale-row cleanup can find it."""
        get_document_namespace(user_id)
        result = await self.session.execute(
            update(Document)
            .where(
                Document.id == str(UUID(document_id)),
                Document.user_id == user_id,
                Document.status == "processing",
            )
            .values(review_state={"draft_storage_key": storage_key})
            .returning(Document.id)
        )
        return result.scalar_one_or_none() is not None

    async def record_retired_storage_key(
        self, user_id: str, document_id: str, storage_key: str
    ) -> bool:
        """Track an uncommitted replacement before its body is written."""
        row = await self.get_document(user_id, document_id)
        if row is None or row.status != "ready":
            return False
        keys = list(row.retired_storage_keys or [])
        if storage_key not in keys:
            keys.append(storage_key)
        row.retired_storage_keys = keys
        return True

    async def update_review_state(
        self, user_id: str, document_id: str, review_state: dict[str, Any]
    ) -> bool:
        get_document_namespace(user_id)
        result = await self.session.execute(
            update(Document)
            .where(
                Document.id == str(UUID(document_id)),
                Document.user_id == user_id,
                Document.status == "pending_review",
            )
            .values(review_state=review_state)
            .returning(Document.id)
        )
        return result.scalar_one_or_none() is not None

    async def publish_review(
        self,
        user_id: str,
        document_id: str,
        *,
        storage_key: str,
        text_length: int,
        preview: str,
        guardrails: dict[str, Any],
        retired_storage_keys: list[str],
        source_confidentiality_level_id: str | None = None,
        source_personal_data_level_id: str | None = None,
        confidentiality_level_id: str | None = None,
        personal_data_level_id: str | None = None,
        source_policy_version_id: int | None = None,
        source_confidentiality_policy_version_id: int | None = None,
        source_personal_data_policy_version_id: int | None = None,
        final_policy_version_id: int | None = None,
    ) -> bool:
        get_document_namespace(user_id)
        result = await self.session.execute(
            update(Document)
            .where(
                Document.id == str(UUID(document_id)),
                Document.user_id == user_id,
                Document.status == "pending_review",
            )
            .values(
                status="ready",
                storage_key=storage_key,
                text_length=text_length,
                preview=preview,
                preview_kind="initial_excerpt",
                guardrails=guardrails,
                source_confidentiality_level_id=source_confidentiality_level_id,
                source_personal_data_level_id=source_personal_data_level_id,
                confidentiality_level_id=confidentiality_level_id,
                personal_data_level_id=personal_data_level_id,
                source_policy_version_id=source_policy_version_id,
                source_confidentiality_policy_version_id=(
                    source_confidentiality_policy_version_id
                ),
                source_personal_data_policy_version_id=(
                    source_personal_data_policy_version_id
                ),
                final_policy_version_id=final_policy_version_id,
                review_state=None,
                retired_storage_keys=retired_storage_keys,
            )
            .returning(Document.id)
        )
        return result.scalar_one_or_none() is not None

    async def remove_retired_storage_key(
        self, user_id: str, document_id: str, storage_key: str
    ) -> bool:
        """Forget a retired object only after its exact-key cleanup succeeded."""
        get_document_namespace(user_id)
        result = await self.session.execute(
            select(Document)
            .where(Document.id == str(UUID(document_id)), Document.user_id == user_id)
            .execution_options(populate_existing=True)
        )
        row = result.scalar_one_or_none()
        if row is None:
            return False
        keys = list(row.retired_storage_keys or [])
        if storage_key not in keys:
            return False
        keys.remove(storage_key)
        row.retired_storage_keys = keys
        return True

    async def restore_review(
        self,
        user_id: str,
        document_id: str,
        *,
        storage_key: str,
        text_length: int,
        preview: str,
        guardrails: dict[str, Any] | None,
        retired_storage_keys: list[str],
    ) -> bool:
        """Restore a previously-ready document after cancelling a re-review."""
        get_document_namespace(user_id)
        result = await self.session.execute(
            update(Document)
            .where(
                Document.id == str(UUID(document_id)),
                Document.user_id == user_id,
                Document.status == "pending_review",
            )
            .values(
                status="ready",
                storage_key=storage_key,
                text_length=text_length,
                preview=preview,
                preview_kind="initial_excerpt",
                guardrails=guardrails,
                review_state=None,
                retired_storage_keys=retired_storage_keys,
            )
            .returning(Document.id)
        )
        return result.scalar_one_or_none() is not None

    async def list_stale_lifecycle_rows(
        self, cutoff: datetime, limit: int, cursor: tuple[datetime, str] | None = None
    ) -> list[tuple[str, str, datetime]]:
        """Return IDs, owners and creation times of stale unfinished rows.

        Recovery re-reads and locks every row, so this only nominates candidates.
        The cursor uses the same order as the query, so removing recovered rows
        does not shift later candidates out of the next bounded window.
        """
        query = (
            select(Document.id, Document.user_id, Document.created_at)
            .where(
                Document.status.in_(("processing", "deleting")),
                Document.created_at <= cutoff,
            )
            .order_by(Document.created_at, Document.id)
            .limit(limit)
        )
        if cursor is not None:
            created_at, document_id = cursor
            query = query.where(
                or_(
                    Document.created_at > created_at,
                    and_(Document.created_at == created_at, Document.id > document_id),
                )
            )
        result = await self.session.execute(query)
        return [(row[0], row[1], row[2]) for row in result.all()]

    async def mark_deleting(
        self,
        user_id: str,
        document_id: str,
        *,
        allow_processing: bool = True,
        cleanup_keys: Sequence[str] = (),
    ) -> bool:
        """Make owned metadata unavailable before cleanup; retryable on failure."""
        get_document_namespace(user_id)
        result = await self.session.execute(
            select(Document)
            .where(Document.id == str(UUID(document_id)), Document.user_id == user_id)
            .execution_options(populate_existing=True)
        )
        row = result.scalar_one_or_none()
        if row is None:
            return False
        if not allow_processing:
            # Public deletion must not release capacity while ingestion can still write.
            if row.status not in ("ready", "pending_review", "deleting"):
                return False
        row.retired_storage_keys = list(
            dict.fromkeys([*(row.retired_storage_keys or []), *cleanup_keys])
        )
        row.status = "deleting"
        return True

    async def remove_after_cleanup(self, user_id: str, document_id: str) -> bool:
        """Free an owned deleting slot after storage cleanup, including failed uploads."""
        get_document_namespace(user_id)
        result = await self.session.execute(
            delete(Document)
            .where(
                Document.id == str(UUID(document_id)),
                Document.user_id == user_id,
                Document.status == "deleting",
            )
            .returning(Document.id)
        )
        return result.scalar_one_or_none() is not None
