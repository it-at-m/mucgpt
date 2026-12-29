from unittest.mock import AsyncMock

import pytest

from core.auth_models import AuthenticationResult
from core.persistance_helpers import PersistanceHelpers
from mcp_service.admin import list_admin_mcp_inventory
from mcp_service.config import MCPConfig, MCPSourceConfig, MCPTransport
from mcp_service.policy_repository import MCPPolicyRepository


class _AsyncSessionContext:
    async def __aenter__(self) -> object:
        return object()

    async def __aexit__(self, *_args: object) -> None:
        return None


@pytest.mark.unit
@pytest.mark.asyncio
async def test_admin_inventory_propagates_policy_read_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    source = MCPSourceConfig(url="http://mcp.example/sse", transport=MCPTransport.SSE)
    monkeypatch.setattr(
        "mcp_service.admin.get_mcp_settings",
        lambda: MCPConfig(sources={"documents": source}),
    )
    monkeypatch.setattr(
        "mcp_service.admin.discover_raw_tools",
        AsyncMock(return_value={"documents": []}),
    )
    monkeypatch.setattr(
        PersistanceHelpers,
        "_get_session_factory",
        lambda: lambda: _AsyncSessionContext(),
    )
    get_policies = AsyncMock(side_effect=RuntimeError("database unavailable"))
    monkeypatch.setattr(MCPPolicyRepository, "get_policies", get_policies)
    user = AuthenticationResult(
        token="admin-token", user_id="admin-user", department="IT", is_admin=True
    )

    with pytest.raises(RuntimeError, match="database unavailable"):
        await list_admin_mcp_inventory(user)

    get_policies.assert_awaited_once_with(["documents"])
