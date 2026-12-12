"""Attach document classifications to immutable policy history."""

import sqlalchemy as sa
from alembic import op

revision = "0012_doc_policy_refs"
down_revision = "0011_doc_classifications"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "documents",
        sa.Column(
            "source_policy_version_id",
            sa.Integer(),
            sa.ForeignKey("classification_policy_versions.id"),
            nullable=True,
        ),
    )
    op.add_column(
        "documents",
        sa.Column(
            "final_policy_version_id",
            sa.Integer(),
            sa.ForeignKey("classification_policy_versions.id"),
            nullable=True,
        ),
    )


def downgrade() -> None:
    raise RuntimeError("Document policy references cannot be safely downgraded")
