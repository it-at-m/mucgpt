from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient
from langchain_core.tools import StructuredTool
from mcp.types import Tool as MCPTool

from agent.tools import tool_metadata
from backend import api_app
from core.auth import authenticate_user
from core.auth_models import AuthenticationResult
from core.persistance_helpers import PersistanceHelpers
from database.database_models import MCPToolPolicy
from mcp_service.config import (
    MCPConfig,
    MCPSourceConfig,
    MCPToolOverride,
    MCPTransport,
)
from mcp_service.discovery import McpToolsRefreshUnavailableError
from mcp_service.models import CachedMCPTool
from mcp_service.policy_repository import MCPPolicyRepository

headers = {
    "Authorization": "Bearer dummy_access_token",
}


class _AsyncContext:
    def __init__(self, value: object):
        self.value = value

    async def __aenter__(self) -> object:
        return self.value

    async def __aexit__(self, *_args: object) -> None:
        return None


class _PolicySessionFactory:
    def __init__(self) -> None:
        self.session_calls = 0
        self.begin_calls = 0

    def __call__(self) -> _AsyncContext:
        self.session_calls += 1
        return _AsyncContext(object())

    def begin(self) -> _AsyncContext:
        self.begin_calls += 1
        return _AsyncContext(object())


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
    monkeypatch.setattr(tool_metadata, "get_mcp_tools", loader)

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
        "mcp_service.tools.get_mcp_settings",
        lambda: MCPConfig(sources={"documents": source}),
    )
    monkeypatch.setattr(
        "mcp_service.tools.load_admin_policy_names", AsyncMock(return_value={})
    )
    monkeypatch.setattr(
        "mcp_service.tools.discover_raw_tools",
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
    monkeypatch.setattr(
        "mcp_service.tools.build_mcp_connection", lambda *_args: object()
    )

    async def wrap_tool(raw_tool: MCPTool, _client: object) -> StructuredTool:
        return StructuredTool(
            name=raw_tool.name,
            description=raw_tool.description or "",
            args_schema={"type": "object", "properties": {}},
            coroutine=AsyncMock(),
        )

    monkeypatch.setattr("mcp_service.tools.as_langchain_tool", wrap_tool)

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
        "mcp_service.admin.get_mcp_settings",
        lambda: MCPConfig(sources={"documents": source}),
    )
    monkeypatch.setattr(
        "mcp_service.admin.discover_raw_tools",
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
    factory = _PolicySessionFactory()
    monkeypatch.setattr(PersistanceHelpers, "_get_session_factory", lambda: factory)
    monkeypatch.setattr(MCPPolicyRepository, "get_policies", AsyncMock(return_value={}))
    monkeypatch.setattr(
        tool_metadata,
        "get_mcp_tools",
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
                "group": "documents",
                "display_name": "Documents MCP",
                "discovery_status": "available",
                "allowlist_configured": True,
                "admin_policy_configured": False,
                "admin_allowed_tools": None,
                "policy_updated_at": None,
                "policy_updated_by": None,
                "tools": [
                    {
                        "name": "permitted",
                        "group": "documents",
                        "description": "Allowed description",
                        "permitted": True,
                        "deployment_permitted": True,
                        "admin_permitted": True,
                    },
                    {
                        "name": "disabled",
                        "group": "documents",
                        "description": "Excluded description",
                        "permitted": False,
                        "deployment_permitted": False,
                        "admin_permitted": True,
                    },
                ],
                "missing_allowed_tools": ["missing"],
                "missing_admin_allowed_tools": None,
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
        "mcp_service.admin.get_mcp_settings",
        lambda: MCPConfig(sources={"empty": source, "unavailable": source}),
    )
    monkeypatch.setattr(
        "mcp_service.admin.discover_raw_tools",
        AsyncMock(return_value={"empty": []}),
    )
    monkeypatch.setattr(
        PersistanceHelpers, "_get_session_factory", lambda: _PolicySessionFactory()
    )
    monkeypatch.setattr(MCPPolicyRepository, "get_policies", AsyncMock(return_value={}))

    response = test_client.get("/v1/admin/mcp/sources", headers=headers)

    assert response.status_code == 200
    assert response.json()["sources"] == [
        {
            "id": "empty",
            "group": "empty",
            "display_name": None,
            "discovery_status": "available",
            "allowlist_configured": True,
            "admin_policy_configured": False,
            "admin_allowed_tools": None,
            "policy_updated_at": None,
            "policy_updated_by": None,
            "tools": [],
            "missing_allowed_tools": ["not-discovered"],
            "missing_admin_allowed_tools": None,
        },
        {
            "id": "unavailable",
            "group": "unavailable",
            "display_name": None,
            "discovery_status": "unavailable",
            "allowlist_configured": True,
            "admin_policy_configured": False,
            "admin_allowed_tools": None,
            "policy_updated_at": None,
            "policy_updated_by": None,
            "tools": [],
            "missing_allowed_tools": None,
            "missing_admin_allowed_tools": None,
        },
    ]


@pytest.mark.integration
def test_admin_mcp_policy_put_replaces_selection_and_deduplicates(
    test_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    admin = AuthenticationResult(
        token="admin-token",
        user_id="admin-user",
        department="IT",
        is_admin=True,
    )
    api_app.dependency_overrides[authenticate_user] = lambda: admin
    source = MCPSourceConfig(url="http://mcp.example/sse", transport=MCPTransport.SSE)
    monkeypatch.setattr(
        "mcp_service.admin.get_mcp_settings",
        lambda: MCPConfig(sources={"documents": source}),
    )
    factory = _PolicySessionFactory()
    monkeypatch.setattr(PersistanceHelpers, "_get_session_factory", lambda: factory)
    set_policy = AsyncMock(return_value=True)
    monkeypatch.setattr(MCPPolicyRepository, "set_policy", set_policy)

    response = test_client.put(
        "/v1/admin/mcp/sources/documents/tools",
        headers=headers,
        json={"allowed_tools": ["web_url_read", "searxng_web_search", "web_url_read"]},
    )

    assert response.status_code == 204
    set_policy.assert_awaited_once_with(
        "documents", ["searxng_web_search", "web_url_read"], "admin-user"
    )
    assert factory.begin_calls == 1
    assert factory.session_calls == 0


@pytest.mark.integration
def test_admin_mcp_policy_put_accepts_source_ids_with_slashes(
    test_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    admin = AuthenticationResult(
        token="admin-token",
        user_id="admin-user",
        department="IT",
        is_admin=True,
    )
    api_app.dependency_overrides[authenticate_user] = lambda: admin
    source = MCPSourceConfig(url="http://mcp.example/sse", transport=MCPTransport.SSE)
    monkeypatch.setattr(
        "mcp_service.admin.get_mcp_settings",
        lambda: MCPConfig(sources={"department/search": source}),
    )
    monkeypatch.setattr(
        PersistanceHelpers, "_get_session_factory", lambda: _PolicySessionFactory()
    )
    set_policy = AsyncMock(return_value=True)
    monkeypatch.setattr(MCPPolicyRepository, "set_policy", set_policy)

    response = test_client.put(
        "/v1/admin/mcp/sources/department/search/tools",
        headers=headers,
        json={"allowed_tools": []},
    )

    assert response.status_code == 204
    set_policy.assert_awaited_once_with("department/search", [], "admin-user")

    unknown_response = test_client.put(
        "/v1/admin/mcp/sources/department/missing/tools",
        headers=headers,
        json={"allowed_tools": []},
    )

    assert unknown_response.status_code == 404
    set_policy.assert_awaited_once()


@pytest.mark.integration
def test_admin_mcp_policy_put_accepts_empty_selection_and_unknown_names(
    test_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    admin = AuthenticationResult(
        token="admin-token", user_id="admin-user", department="IT", is_admin=True
    )
    api_app.dependency_overrides[authenticate_user] = lambda: admin
    source = MCPSourceConfig(url="http://mcp.example/sse", transport=MCPTransport.SSE)
    monkeypatch.setattr(
        "mcp_service.admin.get_mcp_settings",
        lambda: MCPConfig(sources={"documents": source}),
    )
    monkeypatch.setattr(
        PersistanceHelpers, "_get_session_factory", lambda: _PolicySessionFactory()
    )
    set_policy = AsyncMock(return_value=True)
    monkeypatch.setattr(MCPPolicyRepository, "set_policy", set_policy)

    response = test_client.put(
        "/v1/admin/mcp/sources/documents/tools",
        headers=headers,
        json={"allowed_tools": ["not-in-this-admin-inventory"]},
    )
    empty_response = test_client.put(
        "/v1/admin/mcp/sources/documents/tools",
        headers=headers,
        json={"allowed_tools": []},
    )

    assert response.status_code == empty_response.status_code == 204
    assert set_policy.await_args_list[0].args == (
        "documents",
        ["not-in-this-admin-inventory"],
        "admin-user",
    )
    assert set_policy.await_args_list[1].args == ("documents", [], "admin-user")


@pytest.mark.integration
@pytest.mark.parametrize(
    "allowed_tools",
    [[""], [" padded "], ["control\nname"], ["\t"]],
)
def test_admin_mcp_policy_put_rejects_malformed_tool_names(
    test_client: TestClient,
    allowed_tools: list[str],
) -> None:
    admin = AuthenticationResult(
        token="admin-token", user_id="admin-user", department="IT", is_admin=True
    )
    api_app.dependency_overrides[authenticate_user] = lambda: admin

    response = test_client.put(
        "/v1/admin/mcp/sources/source/tools",
        headers=headers,
        json={"allowed_tools": allowed_tools},
    )

    assert response.status_code == 422


@pytest.mark.integration
def test_admin_mcp_policy_put_rejects_non_admin_and_unknown_source(
    test_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    non_admin_response = test_client.put(
        "/v1/admin/mcp/sources/source/tools",
        headers=headers,
        json={"allowed_tools": []},
    )
    assert non_admin_response.status_code == 403

    api_app.dependency_overrides.pop(authenticate_user)
    unauthenticated_response = test_client.put(
        "/v1/admin/mcp/sources/source/tools",
        json={"allowed_tools": []},
    )
    assert unauthenticated_response.status_code == 422

    admin = AuthenticationResult(
        token="admin-token", user_id="admin-user", department="IT", is_admin=True
    )
    api_app.dependency_overrides[authenticate_user] = lambda: admin
    monkeypatch.setattr(
        "mcp_service.admin.get_mcp_settings", lambda: MCPConfig(sources={})
    )

    unknown_response = test_client.put(
        "/v1/admin/mcp/sources/unknown/tools",
        headers=headers,
        json={"allowed_tools": []},
    )
    assert unknown_response.status_code == 404


@pytest.mark.integration
def test_admin_mcp_policy_put_requires_attributable_admin_identity(
    test_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    admin = AuthenticationResult(
        token="admin-token", user_id="", department="IT", is_admin=True
    )
    api_app.dependency_overrides[authenticate_user] = lambda: admin
    source = MCPSourceConfig(url="http://mcp.example/sse", transport=MCPTransport.SSE)
    monkeypatch.setattr(
        "mcp_service.admin.get_mcp_settings",
        lambda: MCPConfig(sources={"source": source}),
    )

    response = test_client.put(
        "/v1/admin/mcp/sources/source/tools",
        headers=headers,
        json={"allowed_tools": []},
    )

    assert response.status_code == 403


@pytest.mark.integration
def test_admin_mcp_inventory_reports_persisted_and_effective_policy(
    test_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    admin = AuthenticationResult(
        token="admin-token", user_id="admin-user", department="IT", is_admin=True
    )
    api_app.dependency_overrides[authenticate_user] = lambda: admin
    source = MCPSourceConfig(
        url="http://mcp.example/sse",
        transport=MCPTransport.SSE,
        allowed_tools=["deployment-permitted"],
    )
    monkeypatch.setattr(
        "mcp_service.admin.get_mcp_settings",
        lambda: MCPConfig(sources={"documents": source}),
    )
    monkeypatch.setattr(
        "mcp_service.admin.discover_raw_tools",
        AsyncMock(
            return_value={
                "documents": [
                    CachedMCPTool(
                        tool=MCPTool(name="deployment-permitted", input_schema={}),
                        server_info=None,
                    ),
                    CachedMCPTool(
                        tool=MCPTool(name="deployment-blocked", input_schema={}),
                        server_info=None,
                    ),
                ]
            }
        ),
    )
    updated_at = datetime(2026, 12, 14, tzinfo=UTC)
    policy = MCPToolPolicy(
        source_id="documents",
        allowed_tools=["deployment-permitted", "deployment-blocked", "future-tool"],
        updated_by="policy-admin",
        updated_at=updated_at,
    )
    monkeypatch.setattr(
        PersistanceHelpers, "_get_session_factory", lambda: _PolicySessionFactory()
    )
    monkeypatch.setattr(
        MCPPolicyRepository,
        "get_policies",
        AsyncMock(return_value={"documents": policy}),
    )

    response = test_client.get("/v1/admin/mcp/sources", headers=headers)

    assert response.status_code == 200
    source_info = response.json()["sources"][0]
    assert source_info["admin_policy_configured"] is True
    assert source_info["admin_allowed_tools"] == [
        "deployment-permitted",
        "deployment-blocked",
        "future-tool",
    ]
    assert source_info["policy_updated_by"] == "policy-admin"
    assert source_info["policy_updated_at"] == updated_at.isoformat().replace(
        "+00:00", "Z"
    )
    assert source_info["missing_admin_allowed_tools"] == ["future-tool"]
    assert source_info["tools"] == [
        {
            "name": "deployment-permitted",
            "group": "documents",
            "description": "",
            "permitted": True,
            "deployment_permitted": True,
            "admin_permitted": True,
        },
        {
            "name": "deployment-blocked",
            "group": "documents",
            "description": "",
            "permitted": False,
            "deployment_permitted": False,
            "admin_permitted": True,
        },
    ]


@pytest.mark.integration
def test_admin_mcp_inventory_reports_empty_policy_as_deny_all(
    test_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    admin = AuthenticationResult(
        token="admin-token", user_id="admin-user", department="IT", is_admin=True
    )
    api_app.dependency_overrides[authenticate_user] = lambda: admin
    source = MCPSourceConfig(
        url="http://mcp.example/sse",
        transport=MCPTransport.SSE,
        allowed_tools=["search"],
    )
    monkeypatch.setattr(
        "mcp_service.admin.get_mcp_settings",
        lambda: MCPConfig(sources={"documents": source}),
    )
    monkeypatch.setattr(
        "mcp_service.admin.discover_raw_tools",
        AsyncMock(
            return_value={
                "documents": [
                    CachedMCPTool(
                        tool=MCPTool(name="search", input_schema={}),
                        server_info=None,
                    )
                ]
            }
        ),
    )
    policy = MCPToolPolicy(
        source_id="documents", allowed_tools=[], updated_by="policy-admin"
    )
    monkeypatch.setattr(
        PersistanceHelpers, "_get_session_factory", lambda: _PolicySessionFactory()
    )
    monkeypatch.setattr(
        MCPPolicyRepository,
        "get_policies",
        AsyncMock(return_value={"documents": policy}),
    )

    response = test_client.get("/v1/admin/mcp/sources", headers=headers)

    assert response.status_code == 200
    source_info = response.json()["sources"][0]
    assert source_info["admin_policy_configured"] is True
    assert source_info["admin_allowed_tools"] == []
    assert source_info["missing_admin_allowed_tools"] == []
    assert source_info["tools"] == [
        {
            "name": "search",
            "group": "documents",
            "description": "",
            "deployment_permitted": True,
            "admin_permitted": False,
            "permitted": False,
        }
    ]


@pytest.mark.integration
def test_admin_mcp_inventory_reports_the_groups_users_see(
    test_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    admin = AuthenticationResult(
        token="admin-token", user_id="admin-user", department="IT", is_admin=True
    )
    api_app.dependency_overrides[authenticate_user] = lambda: admin
    grouped = MCPSourceConfig(
        url="http://mcp.example/sse",
        transport=MCPTransport.SSE,
        group="Knowledge",
        overrides=[MCPToolOverride(name="personal_search", group="Personal knowledge")],
    )
    ungrouped = MCPSourceConfig(
        url="http://mcp.example/sse", transport=MCPTransport.SSE
    )
    monkeypatch.setattr(
        "mcp_service.admin.get_mcp_settings",
        lambda: MCPConfig(
            sources={"grouped": grouped, "offline": grouped, "ungrouped": ungrouped}
        ),
    )

    def cached(name: str) -> CachedMCPTool:
        return CachedMCPTool(tool=MCPTool(name=name, input_schema={}), server_info=None)

    monkeypatch.setattr(
        "mcp_service.admin.discover_raw_tools",
        AsyncMock(
            return_value={
                "grouped": [cached("search"), cached("personal_search")],
                "ungrouped": [cached("read")],
            }
        ),
    )
    monkeypatch.setattr(
        PersistanceHelpers, "_get_session_factory", lambda: _PolicySessionFactory()
    )
    monkeypatch.setattr(MCPPolicyRepository, "get_policies", AsyncMock(return_value={}))

    response = test_client.get("/v1/admin/mcp/sources", headers=headers)

    assert response.status_code == 200
    groups = {
        source["id"]: (
            source["group"],
            {tool["name"]: tool["group"] for tool in source["tools"]},
        )
        for source in response.json()["sources"]
    }
    assert groups == {
        "grouped": (
            "Knowledge",
            {"search": "Knowledge", "personal_search": "Personal knowledge"},
        ),
        # The group stays known while discovery is unavailable.
        "offline": ("Knowledge", {}),
        "ungrouped": ("ungrouped", {"read": "ungrouped"}),
    }


@pytest.mark.integration
@pytest.mark.parametrize(
    ("query", "expected"),
    [("", None), ("?force_reload=true", True), ("?force_reload=false", False)],
)
def test_admin_mcp_inventory_forwards_force_reload(
    test_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    query: str,
    expected: bool | None,
) -> None:
    admin = AuthenticationResult(
        token="admin-token", user_id="admin-user", department="IT", is_admin=True
    )
    api_app.dependency_overrides[authenticate_user] = lambda: admin
    monkeypatch.setattr(
        "mcp_service.admin.get_mcp_settings", lambda: MCPConfig(sources={})
    )
    loader = AsyncMock(return_value={})
    monkeypatch.setattr("mcp_service.admin.discover_raw_tools", loader)
    monkeypatch.setattr(
        PersistanceHelpers, "_get_session_factory", lambda: _PolicySessionFactory()
    )
    monkeypatch.setattr(MCPPolicyRepository, "get_policies", AsyncMock(return_value={}))

    response = test_client.get(f"/v1/admin/mcp/sources{query}", headers=headers)

    assert response.status_code == 200
    assert loader.await_count == 1
    assert loader.await_args is not None
    assert loader.await_args.kwargs["user_info"] == admin
    assert loader.await_args.kwargs["admin"] is True
    assert loader.await_args.kwargs["force_reload"] is expected


@pytest.mark.integration
def test_admin_mcp_refresh_lock_timeout_returns_retryable_response(
    test_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    admin = AuthenticationResult(
        token="admin-token", user_id="admin-user", department="IT", is_admin=True
    )
    api_app.dependency_overrides[authenticate_user] = lambda: admin
    loader = AsyncMock(
        side_effect=McpToolsRefreshUnavailableError("admin refresh lock timeout")
    )
    monkeypatch.setattr("mcp_service.admin.discover_raw_tools", loader)

    response = test_client.get(
        "/v1/admin/mcp/sources?force_reload=true", headers=headers
    )

    assert response.status_code == 503
    assert response.json()["detail"] == (
        "MCP tool inventory refresh is temporarily unavailable; retry the request."
    )
    assert loader.await_count == 1
    assert loader.await_args is not None
    assert loader.await_args.kwargs["user_info"] == admin
    assert loader.await_args.kwargs["admin"] is True
    assert loader.await_args.kwargs["force_reload"] is True


@pytest.mark.integration
def test_admin_mcp_force_reload_is_refused_before_discovery(
    test_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    loader = AsyncMock(return_value={})
    monkeypatch.setattr("mcp_service.admin.discover_raw_tools", loader)

    response = test_client.get(
        "/v1/admin/mcp/sources?force_reload=true", headers=headers
    )

    assert response.status_code == 403
    loader.assert_not_awaited()
