from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from database.database_models import MCPToolPolicy


class MCPPolicyRepository:
    """Persistence operations for deployment-wide MCP tool policies.

    The caller owns the transaction. A missing row means no policy, while a row
    with an empty ``allowed_tools`` list is an explicit deny-all selection.
    """

    def __init__(self, session: AsyncSession):
        self.session = session

    async def get_policy(self, source_id: str) -> MCPToolPolicy | None:
        result = await self.session.execute(
            select(MCPToolPolicy).where(MCPToolPolicy.source_id == source_id)
        )
        policy = result.scalar_one_or_none()
        if policy is not None:
            _validate_allowed_tools(policy.allowed_tools)
        return policy

    async def get_policies(self, source_ids: list[str]) -> dict[str, MCPToolPolicy]:
        """Read saved policies for configured sources in one query."""
        if not source_ids:
            return {}
        result = await self.session.execute(
            select(MCPToolPolicy).where(MCPToolPolicy.source_id.in_(source_ids))
        )
        policies = {policy.source_id: policy for policy in result.scalars().all()}
        for policy in policies.values():
            _validate_allowed_tools(policy.allowed_tools)
        return policies

    async def set_policy(
        self, source_id: str, allowed_tools: list[str], updated_by: str
    ) -> bool:
        """Replace a policy and return whether its stored value changed."""
        _validate_allowed_tools(allowed_tools)
        if not isinstance(updated_by, str) or not updated_by.strip():
            raise ValueError("updated_by must not be empty")
        allowed_tools = sorted(set(allowed_tools))

        statement = insert(MCPToolPolicy).values(
            source_id=source_id,
            allowed_tools=allowed_tools,
            updated_by=updated_by,
        )
        statement = statement.on_conflict_do_update(
            index_elements=[MCPToolPolicy.source_id],
            set_={
                "allowed_tools": statement.excluded.allowed_tools,
                "updated_at": func.now(),
                "updated_by": statement.excluded.updated_by,
            },
            where=MCPToolPolicy.allowed_tools.is_distinct_from(
                statement.excluded.allowed_tools
            ),
        )
        result = await self.session.scalars(
            statement.returning(MCPToolPolicy),
            execution_options={"populate_existing": True},
        )
        return result.one_or_none() is not None


def _validate_allowed_tools(value: object) -> None:
    """Reject corrupt or malformed policy values instead of treating them as absent."""
    if not isinstance(value, list) or any(
        not isinstance(name, str)
        or not name
        or name != name.strip()
        or not name.isprintable()
        for name in value
    ):
        raise ValueError("MCP policy allowed_tools must be a list of tool names")
