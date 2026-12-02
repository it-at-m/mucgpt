"""Persist conversation favorites on the server."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0008_chat_favorites"
down_revision: str | None = "0007_chat_image_decisions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    columns = {
        column["name"] for column in sa.inspect(op.get_bind()).get_columns("chats")
    }
    if "favorite" not in columns:
        op.add_column(
            "chats",
            sa.Column(
                "favorite",
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            ),
        )


def downgrade() -> None:
    columns = {
        column["name"] for column in sa.inspect(op.get_bind()).get_columns("chats")
    }
    if "favorite" in columns:
        op.drop_column("chats", "favorite")
