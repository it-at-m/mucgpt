import asyncio
import logging
from collections.abc import AsyncGenerator, Iterator
from contextlib import asynccontextmanager
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import anyio
import cloudpickle
import httpx2
import pytest
from langchain_core.tools import StructuredTool
from mcp.types import Tool as MCPTool
from pydantic import ValidationError
from redis.exceptions import LockError, LockNotOwnedError

from core.auth_models import AuthenticationResult
from core.persistance_helpers import PersistanceHelpers
from mcp_service import tools as mcp_tools
from mcp_service.auth import McpBearerAuthProvider, refresh_user_token
from mcp_service.cache import (
    ADMIN_CACHE_PREFIX,
    ADMIN_LOCK_PREFIX,
    ORDINARY_LOCK_PREFIX,
)
from mcp_service.config import MCPConfig, MCPSourceConfig, MCPTransport
from mcp_service.connections import build_mcp_connection, decline_elicitation
from mcp_service.discovery import (
    McpToolsRefreshUnavailableError,
    discover_raw_tools,
    to_cached_tool,
)
from mcp_service.models import CachedMCPTool
from mcp_service.policy_repository import MCPPolicyRepository
from mcp_service.tools import load_admin_policy_names

SECRET_HEADER_VALUE = "supersecretheadervalue123"
SECRET_OVERRIDE_VALUE = "supersecretoverridevalue456"
FORWARDED_TOKEN_VALUE = "supersecretforwardedtoken789"


def make_source(
    url: str,
    transport: MCPTransport = MCPTransport.SSE,
    forward_token: bool = False,
    forward_auth_override: str | None = None,
    headers: dict[str, str] | None = None,
    **kwargs: Any,
) -> MCPSourceConfig:
    return MCPSourceConfig(
        url=url,
        transport=transport,
        forward_token=forward_token,
        forward_auth_override=forward_auth_override,
        headers=headers,
        **kwargs,
    )


def make_user(uid: str = "u1", token: str = "user-jwt-token") -> AuthenticationResult:
    return AuthenticationResult(
        token=token,
        user_id=uid,
        department="IT",
        name="Test User",
        roles=["mucgpt-user"],
    )


def make_tool(
    name: str = "search_docs", description: str = "Search documents"
) -> StructuredTool:
    return StructuredTool(
        name=name,
        description=description,
        args_schema={"type": "object", "properties": {"query": {"type": "string"}}},
        coroutine=AsyncMock(),
    )


def make_cached_tool(name: str = "search_docs") -> CachedMCPTool:
    return CachedMCPTool(
        tool=MCPTool(name=name, input_schema={"type": "object"}),
        server_info=None,
    )


async def _discover_raw_tools(
    user_info: AuthenticationResult,
    force_reload: bool | None = None,
    isolated_auth: bool = False,
) -> dict[str, list[CachedMCPTool]]:
    """Call feature-owned discovery with the current test dependencies."""
    return await discover_raw_tools(
        user_info=user_info,
        settings=mcp_tools.get_mcp_settings(),
        connection_builder=mcp_tools.build_mcp_connection,
        admin=isolated_auth,
        force_reload=force_reload,
    )


async def _wrap_raw_tools(
    raw_by_source: dict[str, list[CachedMCPTool]],
    user_info: AuthenticationResult,
    sources: dict[str, MCPSourceConfig],
    admin_policies: dict[str, set[str]] | None = None,
) -> list[Any]:
    """Bind the feature operation's injectable connection factory for tests."""
    return await mcp_tools.wrap_raw_tools(
        raw_by_source,
        user_info,
        sources,
        connection_builder=mcp_tools.build_mcp_connection,
        admin_policies=admin_policies,
    )


class FakeClient:
    def __init__(self, discovery_type: str = "ordinary") -> None:
        self.enter_calls = 0
        self.discovery_type = discovery_type

    async def __aenter__(self) -> "FakeClient":
        self.enter_calls += 1
        return self

    async def __aexit__(self, *_args: Any) -> None:
        return None


class FakeAdapter:
    def __init__(self, _client: FakeClient, tools: list[StructuredTool]) -> None:
        self.tools = tools

    async def __aenter__(self) -> "FakeAdapter":
        return self

    async def __aexit__(self, *_args: Any) -> None:
        return None

    async def list_tools(self) -> list[StructuredTool]:
        return self.tools


class FakeLock:
    def __init__(
        self,
        raise_on_enter: Exception | None = None,
        raise_on_exit: Exception | None = None,
        raise_on_release_error: bool = True,
    ) -> None:
        self._raise_on_enter = raise_on_enter
        self._raise_on_exit = raise_on_exit
        self._raise_on_release_error = raise_on_release_error

    async def __aenter__(self) -> "FakeLock":
        if self._raise_on_enter:
            raise self._raise_on_enter
        return self

    async def __aexit__(self, *_args: Any) -> bool:
        if self._raise_on_exit and self._raise_on_release_error:
            raise self._raise_on_exit
        return False


class FakeRedis:
    def __init__(
        self,
        raise_on_enter: Exception | None = None,
        raise_on_exit: Exception | None = None,
    ) -> None:
        self._raise_on_enter = raise_on_enter
        self._raise_on_exit = raise_on_exit
        self.raise_on_release_error: bool | None = None

    def lock(
        self,
        name: str,
        timeout: int,
        blocking_timeout: int,
        raise_on_release_error: bool = True,
    ) -> FakeLock:
        self.raise_on_release_error = raise_on_release_error
        return FakeLock(
            self._raise_on_enter,
            self._raise_on_exit,
            raise_on_release_error,
        )


@asynccontextmanager
async def fake_adapter(tools: list[StructuredTool]) -> AsyncGenerator[FakeAdapter]:
    yield FakeAdapter(FakeClient(), tools)


@pytest.fixture(autouse=True)
def reset_token_store() -> Iterator[None]:
    McpBearerAuthProvider._tokens.clear()
    yield
    McpBearerAuthProvider._tokens.clear()


@pytest.fixture(autouse=True)
def fake_tool_wrapper(monkeypatch: pytest.MonkeyPatch) -> None:
    async def wrap(raw_tool: MCPTool, _client: Any) -> StructuredTool:
        return make_tool(raw_tool.name)

    monkeypatch.setattr("mcp_service.tools.as_langchain_tool", wrap)


