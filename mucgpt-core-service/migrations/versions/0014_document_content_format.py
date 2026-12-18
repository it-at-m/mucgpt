"""Record the format of newly extracted document bodies."""

import sqlalchemy as sa
from alembic import op

revision = "0014_document_content_format"
down_revision = "0013_doc_source_dim_refs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Existing bodies may already contain Markdown; do not guess their format.
    op.add_column("documents", sa.Column("content_format", sa.String(), nullable=True))


def downgrade() -> None:
    raise RuntimeError("Document content formats cannot be safely downgraded")
