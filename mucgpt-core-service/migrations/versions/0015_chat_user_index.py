"""Index live chats by owner so listing a history avoids a full table scan."""

from collections.abc import Sequence

from alembic import op

revision: str = "0015_chat_user_index"
down_revision: str | None = "0014_mcp_tool_policy"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.get_context().autocommit_block():
        # An interrupted concurrent build leaves an invalid index behind, which
        # CREATE INDEX IF NOT EXISTS would silently keep on the next run.
        op.execute("DROP INDEX CONCURRENTLY IF EXISTS ix_chats_user_id_live")
        op.execute(
            "CREATE INDEX CONCURRENTLY ix_chats_user_id_live "
            "ON chats (user_id) WHERE deleted_at IS NULL"
        )


def downgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("DROP INDEX CONCURRENTLY IF EXISTS ix_chats_user_id_live")
