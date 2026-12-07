"""Add source and published document classification IDs."""

from alembic import op

revision = "0010_document_classifications"
down_revision = "0009_chat_favorites"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE documents ADD COLUMN IF NOT EXISTS "
        "source_confidentiality_level_id varchar"
    )
    op.execute(
        "ALTER TABLE documents ADD COLUMN IF NOT EXISTS "
        "source_personal_data_level_id varchar"
    )
    op.execute(
        "ALTER TABLE documents ADD COLUMN IF NOT EXISTS confidentiality_level_id varchar"
    )
    op.execute(
        "ALTER TABLE documents ADD COLUMN IF NOT EXISTS personal_data_level_id varchar"
    )


def downgrade() -> None:
    raise RuntimeError("Document classifications cannot be safely downgraded")
