"""Index live chats for bounded retention candidate scans."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011_chat_retention_index"
down_revision: str | None = "0010_chat_retention_activity"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

INDEX_NAME = "ix_chats_retention_activity_live"


def upgrade() -> None:
    # The index supports both the retention cutoff and its keyset cursor without
    # blocking normal chat writes during a potentially large index build.
    with op.get_context().autocommit_block():
        bind = op.get_bind()
        is_valid = bind.execute(
            sa.text(
                "SELECT indisvalid FROM pg_index WHERE indexrelid = to_regclass(:name)"
            ),
            {"name": INDEX_NAME},
        ).scalar_one_or_none()
        if is_valid is False:
            # A failed CREATE INDEX CONCURRENTLY leaves an invalid relation behind;
            # remove it before retrying, since IF NOT EXISTS would otherwise skip it.
            op.execute(f"DROP INDEX CONCURRENTLY {INDEX_NAME}")
        op.execute(
            f"CREATE INDEX CONCURRENTLY IF NOT EXISTS {INDEX_NAME} "
            "ON chats (last_activity_at, conversation_id) "
            "WHERE deleted_at IS NULL"
        )


def downgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute(f"DROP INDEX CONCURRENTLY IF EXISTS {INDEX_NAME}")
