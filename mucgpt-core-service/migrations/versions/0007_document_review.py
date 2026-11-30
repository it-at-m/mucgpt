"""Add pending document review lifecycle."""

from alembic import op

revision = "0007_document_review"
down_revision = "0006_guardrail_occurrences"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE documents ADD COLUMN IF NOT EXISTS review_state json")
    op.execute(
        "ALTER TABLE documents ADD COLUMN IF NOT EXISTS retired_storage_keys json"
    )
    op.execute("ALTER TABLE documents DROP CONSTRAINT IF EXISTS ck_documents_status")
    op.execute(
        "ALTER TABLE documents ADD CONSTRAINT ck_documents_status CHECK "
        "(status IN ('processing', 'pending_review', 'ready', 'deleting'))"
    )


def downgrade() -> None:
    raise RuntimeError("Document review state cannot be safely downgraded")
