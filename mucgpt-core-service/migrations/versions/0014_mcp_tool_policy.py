"""Persist deployment-wide administrator MCP tool selections."""

from collections.abc import Sequence

from alembic import op

revision: str = "0014_mcp_tool_policy"
down_revision: str | None = "0013_doc_source_dim_refs"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS mcp_tool_policies (
            source_id varchar NOT NULL PRIMARY KEY,
            allowed_tools jsonb NOT NULL,
            updated_at timestamp with time zone NOT NULL DEFAULT now(),
            updated_by varchar NOT NULL,
            CONSTRAINT ck_mcp_tool_policies_allowed_tools_array
                CHECK (jsonb_typeof(allowed_tools) = 'array')
        )
        """
    )


def downgrade() -> None:
    raise RuntimeError(
        "MCP tool policies cannot be safely downgraded because this would "
        "discard administrator selections"
    )