class TestBuildConnection:
    def test_sse_with_static_headers_and_forwarded_token(self) -> None:
        client = build_mcp_connection(
            "src",
            make_source(
                "http://mcp.example/sse",
                forward_token=True,
                headers={"X-Api-Key": SECRET_HEADER_VALUE},
            ),
            make_user(),
        )

        assert client is not None
        assert client.transport.headers == {"X-Api-Key": SECRET_HEADER_VALUE}
        assert isinstance(client.transport.auth, McpBearerAuthProvider)

    def test_isolated_forwarded_token_does_not_update_shared_token_store(self) -> None:
        ordinary_user = make_user(uid="same-user", token="ordinary-token")
        ordinary_client = build_mcp_connection(
            "src",
            make_source("http://mcp.example/sse", forward_token=True),
            ordinary_user,
        )
        assert ordinary_client is not None
        ordinary_auth = ordinary_client.transport.auth
        assert isinstance(ordinary_auth, McpBearerAuthProvider)

        admin_user = ordinary_user.model_copy(update={"token": "admin-token"})
        client = build_mcp_connection(
            "src",
            make_source("http://mcp.example/sse", forward_token=True),
            admin_user,
            isolated_auth=True,
        )

        assert client is not None
        auth = client.transport.auth
        assert isinstance(auth, McpBearerAuthProvider)
        assert McpBearerAuthProvider._tokens["same-user"] == "ordinary-token"
        request = httpx2.Request("GET", "https://mcp.example/tools")
        next(auth.auth_flow(request))
        assert request.headers["Authorization"] == "Bearer admin-token"
        assert McpBearerAuthProvider._tokens["same-user"] == "ordinary-token"
        request = httpx2.Request("GET", "https://mcp.example/tools")
        next(ordinary_auth.auth_flow(request))
        assert request.headers["Authorization"] == "Bearer ordinary-token"

    @pytest.mark.parametrize(
        ("token", "expected"),
        [
            ("plain-token", "Bearer plain-token"),
            ("  bEaReR existing-token  ", "bEaReR existing-token"),
            ("Basic encoded-credentials", "Basic encoded-credentials"),
        ],
    )
    def test_forwarded_token_normalization(self, token: str, expected: str) -> None:
        auth = McpBearerAuthProvider("user", token)
        request = httpx2.Request("GET", "https://mcp.example/tools")

        next(auth.auth_flow(request))

        assert request.headers["Authorization"] == expected

    def test_auth_override_takes_precedence_over_forwarded_token(self) -> None:
        client = build_mcp_connection(
            "src",
            make_source(
                "http://mcp.example/sse",
                forward_token=True,
                forward_auth_override="Basic configured-credentials",
                headers={"Authorization": "ignored", "X-Api-Key": "header-value"},
            ),
            make_user(),
        )

        assert client is not None
        assert client.transport.headers == {"X-Api-Key": "header-value"}
        auth = client.transport.auth
        assert isinstance(auth, McpBearerAuthProvider)
        request = httpx2.Request("GET", "https://mcp.example/tools")
        next(auth.auth_flow(request))

        assert request.headers["Authorization"] == "Basic configured-credentials"

    def test_refreshing_one_user_does_not_change_another_users_token(self) -> None:
        first_auth = McpBearerAuthProvider("user-a", "first-token")
        second_auth = McpBearerAuthProvider("user-b", "second-token")
        refresh_user_token("user-a", "rotated-first-token")

        first_request = httpx2.Request("GET", "https://mcp.example/tools")
        second_request = httpx2.Request("GET", "https://mcp.example/tools")
        next(first_auth.auth_flow(first_request))
        next(second_auth.auth_flow(second_request))

        assert first_request.headers["Authorization"] == "Bearer rotated-first-token"
        assert second_request.headers["Authorization"] == "Bearer second-token"

    def test_missing_refreshed_token_fails_closed(self) -> None:
        auth = McpBearerAuthProvider("missing", "initial-token")
        McpBearerAuthProvider._tokens.pop("missing")

        with pytest.raises(ValueError, match="Token is None but needed"):
            next(auth.auth_flow(httpx2.Request("GET", "https://mcp.example/tools")))

    @pytest.mark.asyncio
    async def test_forwarded_auth_is_accepted_when_transport_opens(self) -> None:
        captured: dict[str, Any] = {}

        @asynccontextmanager
        async def fake_sse_client(*_args: Any, auth: Any = None, **_kwargs: Any):
            captured["auth"] = auth
            send, receive = anyio.create_memory_object_stream(1)
            try:
                yield receive, send
            finally:
                await send.aclose()
                await receive.aclose()

        client = build_mcp_connection(
            "src",
            make_source("http://mcp.example/sse", forward_token=True),
            make_user(),
        )
        assert client is not None
        client.auto_initialize = False

        with patch("fastmcp.client.transports.sse.sse_client", fake_sse_client):
            async with client:
                pass

        assert isinstance(captured["auth"], httpx2.Auth)

    @pytest.mark.asyncio
    async def test_client_is_configured_to_decline_elicitation(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        captured: dict[str, Any] = {}

        def fake_client(_transport: Any, **kwargs: Any) -> object:
            captured.update(kwargs)
            return object()

        monkeypatch.setattr("mcp_service.connections.Client", fake_client)
        client = build_mcp_connection(
            "src", make_source("http://mcp.example/sse"), make_user()
        )

        assert client is not None
        handler = captured["elicitation_handler"]
        assert handler is decline_elicitation
        result = await handler()
        assert result.action == "decline"

    @pytest.mark.parametrize(
        ("transport", "constructor_name"),
        [
            (MCPTransport.SSE, "SSETransport"),
            (MCPTransport.STREAMABLE_HTTP, "StreamableHttpTransport"),
        ],
    )
    def test_transport_receives_configured_url(
        self,
        monkeypatch: pytest.MonkeyPatch,
        transport: MCPTransport,
        constructor_name: str,
    ) -> None:
        source_url = "https://mcp.example/custom-endpoint"
        transport_instance = object()
        transport_constructor = MagicMock(return_value=transport_instance)
        other_constructor = MagicMock()
        client_constructor = MagicMock(return_value=object())
        if constructor_name == "SSETransport":
            monkeypatch.setattr(
                "mcp_service.connections.SSETransport", transport_constructor
            )
            monkeypatch.setattr(
                "mcp_service.connections.StreamableHttpTransport", other_constructor
            )
        else:
            monkeypatch.setattr(
                "mcp_service.connections.StreamableHttpTransport",
                transport_constructor,
            )
            monkeypatch.setattr(
                "mcp_service.connections.SSETransport", other_constructor
            )
        monkeypatch.setattr("mcp_service.connections.Client", client_constructor)

        client = build_mcp_connection(
            "src", make_source(source_url, transport=transport), make_user()
        )

        assert client is client_constructor.return_value
        transport_constructor.assert_called_once_with(source_url, headers={})
        other_constructor.assert_not_called()
        assert client_constructor.call_args.args[0] is transport_instance

    def test_authorization_header_key_is_dropped(self) -> None:
        client = build_mcp_connection(
            "src",
            make_source("http://mcp.example/sse", headers={"Authorization": "ignored"}),
            make_user(),
        )

        assert client is not None
        assert client.transport.headers == {}
        assert client.transport.auth is None

    def test_streamable_http_uses_fastmcp_transport(self) -> None:
        client = build_mcp_connection(
            "src",
            make_source(
                "http://mcp.example/mcp", transport=MCPTransport.STREAMABLE_HTTP
            ),
            make_user(),
        )

        assert client is not None
        assert client.transport.__class__.__name__ == "StreamableHttpTransport"

    def test_unsupported_transport_returns_none(self) -> None:
        source = make_source("http://mcp.example/sse")
        object.__setattr__(source, "transport", "stdio")
        assert build_mcp_connection("src", source, make_user()) is None


class TestApplyToolCustomizations:
    def test_unconfigured_mcp_source_leaves_limit_for_shared_default(self) -> None:
        source = MCPSourceConfig(url="http://x", transport=MCPTransport.SSE)
        tool = StructuredTool(
            name="search_docs",
            description="Search documents",
            args_schema={"type": "object", "properties": {}},
            coroutine=AsyncMock(),
            metadata={"run_limit": 999},
        )

        mcp_tools.apply_tool_customizations(tool, "src", source)

        assert tool.metadata is not None
        assert "run_limit" not in tool.metadata

    @pytest.mark.parametrize(
        "override, expected",
        [
            (None, 4),
            ({"name": "search_docs"}, 4),
            ({"name": "search_docs", "run_limit": 2}, 2),
            ({"name": "search_docs", "run_limit": None}, None),
            ({"name": "old_name", "run_limit": 2}, 4),
        ],
    )
    def test_run_limit_inheritance(
        self, override: dict[str, Any] | None, expected: int | None
    ) -> None:
        source = MCPSourceConfig(
            url="http://x",
            transport=MCPTransport.SSE,
            run_limit=4,
            overrides=[override] if override else None,
        )
        tool = StructuredTool(
            name="search_docs",
            description="Search documents",
            args_schema={"type": "object", "properties": {}},
            coroutine=AsyncMock(),
            metadata={"run_limit": 999},
        )

        mcp_tools.apply_tool_customizations(tool, "src", source)

        assert tool.metadata is not None
        assert tool.metadata["run_limit"] == expected

    @pytest.mark.parametrize("limit", [0, -1])
    @pytest.mark.parametrize("on_override", [False, True])
    def test_rejects_non_positive_run_limits(
        self, limit: int, on_override: bool
    ) -> None:
        with pytest.raises(ValidationError):
            if on_override:
                MCPSourceConfig(
                    url="http://x",
                    transport=MCPTransport.SSE,
                    overrides=[{"name": "search_docs", "run_limit": limit}],
                )
            else:
                MCPSourceConfig(
                    url="http://x", transport=MCPTransport.SSE, run_limit=limit
                )

    def test_override_applies_description_and_group(self) -> None:
        source = make_source(
            "http://x",
            group="default-group",
            overrides=[
                {
                    "name": "search_docs",
                    "description": "Custom enriched description",
                    "group": "search-group",
                }
            ],
        )
        tool = make_tool()
        tool.metadata = {"mcp": {"server_name": "upstream"}}

        mcp_tools.apply_tool_customizations(tool, "src", source)

        assert tool.description == "Custom enriched description"
        assert tool.metadata["mcp"] == {"server_name": "upstream"}
        assert tool.metadata["mcp_group"] == "search-group"
        assert tool.metadata["mcp_source"] == "src"


class TestWrapRawTools:
    def test_source_allowlist_defaults_to_unrestricted(self) -> None:
        source = make_source("http://mcp.example/sse")

        assert source.allowed_tools is None

    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        ("allowed_tools", "expected"),
        [
            (None, ["search_docs", "read_doc"]),
            ([], []),
            (["read_doc"], ["read_doc"]),
        ],
    )
    async def test_allowed_tools_filters_by_original_tool_name(
        self,
        monkeypatch: pytest.MonkeyPatch,
        allowed_tools: list[str] | None,
        expected: list[str],
    ) -> None:
        source = make_source("http://mcp.example/sse", allowed_tools=allowed_tools)
        raw = {"src": [make_cached_tool("search_docs"), make_cached_tool("read_doc")]}
        wrapped_names: list[str] = []

        monkeypatch.setattr(
            "mcp_service.tools.build_mcp_connection", lambda *_args: FakeClient()
        )

        async def wrap(raw_tool: MCPTool, _client: FakeClient) -> StructuredTool:
            wrapped_names.append(raw_tool.name)
            return make_tool(raw_tool.name)

        monkeypatch.setattr("mcp_service.tools.as_langchain_tool", wrap)

        tools = await _wrap_raw_tools(raw, make_user(), {"src": source})

        assert [tool.name for tool in tools] == expected
        assert wrapped_names == expected

    @pytest.mark.asyncio
    async def test_same_tool_name_is_evaluated_against_each_source_policy(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        sources = {
            "allowed-source": make_source(
                "http://allowed/sse", allowed_tools=["shared"]
            ),
            "denied-source": make_source("http://denied/sse", allowed_tools=[]),
        }
        raw = {source_id: [make_cached_tool("shared")] for source_id in sources}
        monkeypatch.setattr(
            "mcp_service.tools.build_mcp_connection", lambda *_args: FakeClient()
        )

        tools = await _wrap_raw_tools(raw, make_user(), sources)

        assert len(tools) == 1
        assert tools[0].name == "shared"
        assert tools[0].metadata is not None
        assert tools[0].metadata["mcp_source"] == "allowed-source"

    @pytest.mark.asyncio
    async def test_administrative_policy_intersects_with_deployment_policy(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        sources = {
            "restricted": make_source(
                "http://restricted/sse", allowed_tools=["permitted"]
            ),
            "deny-all": make_source("http://deny-all/sse"),
        }
        raw = {
            source_id: [make_cached_tool("permitted"), make_cached_tool("other")]
            for source_id in sources
        }
        monkeypatch.setattr(
            "mcp_service.tools.build_mcp_connection", lambda *_args: FakeClient()
        )

        tools = await _wrap_raw_tools(
            raw,
            make_user(),
            sources,
            {"restricted": {"permitted", "other"}, "deny-all": set()},
        )

        assert [tool.name for tool in tools] == ["permitted"]
        assert tools[0].metadata is not None
        assert tools[0].metadata["mcp_source"] == "restricted"

    def test_cached_tool_serializes_server_identity(self) -> None:
        server_info = MagicMock()
        server_info.model_dump.return_value = {
            "name": "Documents MCP",
            "version": "2.0",
        }

        cached_tool = to_cached_tool(make_tool(), server_info)

        assert cached_tool.tool.name == "search_docs"
        assert cached_tool.tool.description == "Search documents"
        assert cached_tool.tool.input_schema == {
            "type": "object",
            "properties": {"query": {"type": "string"}},
        }
        assert cached_tool.server_info == {
            "name": "Documents MCP",
            "version": "2.0",
        }
        server_info.model_dump.assert_called_once_with(exclude_none=True)

    @pytest.mark.asyncio
    async def test_wraps_cached_metadata_without_opening_connection(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        source = make_source("http://mcp.example/sse", forward_token=True)
        raw = {
            "src": [
                CachedMCPTool(
                    tool=MCPTool(name="search_docs", input_schema={"type": "object"}),
                    server_info={"name": "MCP server", "version": "1.0"},
                )
            ]
        }
        client = FakeClient()
        monkeypatch.setattr(
            "mcp_service.tools.build_mcp_connection", lambda *_args: client
        )

        async def wrap(raw_tool: MCPTool, _client: FakeClient) -> StructuredTool:
            return make_tool(raw_tool.name)

        monkeypatch.setattr("mcp_service.tools.as_langchain_tool", wrap)
        tools = await _wrap_raw_tools(raw, make_user(), {"src": source})

        assert len(tools) == 1
        assert tools[0].metadata is not None
        assert tools[0].metadata["mcp_source"] == "src"
        assert tools[0].metadata["mcp"]["server"] == {
            "name": "MCP server",
            "version": "1.0",
        }
        assert client.enter_calls == 0

    @pytest.mark.asyncio
    async def test_skips_source_no_longer_configured(self) -> None:
        raw = {"stale_source": [make_cached_tool("a")]}
        assert await _wrap_raw_tools(raw, make_user(), {}) == []

    @pytest.mark.asyncio
    async def test_continues_wrapping_when_one_source_cannot_open(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        raw = {
            "bad": [make_cached_tool("bad_tool")],
            "good": [make_cached_tool("good_tool")],
        }
        sources = {
            "bad": make_source("http://bad/sse"),
            "good": make_source("http://good/sse"),
        }

        def build(source_id: str, *_args: Any) -> FakeClient:
            if source_id == "bad":
                raise RuntimeError("connection failed")
            return FakeClient()

        monkeypatch.setattr("mcp_service.tools.build_mcp_connection", build)

        tools = await _wrap_raw_tools(raw, make_user(), sources)

        assert [tool.name for tool in tools] == ["good_tool"]

    @pytest.mark.asyncio
    async def test_continues_wrapping_when_one_cached_tool_cannot_convert(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        source = make_source("http://mcp.example/sse")
        raw = {"src": [make_cached_tool("invalid"), make_cached_tool("available")]}
        monkeypatch.setattr(
            "mcp_service.tools.build_mcp_connection", lambda *_args: FakeClient()
        )

        async def wrap(raw_tool: MCPTool, _client: FakeClient) -> StructuredTool:
            if raw_tool.name == "invalid":
                raise ValueError("invalid cached metadata")
            return make_tool(raw_tool.name)

        monkeypatch.setattr("mcp_service.tools.as_langchain_tool", wrap)

        tools = await _wrap_raw_tools(raw, make_user(), {"src": source})

        assert [tool.name for tool in tools] == ["available"]


class TestMCPService:
    @pytest.fixture(autouse=True)
    def mock_persisted_policies(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(
            "mcp_service.tools.load_admin_policy_names", AsyncMock(return_value={})
        )

    @pytest.mark.asyncio
    async def test_versioned_payload_namespaces_keep_rollout_lock_names(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        source = make_source("http://mcp.example/sse")
        monkeypatch.setattr(
            "mcp_service.tools.get_mcp_settings",
            lambda: MCPConfig(sources={"src": source}),
        )
        lock_names: list[str] = []

        class RecordingRedis:
            def lock(
                self,
                name: str,
                timeout: int,
                blocking_timeout: int,
                **_kwargs: Any,
            ) -> FakeLock:
                lock_names.append(name)
                return FakeLock()

        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_object", AsyncMock(return_value=None)
        )
        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_redis",
            AsyncMock(return_value=RecordingRedis()),
        )
        set_object = AsyncMock()
        monkeypatch.setattr("mcp_service.discovery.RedisCache.set_object", set_object)
        monkeypatch.setattr(
            "mcp_service.tools.build_mcp_connection",
            lambda *_args, **_kwargs: FakeClient(),
        )
        monkeypatch.setattr(
            "mcp_service.discovery.MCPAdapter", lambda _client: fake_adapter([])
        )
        user = make_user(uid="rolling-deploy-user")

        await mcp_tools.get_tools(user, force_reload=True)
        await _discover_raw_tools(user, force_reload=True, isolated_auth=True)

        assert [call.kwargs["key"] for call in set_object.await_args_list] == [
            f"mcp_tools_raw_v4:{user.user_id}",
            f"mcp_admin_tools_raw_v2:{user.user_id}",
        ]
        assert lock_names == [
            f"{ORDINARY_LOCK_PREFIX}:{user.user_id}:lock",
            f"{ADMIN_LOCK_PREFIX}:{user.user_id}:lock",
        ]
        assert ORDINARY_LOCK_PREFIX == "mcp_tools_raw_v3"
        assert ADMIN_LOCK_PREFIX == "mcp_admin_tools_raw_v1"
        assert CachedMCPTool.__module__ == "mcp_service.models"

    @pytest.mark.asyncio
    async def test_admin_discovery_does_not_block_ordinary_cache_miss(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        source = make_source("http://mcp.example/sse")
        monkeypatch.setattr(
            "mcp_service.tools.get_mcp_settings",
            lambda: MCPConfig(sources={"src": source}, cache_ttl=100),
        )
        user = make_user(uid="concurrent-cache-user")
        admin_started = asyncio.Event()
        ordinary_started = asyncio.Event()
        release_admin = asyncio.Event()
        locks: dict[str, asyncio.Lock] = {}

        class ConcurrentRedis:
            def lock(self, name: str, timeout: int, blocking_timeout: int) -> Any:
                redis_lock = locks.setdefault(name, asyncio.Lock())

                @asynccontextmanager
                async def acquire() -> AsyncGenerator[None]:
                    async with redis_lock:
                        yield

                return acquire()

        class DiscoveryAdapter:
            def __init__(self, discovery_type: str) -> None:
                self.discovery_type = discovery_type

            async def __aenter__(self) -> "DiscoveryAdapter":
                return self

            async def __aexit__(self, *_args: Any) -> None:
                return None

            async def list_tools(self) -> list[StructuredTool]:
                if self.discovery_type == "admin":
                    admin_started.set()
                    await release_admin.wait()
                else:
                    ordinary_started.set()
                return [make_tool("search")]

        def build_connection(
            *_args: Any, isolated_auth: bool = False, **_kwargs: Any
        ) -> FakeClient:
            return FakeClient("admin" if isolated_auth else "ordinary")

        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_object", AsyncMock(return_value=None)
        )
        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_redis",
            AsyncMock(return_value=ConcurrentRedis()),
        )
        monkeypatch.setattr("mcp_service.discovery.RedisCache.set_object", AsyncMock())
        monkeypatch.setattr("mcp_service.tools.build_mcp_connection", build_connection)
        monkeypatch.setattr(
            "mcp_service.discovery.MCPAdapter",
            lambda client: DiscoveryAdapter(client.discovery_type),
        )

        admin_task = asyncio.create_task(_discover_raw_tools(user, isolated_auth=True))
        await asyncio.wait_for(admin_started.wait(), timeout=1)
        ordinary_task = asyncio.create_task(
            _discover_raw_tools(
                user_info=user,
            )
        )

        try:
            await asyncio.wait_for(ordinary_started.wait(), timeout=1)
        finally:
            release_admin.set()
            admin_tools, ordinary_tools = await asyncio.gather(
                admin_task, ordinary_task
            )

        assert [tool.tool.name for tool in admin_tools["src"]] == ["search"]
        assert [tool.tool.name for tool in ordinary_tools["src"]] == ["search"]

    @pytest.mark.asyncio
    async def test_ordinary_lock_contention_uses_cache_warmed_by_other_worker(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        source = make_source("http://mcp.example/sse")
        monkeypatch.setattr(
            "mcp_service.tools.get_mcp_settings",
            lambda: MCPConfig(sources={"src": source}),
        )
        warmed_cache = {"src": [make_cached_tool("warm")]}
        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_object",
            AsyncMock(side_effect=[None, warmed_cache]),
        )
        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_redis",
            AsyncMock(return_value=FakeRedis(raise_on_enter=LockError("busy"))),
        )
        monkeypatch.setattr(
            "mcp_service.tools.build_mcp_connection", lambda *_args: FakeClient()
        )
        adapter = MagicMock(side_effect=AssertionError("warm cache should be used"))
        monkeypatch.setattr("mcp_service.discovery.MCPAdapter", adapter)

        tools = await mcp_tools.get_tools(make_user())

        assert [tool.name for tool in tools] == ["warm"]
        adapter.assert_not_called()

    @pytest.mark.asyncio
    async def test_ordinary_lock_contention_falls_back_to_uncached_discovery(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        source = make_source("http://mcp.example/sse")
        monkeypatch.setattr(
            "mcp_service.tools.get_mcp_settings",
            lambda: MCPConfig(sources={"src": source}),
        )
        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_object", AsyncMock(return_value=None)
        )
        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_redis",
            AsyncMock(return_value=FakeRedis(raise_on_enter=LockError("busy"))),
        )
        set_object = AsyncMock()
        monkeypatch.setattr("mcp_service.discovery.RedisCache.set_object", set_object)
        monkeypatch.setattr(
            "mcp_service.tools.build_mcp_connection", lambda *_args: FakeClient()
        )
        sleep = AsyncMock()
        monkeypatch.setattr("mcp_service.discovery.asyncio.sleep", sleep)
        monkeypatch.setattr(
            "mcp_service.discovery.MCPAdapter",
            lambda _client: fake_adapter([make_tool("uncached")]),
        )

        tools = await mcp_tools.get_tools(make_user())

        assert [tool.name for tool in tools] == ["uncached"]
        assert sleep.await_count == 15
        set_object.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_admin_discovery_uses_separate_cache_and_isolated_auth(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        source = make_source("http://mcp.example/sse", forward_token=True)
        monkeypatch.setattr(
            "mcp_service.tools.get_mcp_settings",
            lambda: MCPConfig(sources={"src": source}, cache_ttl=100),
        )
        ordinary_user = make_user(uid="admin-cache-user", token="ordinary-token")
        admin_user = ordinary_user.model_copy(update={"token": "admin-token"})
        ordinary_client = build_mcp_connection("src", source, ordinary_user)
        assert ordinary_client is not None
        ordinary_auth = ordinary_client.transport.auth
        assert isinstance(ordinary_auth, McpBearerAuthProvider)
        redis_get = AsyncMock(return_value=None)
        monkeypatch.setattr("mcp_service.discovery.RedisCache.get_object", redis_get)
        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_redis",
            AsyncMock(return_value=FakeRedis()),
        )
        discovered_auth: list[McpBearerAuthProvider] = []

        @asynccontextmanager
        async def adapter_for_admin(client: Any) -> AsyncGenerator[FakeAdapter]:
            auth = client.transport.auth
            assert isinstance(auth, McpBearerAuthProvider)
            discovered_auth.append(auth)
            yield FakeAdapter(FakeClient(), [make_tool("search")])

        monkeypatch.setattr(
            "mcp_service.discovery.MCPAdapter",
            lambda client: adapter_for_admin(client),
        )
        with patch(
            "mcp_service.discovery.RedisCache.set_object", AsyncMock()
        ) as set_object:
            discovered = await _discover_raw_tools(admin_user, isolated_auth=True)

        assert [tool.tool.name for tool in discovered["src"]] == ["search"]
        assert redis_get.await_args is not None
        assert redis_get.await_args.args[0] == (
            f"{ADMIN_CACHE_PREFIX}:{admin_user.user_id}"
        )
        assert set_object.call_args.kwargs["key"].startswith(ADMIN_CACHE_PREFIX)
        assert len(discovered_auth) == 1
        admin_request = httpx2.Request("GET", "https://mcp.example/tools")
        ordinary_request = httpx2.Request("GET", "https://mcp.example/tools")
        next(discovered_auth[0].auth_flow(admin_request))
        next(ordinary_auth.auth_flow(ordinary_request))
        assert admin_request.headers["Authorization"] == "Bearer admin-token"
        assert ordinary_request.headers["Authorization"] == "Bearer ordinary-token"

    @pytest.mark.asyncio
    async def test_forced_admin_discovery_replaces_only_the_admin_cache(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        source = make_source("http://mcp.example/sse")
        monkeypatch.setattr(
            "mcp_service.tools.get_mcp_settings",
            lambda: MCPConfig(sources={"src": source}, cache_ttl=100),
        )
        user = make_user(uid="admin-cache-user")
        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_object",
            AsyncMock(return_value={"src": [make_cached_tool("stale")]}),
        )
        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_redis",
            AsyncMock(return_value=FakeRedis()),
        )
        monkeypatch.setattr(
            "mcp_service.tools.build_mcp_connection",
            lambda *_args, **_kwargs: FakeClient(),
        )
        monkeypatch.setattr(
            "mcp_service.discovery.MCPAdapter",
            lambda _client: fake_adapter([make_tool("fresh")]),
        )

        with patch(
            "mcp_service.discovery.RedisCache.set_object", AsyncMock()
        ) as set_object:
            cached = await _discover_raw_tools(user, isolated_auth=True)
            set_object.assert_not_awaited()
            forced = await _discover_raw_tools(
                user, force_reload=True, isolated_auth=True
            )

        assert [tool.tool.name for tool in cached["src"]] == ["stale"]
        assert [tool.tool.name for tool in forced["src"]] == ["fresh"]
        set_object.assert_awaited_once()
        assert set_object.call_args.kwargs["key"] == (
            f"{ADMIN_CACHE_PREFIX}:{user.user_id}"
        )

    @pytest.mark.asyncio
    @pytest.mark.parametrize("cache_read_fails", [False, True])
    async def test_partial_forced_admin_discovery_does_not_replace_cached_inventory(
        self, cache_read_fails: bool, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        sources = {
            "first": make_source("http://first.example/sse"),
            "second": make_source("http://second.example/sse"),
        }
        monkeypatch.setattr(
            "mcp_service.tools.get_mcp_settings",
            lambda: MCPConfig(sources=sources, cache_ttl=100),
        )
        user = make_user(uid="admin-cache-user")
        warm_cache = {
            "first": [make_cached_tool("old-first")],
            "second": [make_cached_tool("old-second")],
        }
        cache_reader = AsyncMock(return_value=warm_cache)
        if cache_read_fails:
            cache_reader.side_effect = RuntimeError("cache unavailable")
        monkeypatch.setattr("mcp_service.discovery.RedisCache.get_object", cache_reader)
        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_redis",
            AsyncMock(return_value=FakeRedis()),
        )

        def build_connection(
            source_id: str, *_args: Any, **_kwargs: Any
        ) -> FakeClient | None:
            return None if source_id == "second" else FakeClient()

        monkeypatch.setattr("mcp_service.tools.build_mcp_connection", build_connection)
        monkeypatch.setattr(
            "mcp_service.discovery.MCPAdapter",
            lambda _client: fake_adapter([make_tool("fresh-first")]),
        )

        with patch(
            "mcp_service.discovery.RedisCache.set_object", AsyncMock()
        ) as set_object:
            refreshed = await _discover_raw_tools(
                user, force_reload=True, isolated_auth=True
            )

        assert [tool.tool.name for tool in refreshed["first"]] == ["fresh-first"]
        assert "second" not in refreshed
        set_object.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_forced_admin_discovery_returns_result_when_lock_expires_on_release(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        redis = FakeRedis(raise_on_exit=LockNotOwnedError("expired"))
        monkeypatch.setattr(
            "mcp_service.tools.get_mcp_settings",
            lambda: MCPConfig(sources={"src": make_source("http://mcp.example/sse")}),
        )
        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_redis",
            AsyncMock(return_value=redis),
        )
        monkeypatch.setattr(
            "mcp_service.tools.build_mcp_connection",
            lambda *_args, **_kwargs: FakeClient(),
        )
        monkeypatch.setattr(
            "mcp_service.discovery.MCPAdapter",
            lambda _client: fake_adapter([make_tool("fresh")]),
        )

        with patch(
            "mcp_service.discovery.RedisCache.set_object", AsyncMock()
        ) as set_object:
            refreshed = await _discover_raw_tools(
                make_user(uid="admin-cache-user"),
                force_reload=True,
                isolated_auth=True,
            )

        assert [tool.tool.name for tool in refreshed["src"]] == ["fresh"]
        set_object.assert_awaited_once()
        assert redis.raise_on_release_error is False

    @pytest.mark.asyncio
    async def test_forced_admin_discovery_fails_when_lock_timeout_prevents_cache_update(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        source = make_source("http://mcp.example/sse")
        monkeypatch.setattr(
            "mcp_service.tools.get_mcp_settings",
            lambda: MCPConfig(sources={"src": source}, cache_ttl=100),
        )
        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_redis",
            AsyncMock(return_value=FakeRedis(LockError("lock timeout"))),
        )
        sleep = AsyncMock()
        monkeypatch.setattr("mcp_service.discovery.asyncio.sleep", sleep)
        adapter_factory = MagicMock(return_value=fake_adapter([make_tool("fresh")]))
        monkeypatch.setattr("mcp_service.discovery.MCPAdapter", adapter_factory)
        user = make_user(uid="admin-cache-user")

        with patch(
            "mcp_service.discovery.RedisCache.set_object", AsyncMock()
        ) as set_object:
            with pytest.raises(McpToolsRefreshUnavailableError):
                await _discover_raw_tools(user, force_reload=True, isolated_auth=True)

        adapter_factory.assert_not_called()
        set_object.assert_not_awaited()
        sleep.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_fresh_discovery_caches_complete_inventory_but_returns_allowed_tools(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        source = make_source("http://mcp.example/sse", allowed_tools=["allowed"])
        monkeypatch.setattr(
            "mcp_service.tools.get_mcp_settings",
            lambda: MCPConfig(sources={"src": source}, cache_ttl=100),
        )
        monkeypatch.setattr(
            "mcp_service.tools.build_mcp_connection", lambda *_args: FakeClient()
        )
        monkeypatch.setattr(
            "mcp_service.discovery.MCPAdapter",
            lambda _client: fake_adapter([make_tool("allowed"), make_tool("new-tool")]),
        )
        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_redis",
            AsyncMock(return_value=FakeRedis()),
        )

        with patch(
            "mcp_service.discovery.RedisCache.set_object", AsyncMock()
        ) as set_object:
            tools = await mcp_tools.get_tools(make_user(), force_reload=True)

        cached = set_object.call_args.kwargs["obj"]
        assert [tool.name for tool in tools] == ["allowed"]
        assert [tool.tool.name for tool in cached["src"]] == ["allowed", "new-tool"]

    @pytest.mark.asyncio
    async def test_cache_hit_applies_current_policy_without_rediscovery(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        source = make_source("http://mcp.example/sse", allowed_tools=["newly-allowed"])
        monkeypatch.setattr(
            "mcp_service.tools.get_mcp_settings",
            lambda: MCPConfig(sources={"src": source}, cache_ttl=100),
        )
        cached = {
            "src": [make_cached_tool("newly-allowed"), make_cached_tool("denied")]
        }
        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_object",
            AsyncMock(return_value=cached),
        )
        monkeypatch.setattr(
            "mcp_service.tools.build_mcp_connection", lambda *_args: FakeClient()
        )
        adapter = MagicMock(side_effect=AssertionError("cache hit rediscovered tools"))
        monkeypatch.setattr("mcp_service.discovery.MCPAdapter", adapter)

        tools = await mcp_tools.get_tools(make_user())

        assert [tool.name for tool in tools] == ["newly-allowed"]
        adapter.assert_not_called()

    @pytest.mark.asyncio
    async def test_saved_policy_changes_apply_on_cache_hit_without_rediscovery(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        source = make_source("http://mcp.example/sse")
        monkeypatch.setattr(
            "mcp_service.tools.get_mcp_settings",
            lambda: MCPConfig(sources={"src": source}),
        )
        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_object",
            AsyncMock(
                return_value={
                    "src": [make_cached_tool("search"), make_cached_tool("read")]
                }
            ),
        )
        monkeypatch.setattr(
            "mcp_service.tools.build_mcp_connection", lambda *_args: FakeClient()
        )
        adapter = MagicMock(side_effect=AssertionError("cache hit rediscovered tools"))
        monkeypatch.setattr("mcp_service.discovery.MCPAdapter", adapter)
        saved_policy = AsyncMock(side_effect=[{"src": {"search"}}, {"src": set()}])
        monkeypatch.setattr("mcp_service.tools.load_admin_policy_names", saved_policy)

        first = await mcp_tools.get_tools(make_user())
        second = await mcp_tools.get_tools(make_user())

        assert [tool.name for tool in first] == ["search"]
        assert second == []
        assert saved_policy.await_count == 2
        adapter.assert_not_called()

    @pytest.mark.asyncio
    async def test_policy_lookup_failure_prevents_cached_tools_from_being_wrapped(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        source = make_source("http://mcp.example/sse")
        monkeypatch.setattr(
            "mcp_service.tools.get_mcp_settings",
            lambda: MCPConfig(sources={"src": source}),
        )
        cached_tools = {"src": [make_cached_tool("search")]}
        discovery = AsyncMock(return_value=cached_tools)
        monkeypatch.setattr("mcp_service.tools.discover_raw_tools", discovery)
        policy_loader = AsyncMock(side_effect=RuntimeError("database unavailable"))
        monkeypatch.setattr("mcp_service.tools.load_admin_policy_names", policy_loader)
        wrap_tools = AsyncMock(return_value=[])
        monkeypatch.setattr("mcp_service.tools.wrap_raw_tools", wrap_tools)

        with pytest.raises(RuntimeError, match="database unavailable"):
            await mcp_tools.get_tools(make_user())

        discovery.assert_awaited_once()
        policy_loader.assert_awaited_once_with({"src": source})
        wrap_tools.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_policy_database_failure_propagates_instead_of_failing_open(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        class SessionContext:
            async def __aenter__(self) -> object:
                return object()

            async def __aexit__(self, *_args: object) -> None:
                return None

        monkeypatch.setattr(
            PersistanceHelpers,
            "_get_session_factory",
            lambda: lambda: SessionContext(),
        )
        monkeypatch.setattr(
            MCPPolicyRepository,
            "get_policies",
            AsyncMock(side_effect=RuntimeError("database unavailable")),
        )

        with pytest.raises(RuntimeError, match="database unavailable"):
            await load_admin_policy_names(
                {"src": make_source("http://mcp.example/sse")}
            )

    @pytest.mark.asyncio
    async def test_loads_persisted_policy_names_for_configured_sources(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        class SessionContext:
            async def __aenter__(self) -> object:
                return object()

            async def __aexit__(self, *_args: object) -> None:
                return None

        monkeypatch.setattr(
            PersistanceHelpers,
            "_get_session_factory",
            lambda: lambda: SessionContext(),
        )
        get_policies = AsyncMock(
            return_value={"src": MagicMock(allowed_tools=["search", "read"])}
        )
        monkeypatch.setattr(MCPPolicyRepository, "get_policies", get_policies)

        policies = await load_admin_policy_names(
            {"src": make_source("http://mcp.example/sse")}
        )

        assert policies == {"src": {"search", "read"}}
        get_policies.assert_awaited_once_with(["src"])

    @pytest.mark.asyncio
    async def test_no_secret_material_is_cached(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        source = make_source(
            "http://mcp.example/sse",
            forward_token=True,
            forward_auth_override=SECRET_OVERRIDE_VALUE,
            headers={"X-Api-Key": SECRET_HEADER_VALUE},
        )
        monkeypatch.setattr(
            "mcp_service.tools.get_mcp_settings",
            lambda: MCPConfig(sources={"src": source}, cache_ttl=100),
        )
        monkeypatch.setattr(
            "mcp_service.tools.build_mcp_connection", lambda *_args: FakeClient()
        )
        monkeypatch.setattr(
            "mcp_service.discovery.MCPAdapter",
            lambda _client: fake_adapter([make_tool("a")]),
        )
        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_redis",
            AsyncMock(return_value=FakeRedis()),
        )
        with patch(
            "mcp_service.discovery.RedisCache.set_object", AsyncMock()
        ) as set_object:
            await mcp_tools.get_tools(
                make_user(token=FORWARDED_TOKEN_VALUE), force_reload=True
            )

        cached = set_object.call_args.kwargs["obj"]
        dumped = cloudpickle.dumps(cached)
        assert SECRET_HEADER_VALUE.encode() not in dumped
        assert SECRET_OVERRIDE_VALUE.encode() not in dumped
        assert FORWARDED_TOKEN_VALUE.encode() not in dumped

    @pytest.mark.asyncio
    async def test_discovery_failure_logs_do_not_expose_mcp_secrets(
        self,
        monkeypatch: pytest.MonkeyPatch,
        caplog: pytest.LogCaptureFixture,
    ) -> None:
        url_secret = "supersecreturlquery987"
        source_url = f"https://mcp.example/sse?api_key={url_secret}"
        source = make_source(
            source_url,
            forward_token=True,
            forward_auth_override=SECRET_OVERRIDE_VALUE,
            headers={"X-Api-Key": SECRET_HEADER_VALUE},
        )
        monkeypatch.setattr(
            "mcp_service.tools.get_mcp_settings",
            lambda: MCPConfig(sources={"src": source}, cache_ttl=100),
        )
        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_redis",
            AsyncMock(return_value=FakeRedis()),
        )
        monkeypatch.setattr("mcp_service.discovery.RedisCache.set_object", AsyncMock())
        sensitive_error = (
            f"Request failed for {source_url}: {SECRET_HEADER_VALUE}, "
            f"{SECRET_OVERRIDE_VALUE}, {FORWARDED_TOKEN_VALUE}"
        )

        @asynccontextmanager
        async def failing_adapter(_client: Any) -> AsyncGenerator[Any]:
            class Adapter:
                async def __aenter__(self) -> "Adapter":
                    return self

                async def __aexit__(self, *_args: Any) -> None:
                    return None

                async def list_tools(self) -> list[StructuredTool]:
                    raise RuntimeError(sensitive_error)

            yield Adapter()

        monkeypatch.setattr(
            "mcp_service.discovery.MCPAdapter", lambda _client: failing_adapter(_client)
        )

        user = make_user(token=FORWARDED_TOKEN_VALUE)
        with caplog.at_level(logging.DEBUG):
            await mcp_tools.get_tools(user, force_reload=True)

            def fail_connection(*_args: Any, **_kwargs: Any) -> None:
                raise RuntimeError(sensitive_error)

            monkeypatch.setattr(
                "mcp_service.tools.build_mcp_connection", fail_connection
            )
            await _wrap_raw_tools({"src": [make_cached_tool()]}, user, {"src": source})

            async def fail_tool_wrap(*_args: Any, **_kwargs: Any) -> None:
                raise RuntimeError(sensitive_error)

            monkeypatch.setattr(
                "mcp_service.tools.build_mcp_connection", lambda *_args: FakeClient()
            )
            monkeypatch.setattr("mcp_service.tools.as_langchain_tool", fail_tool_wrap)
            await _wrap_raw_tools({"src": [make_cached_tool()]}, user, {"src": source})

        for secret in (
            source_url,
            url_secret,
            SECRET_HEADER_VALUE,
            SECRET_OVERRIDE_VALUE,
            FORWARDED_TOKEN_VALUE,
        ):
            assert secret not in caplog.text

    @pytest.mark.asyncio
    async def test_partial_failure_uses_short_ttl(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        good = make_source("http://good/sse")
        bad = make_source("http://bad/sse")
        monkeypatch.setattr(
            "mcp_service.tools.get_mcp_settings",
            lambda: MCPConfig(sources={"good": good, "bad": bad}, cache_ttl=100),
        )

        def build(source_id: str, *_args: Any) -> FakeClient:
            if source_id == "bad":
                raise RuntimeError("failed")
            return FakeClient()

        monkeypatch.setattr("mcp_service.tools.build_mcp_connection", build)
        monkeypatch.setattr(
            "mcp_service.discovery.MCPAdapter",
            lambda _client: fake_adapter([make_tool("a")]),
        )
        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_redis",
            AsyncMock(return_value=FakeRedis()),
        )
        with patch(
            "mcp_service.discovery.RedisCache.set_object", AsyncMock()
        ) as set_object:
            tools = await mcp_tools.get_tools(make_user(), force_reload=True)

        assert len(tools) == 1
        assert set_object.call_args.kwargs["ttl"] == 60
        assert list(set_object.call_args.kwargs["obj"]) == ["good"]

    @pytest.mark.asyncio
    async def test_all_sources_fail_without_caching(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        source = make_source("http://bad/sse")
        monkeypatch.setattr(
            "mcp_service.tools.get_mcp_settings",
            lambda: MCPConfig(sources={"bad": source}, cache_ttl=100),
        )
        monkeypatch.setattr(
            "mcp_service.tools.build_mcp_connection",
            lambda *_args: (_ for _ in ()).throw(RuntimeError("failed")),
        )
        monkeypatch.setattr(
            "mcp_service.discovery.RedisCache.get_redis",
            AsyncMock(return_value=FakeRedis()),
        )
        with patch(
            "mcp_service.discovery.RedisCache.set_object", AsyncMock()
        ) as set_object:
            assert await mcp_tools.get_tools(make_user(), force_reload=True) == []
        set_object.assert_not_called()

    @pytest.mark.asyncio
    async def test_cache_hit_rebuilds_live_client(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        source = make_source("http://mcp.example/sse", forward_token=True)
        monkeypatch.setattr(
            "mcp_service.tools.get_mcp_settings",
            lambda: MCPConfig(sources={"src": source}, cache_ttl=100),
        )
        cached = {"src": [make_cached_tool("a")]}
        build = patch(
            "mcp_service.tools.build_mcp_connection", return_value=FakeClient()
        )
        with (
            build as build_connection,
            patch(
                "mcp_service.discovery.RedisCache.get_object",
                AsyncMock(return_value=cached),
            ),
        ):
            tools = await mcp_tools.get_tools(make_user())

        assert len(tools) == 1
        build_connection.assert_called_once()
