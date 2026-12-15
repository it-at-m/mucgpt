"""Merge MCP and document migration heads

Revision ID: b01984057e9a
Revises: 0010_mcp_tool_policy, 0013_doc_source_dim_refs
Create Date: 2026-12-15 12:36:40.424680

"""

from collections.abc import Sequence

# revision identifiers, used by Alembic.
revision: str = "b01984057e9a"
down_revision: str | Sequence[str] | None = (
    "0010_mcp_tool_policy",
    "0013_doc_source_dim_refs",
)
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
