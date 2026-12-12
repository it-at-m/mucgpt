"""Record the source classification snapshot of each dimension separately."""

import sqlalchemy as sa
from alembic import op

revision = "0013_doc_source_dim_refs"
down_revision = "0012_doc_policy_refs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "documents",
        sa.Column(
            "source_confidentiality_policy_version_id",
            sa.Integer(),
            sa.ForeignKey("classification_policy_versions.id"),
            nullable=True,
        ),
    )
    op.add_column(
        "documents",
        sa.Column(
            "source_personal_data_policy_version_id",
            sa.Integer(),
            sa.ForeignKey("classification_policy_versions.id"),
            nullable=True,
        ),
    )
    # Before this revision one snapshot interpreted both source dimensions.
    op.execute(
        "UPDATE documents SET "
        "source_confidentiality_policy_version_id = source_policy_version_id "
        "WHERE source_confidentiality_level_id IS NOT NULL"
    )
    op.execute(
        "UPDATE documents SET "
        "source_personal_data_policy_version_id = source_policy_version_id "
        "WHERE source_personal_data_level_id IS NOT NULL"
    )


def downgrade() -> None:
    raise RuntimeError("Document policy references cannot be safely downgraded")
