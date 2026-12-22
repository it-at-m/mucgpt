from typing import cast
from unittest.mock import AsyncMock, Mock

import pytest
from sqlalchemy.dialects import postgresql

from database.database_models import MCPToolPolicy
from database.mcp_policy_repo import MCPPolicyRepository as LegacyMCPPolicyRepository
from mcp_service.policy_repository import MCPPolicyRepository


def test_policy_repository_remains_available_from_legacy_module() -> None:
    assert LegacyMCPPolicyRepository is MCPPolicyRepository


@pytest.mark.unit
@pytest.mark.asyncio
async def test_get_policy_preserves_absent_and_explicit_empty_states() -> None:
    session = AsyncMock()
    repository = MCPPolicyRepository(session)

    session.execute.return_value = Mock(scalar_one_or_none=Mock(return_value=None))
    assert await repository.get_policy("source") is None

    policy = MCPToolPolicy(source_id="source", allowed_tools=[], updated_by="admin")
    session.execute.return_value = Mock(scalar_one_or_none=Mock(return_value=policy))
    assert await repository.get_policy("source") is policy
    assert policy.allowed_tools == []


@pytest.mark.unit
@pytest.mark.asyncio
async def test_get_policy_rejects_corrupt_stored_tool_selection() -> None:
    session = AsyncMock()
    repository = MCPPolicyRepository(session)
    policy = MCPToolPolicy(
        source_id="source", allowed_tools=["valid", 1], updated_by="admin"
    )
    session.execute.return_value = Mock(scalar_one_or_none=Mock(return_value=policy))

    with pytest.raises(ValueError, match="list of tool names"):
        await repository.get_policy("source")


@pytest.mark.unit
@pytest.mark.asyncio
async def test_set_policy_upserts_complete_selection_and_attribution() -> None:
    session = AsyncMock()
    repository = MCPPolicyRepository(session)
    session.scalars.return_value = Mock(
        one_or_none=Mock(return_value=Mock(source_id="source"))
    )

    changed = await repository.set_policy("source", ["search", "read"], "admin-1")

    statement = session.scalars.await_args.args[0]
    sql = str(statement.compile(dialect=postgresql.dialect()))
    assert "ON CONFLICT (source_id) DO UPDATE" in sql
    assert "allowed_tools = excluded.allowed_tools" in sql
    assert "updated_at = now()" in sql
    assert "updated_by = excluded.updated_by" in sql
    assert "IS DISTINCT FROM" in sql
    assert "RETURNING mcp_tool_policies.source_id" in sql
    assert session.scalars.await_args.kwargs["execution_options"] == {
        "populate_existing": True
    }
    assert statement.compile(dialect=postgresql.dialect()).params["allowed_tools"] == [
        "read",
        "search",
    ]
    assert changed is True


@pytest.mark.unit
@pytest.mark.asyncio
async def test_set_policy_reports_identical_selection_as_unchanged() -> None:
    session = AsyncMock()
    session.scalars.return_value = Mock(one_or_none=Mock(return_value=None))

    changed = await MCPPolicyRepository(session).set_policy("source", [], "admin")

    assert changed is False
    session.scalars.return_value.one_or_none.assert_called_once_with()


@pytest.mark.unit
@pytest.mark.asyncio
@pytest.mark.parametrize("allowed_tools", [["search", 1], "search", None])
async def test_set_policy_rejects_invalid_selection_without_database_write(
    allowed_tools: object,
) -> None:
    session = AsyncMock()
    repository = MCPPolicyRepository(session)

    with pytest.raises(ValueError, match="list of tool names"):
        await repository.set_policy("source", cast(list[str], allowed_tools), "admin")

    session.scalars.assert_not_awaited()


@pytest.mark.unit
@pytest.mark.asyncio
async def test_set_policy_rejects_missing_attribution_without_database_write() -> None:
    session = AsyncMock()
    repository = MCPPolicyRepository(session)

    with pytest.raises(ValueError, match="updated_by"):
        await repository.set_policy("source", [], " ")

    session.scalars.assert_not_awaited()


@pytest.mark.unit
@pytest.mark.asyncio
async def test_repository_does_not_swallow_database_read_failures() -> None:
    session = AsyncMock()
    session.execute.side_effect = RuntimeError("database unavailable")
    repository = MCPPolicyRepository(session)

    with pytest.raises(RuntimeError, match="database unavailable"):
        await repository.get_policy("source")


@pytest.mark.unit
@pytest.mark.asyncio
async def test_get_policies_reads_only_configured_sources_and_validates_rows() -> None:
    session = AsyncMock()
    policy = MCPToolPolicy(source_id="source", allowed_tools=["search"], updated_by="a")
    session.execute.return_value = Mock(
        scalars=Mock(return_value=Mock(all=Mock(return_value=[policy])))
    )

    policies = await MCPPolicyRepository(session).get_policies(["source"])

    assert policies == {"source": policy}
    assert "mcp_tool_policies.source_id IN" in str(
        session.execute.await_args.args[0].compile(dialect=postgresql.dialect())
    )


@pytest.mark.unit
@pytest.mark.asyncio
async def test_get_policies_avoids_query_for_empty_source_list() -> None:
    session = AsyncMock()

    assert await MCPPolicyRepository(session).get_policies([]) == {}
    session.execute.assert_not_awaited()
