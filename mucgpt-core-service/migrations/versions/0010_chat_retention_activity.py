"""Track retention activity independently of conversation history ordering."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010_chat_retention_activity"
down_revision: str | None = "0009_chat_favorites"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("chats", sa.Column("last_activity_at", sa.DateTime(timezone=True)))
    op.execute(
        "UPDATE chats SET last_activity_at = GREATEST(updated_at, "
        "COALESCE((SELECT updated_at FROM canvas_documents "
        "WHERE canvas_documents.conversation_id = chats.conversation_id), updated_at))"
    )
    op.alter_column(
        "chats", "last_activity_at", nullable=False, server_default=sa.text("now()")
    )


def downgrade() -> None:
    op.drop_column("chats", "last_activity_at")
