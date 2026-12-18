from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient
from langchain_core.tools import StructuredTool
from mcp.types import Tool as MCPTool

from agent.tools import tool_metadata
from agent.tools.mcp import CachedMCPTool, McpLoader
from backend import api_app
from config.settings import MCPConfig, MCPSourceConfig, MCPTransport
from core.auth import authenticate_user
from core.auth_models import AuthenticationResult

headers = {
    "Authorization": "Bearer dummy_access_token",
}


@pytest.mark.integration
def test_tools_list(test_client: TestClient):
    """Test the /v1/tools endpoint returns tool metadata."""
    response = test_client.get("/v1/tools", headers=headers)
    assert response.status_code == 200
    data = response.json()
    assert "tools" in data
    assert isinstance(data["tools"], list)
    assert data["tools"]
    assert all(
        "name" in tool and "description" in tool and "mcp_group" in tool
        for tool in data["tools"]
    )


@pytest.mark.integration
def test_tools_list_includes_loaded_mcp_tool(
    test_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    loader = AsyncMock(
        return_value=[
            SimpleNamespace(
                name="documents__search",
                description="Search approved documents",
                metadata={"mcp_source": "documents", "mcp_group": "knowledge"},
            )
        ]
    )
    monkeypatch.setattr(tool_metadata.McpLoader, "load_mcp_tools", loader)

    response = test_client.get(
        "/v1/tools?lang=english&force_reload=true", headers=headers
    )

    assert response.status_code == 200
    documents_tool = next(
        tool for tool in response.json()["tools"] if tool["id"] == "documents__search"
    )
    assert documents_tool == {
        "id": "documents__search",
        "name": "documents__search",
        "description": "Search approved documents",
        "mcp_source": "documents",
        "mcp_scope": "knowledge",
        "mcp_group": "knowledge",
    }
    assert loader.await_args is not None
    assert loader.await_args.kwargs["force_reload"] is True


@pytest.mark.integration
def test_tools_list_obeys_source_allowlist_on_cached_tools(
    test_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    source = MCPSourceConfig(
        url="http://mcp.example/sse",
        transport=MCPTransport.SSE,
        allowed_tools=["permitted"],
    )
    monkeypatch.setattr(
        McpLoader,
        "_mcp_settings",
        MCPConfig(sources={"documents": source}),
    )
    monkeypatch.setattr(
        "agent.tools.mcp.RedisCache.get_object",
        AsyncMock(
            return_value={
                "documents": [
                    CachedMCPTool(
                        tool=MCPTool(name="permitted", input_schema={"type": "object"}),
                        server_info=None,
                    ),
                    CachedMCPTool(
                        tool=MCPTool(name="denied", input_schema={"type": "object"}),
                        server_info=None,
                    ),
                ]
            }
        ),
    )
    monkeypatch.setattr(McpLoader, "_build_connection", lambda *_args: object())

    async def wrap_tool(raw_tool: MCPTool, _client: object) -> StructuredTool:
        return StructuredTool(
            name=raw_tool.name,
            description=raw_tool.description or "",
            args_schema={"type": "object", "properties": {}},
            coroutine=AsyncMock(),
        )

    monkeypatch.setattr("agent.tools.mcp.as_langchain_tool", wrap_tool)

    response = test_client.get("/v1/tools", headers=headers)

    assert response.status_code == 200
    mcp_tool_ids = {
        tool["id"] for tool in response.json()["tools"] if tool["mcp_source"]
    }
    assert mcp_tool_ids == {"permitted"}


@pytest.mark.integration
def test_admin_mcp_inventory_requires_admin(test_client: TestClient) -> None:
    response = test_client.get("/v1/admin/mcp/sources", headers=headers)

    assert response.status_code == 403


@pytest.mark.integration
def test_admin_mcp_inventory_requires_authentication(test_client: TestClient) -> None:
    api_app.dependency_overrides.pop(authenticate_user)

    response = test_client.get("/v1/admin/mcp/sources")

    assert response.status_code == 422


@pytest.mark.integration
def test_admin_mcp_inventory_includes_disallowed_tools(
    test_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    admin = AuthenticationResult(
        token="admin-token",
        user_id="admin-user",
        department="IT",
        roles=["mucgpt-admin"],
        is_admin=True,
    )
    api_app.dependency_overrides[authenticate_user] = lambda: admin
    source = MCPSourceConfig(
        url="http://mcp.example/sse",
        transport=MCPTransport.SSE,
        allowed_tools=["permitted", "missing"],
    )
    monkeypatch.setattr(
        McpLoader,
        "_mcp_settings",
        MCPConfig(sources={"documents": source}),
    )
    monkeypatch.setattr(
        McpLoader,
        "load_admin_raw_tools",
        AsyncMock(
            return_value={
                "documents": [
                    CachedMCPTool(
                        tool=MCPTool(
                            name="permitted",
                            description="Allowed description",
                            input_schema={"type": "object"},
                        ),
                        server_info={"name": "Documents MCP"},
                    ),
                    CachedMCPTool(
                        tool=MCPTool(
                            name="disabled",
                            description="Excluded description",
                            input_schema={"type": "object"},
                        ),
                        server_info={"name": "Documents MCP"},
                    ),
                ]
            }
        ),
    )
    monkeypatch.setattr(
        McpLoader,
        "load_mcp_tools",
        AsyncMock(
            return_value=[
                SimpleNamespace(
                    name="permitted",
                    description="Allowed description",
                    metadata={"mcp_source": "documents"},
                )
            ]
        ),
    )

    response = test_client.get("/v1/admin/mcp/sources", headers=headers)

    assert response.status_code == 200
    assert response.json() == {
        "sources": [
            {
                "id": "documents",
                "display_name": "Documents MCP",
                "discovery_status": "available",
                "allowlist_configured": True,
                "tools": [
                    {
                        "name": "permitted",
                        "description": "Allowed description",
                        "permitted": True,
                    },
                    {
                        "name": "disabled",
                        "description": "Excluded description",
                        "permitted": False,
                    },
                ],
                "missing_allowed_tools": ["missing"],
            }
        ]
    }

    user_response = test_client.get("/v1/tools", headers=headers)
    assert user_response.status_code == 200
    assert "disabled" not in {tool["id"] for tool in user_response.json()["tools"]}


@pytest.mark.integration
def test_admin_mcp_inventory_distinguishes_empty_from_unavailable(
    test_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    admin = AuthenticationResult(
        token="admin-token",
        user_id="admin-user",
        department="IT",
        is_admin=True,
    )
    api_app.dependency_overrides[authenticate_user] = lambda: admin
    source = MCPSourceConfig(
        url="http://mcp.example/sse",
        transport=MCPTransport.SSE,
        allowed_tools=["not-discovered"],
    )
    monkeypatch.setattr(
        McpLoader,
        "_mcp_settings",
        MCPConfig(sources={"empty": source, "unavailable": source}),
    )
    monkeypatch.setattr(
        McpLoader,
        "load_admin_raw_tools",
        AsyncMock(return_value={"empty": []}),
    )

    response = test_client.get("/v1/admin/mcp/sources", headers=headers)

    assert response.status_code == 200
    assert response.json()["sources"] == [
        {
            "id": "empty",
            "display_name": None,
            "discovery_status": "available",
            "allowlist_configured": True,
            "tools": [],
            "missing_allowed_tools": ["not-discovered"],
        },
        {
            "id": "unavailable",
            "display_name": None,
            "discovery_status": "unavailable",
            "allowlist_configured": True,
            "tools": [],
            "missing_allowed_tools": None,
        },
    ]
