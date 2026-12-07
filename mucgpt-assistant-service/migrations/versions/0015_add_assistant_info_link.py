"""Add optional assistant info link

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-07 00:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0015"
down_revision: str | None = "0014"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "assistant_versions",
        sa.Column("info_link", sa.String(2048), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("assistant_versions", "info_link")
