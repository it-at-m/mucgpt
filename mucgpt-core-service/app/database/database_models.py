from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    """Base class for core service database models."""


class Chat(Base):
    """Ownership and metadata for a LangGraph conversation."""

    __tablename__ = "chats"
    __table_args__ = (
        Index(
            "ix_chats_user_id_live",
            "user_id",
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )

    conversation_id: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(String, nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    assistant_id: Mapped[str | None] = mapped_column(String, nullable=True)
    document_ids: Mapped[list[str]] = mapped_column(
        JSON, nullable=False, default=list, server_default="[]"
    )
    document_names: Mapped[dict[str, str]] = mapped_column(
        JSON, nullable=False, default=dict, server_default="{}"
    )
    # Image URLs the user explicitly approved for rendering in this chat.
    approved_images: Mapped[list[str]] = mapped_column(
        JSON, nullable=False, default=list, server_default="[]"
    )
    # Image URLs the user declined to render; they stay broken down to text.
    rejected_images: Mapped[list[str]] = mapped_column(
        JSON, nullable=False, default=list, server_default="[]"
    )
    favorite: Mapped[bool] = mapped_column(
        nullable=False, default=False, server_default="false"
    )
    chat_title: Mapped[str] = mapped_column(
        String, nullable=False, server_default="New Chat"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    # Retention activity is separate from the timestamp used to sort history.
    last_activity_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class CanvasDocument(Base):
    """Canvas document per conversation: markdown content plus client-owned
    revision rings."""

    __tablename__ = "canvas_documents"

    conversation_id: Mapped[str] = mapped_column(String, primary_key=True)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    # JSONB on Postgres; the JSON variant keeps create_all runnable under SQLite in tests.
    revisions: Mapped[dict | None] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class MCPToolPolicy(Base):
    """Deployment-wide administrator selection for one configured MCP source."""

    __tablename__ = "mcp_tool_policies"

    source_id: Mapped[str] = mapped_column(String, primary_key=True)
    # Match the existing JSON/JSONB portability used by canvas revisions.
    allowed_tools: Mapped[list[str]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_by: Mapped[str] = mapped_column(String, nullable=False)


class Document(Base):
    """Owned catalog metadata; extracted bodies live in the filesystem store.

    Every row occupies one of ten slots, including processing and deleting rows.
    Capacity is released only by removing the row after storage cleanup.
    """

    __tablename__ = "documents"
    __table_args__ = (
        UniqueConstraint("user_id", "slot", name="uq_documents_user_slot"),
        CheckConstraint("slot >= 0 AND slot < 10", name="ck_documents_slot"),
        CheckConstraint(
            "status IN ('processing', 'pending_review', 'ready', 'deleting')",
            name="ck_documents_status",
        ),
        CheckConstraint("original_size >= 0", name="ck_documents_original_size"),
        CheckConstraint(
            "status != 'ready' OR (text_length IS NOT NULL AND text_length > 0 "
            "AND preview IS NOT NULL AND preview_kind IS NOT NULL "
            "AND preview_kind = 'initial_excerpt')",
            name="ck_documents_ready_metadata",
        ),
    )

    id: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(String, nullable=False)
    slot: Mapped[int] = mapped_column(Integer, nullable=False)
    filename: Mapped[str] = mapped_column(String, nullable=False)
    mime_type: Mapped[str] = mapped_column(String, nullable=False)
    original_size: Mapped[int] = mapped_column(Integer, nullable=False)
    text_length: Mapped[int | None] = mapped_column(Integer, nullable=True)
    preview: Mapped[str | None] = mapped_column(String, nullable=True)
    preview_kind: Mapped[str | None] = mapped_column(String, nullable=True)
    storage_key: Mapped[str] = mapped_column(String, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False)
    source_confidentiality_level_id: Mapped[str | None] = mapped_column(
        String, nullable=True
    )
    source_personal_data_level_id: Mapped[str | None] = mapped_column(
        String, nullable=True
    )
    source_policy_version_id: Mapped[int | None] = mapped_column(
        ForeignKey("classification_policy_versions.id"), nullable=True
    )
    # Each source dimension keeps the snapshot that gave its level meaning.
    # ``source_policy_version_id`` stays as the shared snapshot for rows written
    # before the split and as a compatibility field.
    source_confidentiality_policy_version_id: Mapped[int | None] = mapped_column(
        ForeignKey("classification_policy_versions.id"), nullable=True
    )
    source_personal_data_policy_version_id: Mapped[int | None] = mapped_column(
        ForeignKey("classification_policy_versions.id"), nullable=True
    )
    confidentiality_level_id: Mapped[str | None] = mapped_column(String, nullable=True)
    personal_data_level_id: Mapped[str | None] = mapped_column(String, nullable=True)
    final_policy_version_id: Mapped[int | None] = mapped_column(
        ForeignKey("classification_policy_versions.id"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    # Guardrail-specific, value-free scan metadata. NULL means no guardrail has
    # scanned this text; each guardrail owns its nested schema.
    guardrails: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    # Pending-review state contains only offsets, hashes, storage keys and (for
    # manual reviews) the previous ready metadata. Extracted text stays in the
    # document store, never in this catalog column.
    review_state: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    retired_storage_keys: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)


class ClassificationPolicyVersion(Base):
    """Immutable snapshot of a deployment classification catalog.

    Keyed by the catalog's meaning (level ids, ranks and ``supported`` flags),
    so presentation-only edits reuse the existing snapshot.
    """

    __tablename__ = "classification_policy_versions"
    __table_args__ = (
        UniqueConstraint(
            "fingerprint", name="uq_classification_policy_versions_fingerprint"
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    policy: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
