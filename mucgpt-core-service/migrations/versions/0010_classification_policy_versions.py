"""Persist shared, versioned classification policy snapshots."""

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
        sa.Column("generation", sa.Integer(), nullable=False, unique=True),
        sa.Column("fingerprint", sa.String(length=64), nullable=False),
        sa.Column("policy", sa.JSON(), nullable=False),
        sa.Column("impact", sa.JSON(), nullable=False),
        sa.Column("impact_from_generation", sa.Integer(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.create_table(
        "active_classification_policy",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "version_id",
            sa.Integer(),
            sa.ForeignKey("classification_policy_versions.id"),
            nullable=False,
        ),
        sa.CheckConstraint("id = 1", name="ck_active_classification_policy_singleton"),
    )


def downgrade() -> None:
    raise RuntimeError("Classification policy history cannot be safely downgraded")
