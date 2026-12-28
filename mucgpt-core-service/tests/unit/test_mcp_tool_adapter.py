from typing import Any
from unittest.mock import AsyncMock

import pytest
from langchain_core.tools import StructuredTool
from mcp.types import Tool as MCPTool

from agent.tools.mcp_adapter import resolve_mcp_tool_group, wrap_raw_tools
from core.auth_models import AuthenticationResult
from mcp_service.config import MCPSourceConfig, MCPToolOverride, MCPTransport
from mcp_service.models import CachedMCPTool


def test_resolve_mcp_tool_group_prefers_tool_override_then_source_then_source_id():
    source = MCPSourceConfig(
        url="http://mcp.example/sse",
        transport=MCPTransport.SSE,
        group="Knowledge",
    )

    assert resolve_mcp_tool_group("docs", source, None) == "Knowledge"
    assert (
        resolve_mcp_tool_group(
            "docs", source, MCPToolOverride(name="search", group="Personal")
        )
        == "Personal"
    )
    assert (
        resolve_mcp_tool_group(
            "docs",
            MCPSourceConfig(url="http://mcp.example/sse", transport=MCPTransport.SSE),
            None,
        )
        == "docs"
    )


@pytest.mark.asyncio
async def test_wrap_raw_tools_applies_policies_customization_and_live_connection(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    source = MCPSourceConfig(
        url="http://mcp.example/sse",
        transport=MCPTransport.SSE,
        group="Knowledge",
        require_approval=True,
        data_classification="internal",
        allowed_tools=["search", "blocked-by-admin"],
        run_limit=7,
        overrides=[
            MCPToolOverride(
                name="search",
                description="Search approved records",
                group="Personal knowledge",
                require_approval=False,
                data_classification="confidential",
                run_limit=3,
            )
        ],
    )
    user = AuthenticationResult(token="fresh-token", user_id="user-1", department="IT")
    client = object()
    connection_calls: list[tuple[str, MCPSourceConfig, AuthenticationResult]] = []

    def build_connection(
        source_id: str,
        source_config: MCPSourceConfig,
        user_info: AuthenticationResult,
    ) -> object:
        connection_calls.append((source_id, source_config, user_info))
        return client

    async def wrap_tool(raw_tool: MCPTool, received_client: Any) -> StructuredTool:
        assert received_client is client
        return StructuredTool(
            name=raw_tool.name,
            description=raw_tool.description or "",
            args_schema={"type": "object", "properties": {}},
            coroutine=AsyncMock(),
        )

    monkeypatch.setattr("agent.tools.mcp_adapter.as_langchain_tool", wrap_tool)
    raw = {
        "docs": [
            CachedMCPTool(
                tool=MCPTool(
                    name="search",
                    description="Original description",
                    input_schema={"type": "object"},
                ),
                server_info={"name": "Docs MCP"},
            ),
            CachedMCPTool(
                tool=MCPTool(name="blocked-by-admin", input_schema={}),
                server_info=None,
            ),
        ]
    }

    tools = await wrap_raw_tools(
        raw,
        user,
        {"docs": source},
        connection_builder=build_connection,
        admin_policies={"docs": {"search"}},
    )

    assert [tool.name for tool in tools] == ["search"]
    assert tools[0].description == "Search approved records"
    assert tools[0].metadata == {
        "mcp": {"server": {"name": "Docs MCP"}},
        "mcp_source": "docs",
        "mcp_group": "Personal knowledge",
        "require_approval": False,
        "data_classification": "confidential",
        "run_limit": 3,
        "description": "Search approved records",
    }
    assert connection_calls == [("docs", source, user)]
