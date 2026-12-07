"""Persist immutable, content-addressed classification catalog snapshots."""

import sqlalchemy as sa
from alembic import op

revision = "0010_class_policy"
down_revision = "0009_chat_favorites"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "classification_policy_versions",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("fingerprint", sa.String(length=64), nullable=False),
        sa.Column("policy", sa.JSON(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.UniqueConstraint(
            "fingerprint", name="uq_classification_policy_versions_fingerprint"
        ),
    )


def downgrade() -> None:
    raise RuntimeError("Classification policy history cannot be safely downgraded")
