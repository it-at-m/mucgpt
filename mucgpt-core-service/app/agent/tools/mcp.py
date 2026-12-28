from typing import Any

from langchain_core.tools import BaseTool

from agent.tools import mcp_adapter
from config.settings import get_mcp_settings
from core.auth_models import AuthenticationResult
from core.cache import RedisCache as RedisCache
from core.logtools import getLogger
from core.persistance_helpers import PersistanceHelpers
from mcp_service.cache import ADMIN_CACHE_PREFIX, ORDINARY_CACHE_PREFIX
from mcp_service.config import MCPSourceConfig, MCPToolOverride
from mcp_service.connections import build_mcp_connection
from mcp_service.discovery import (
    McpToolsRefreshUnavailableError as McpToolsRefreshUnavailableError,
)
from mcp_service.discovery import (
    discover_raw_tools,
    to_cached_tool,
)
from mcp_service.models import CachedMCPTool
from mcp_service.policy_repository import MCPPolicyRepository


class McpLoader:
    # Compatibility aliases for existing call sites during the staged refactor.
    _CACHE_PREFIX = ORDINARY_CACHE_PREFIX
    _ADMIN_CACHE_PREFIX = ADMIN_CACHE_PREFIX
    _logger = getLogger(name="mucgpt-core-mcp-loader")
    _mcp_settings = get_mcp_settings()

    @staticmethod
    async def load_mcp_tools(
        user_info: AuthenticationResult,
        force_reload: bool | None = None,
    ) -> list[BaseTool]:
        """
        Load MCP tools for a given user and cache them.
        - Avoid caching partial results for full TTL after per-source failures.
        - Avoid returning [] during cache warm-up; wait briefly and, if needed, do an uncached load.
        - Support configurable forced reload (bypass cache reads) via config or per-call override.
        """
        sources = McpLoader._mcp_settings.sources or {}
        McpLoader._logger.debug(
            f"Configured MCP sources: {list(sources.keys()) if sources else []}"
        )

        if not sources:
            return []

        raw_by_source = await McpLoader._load_raw_tools(
            user_info=user_info,
            force_reload=force_reload,
        )
        admin_policies = await McpLoader._load_admin_policy_names(sources)
        return await McpLoader._wrap_raw_tools(
            raw_by_source, user_info, sources, admin_policies
        )

    @staticmethod
    async def _load_admin_policy_names(
        sources: dict[str, MCPSourceConfig],
    ) -> dict[str, set[str]]:
        """Load saved allowlists for the current configured-source set.

        Database errors deliberately propagate: returning tools without applying
        administrative policy would fail open.
        """
        factory = PersistanceHelpers._get_session_factory()
        async with factory() as session:
            policies = await MCPPolicyRepository(session).get_policies(list(sources))
        return {
            source_id: set(policy.allowed_tools)
            for source_id, policy in policies.items()
        }

    @staticmethod
    async def load_admin_raw_tools(
        user_info: AuthenticationResult,
        force_reload: bool | None = None,
    ) -> dict[str, list[CachedMCPTool]]:
        """Discover metadata for an administrator without creating executable tools.

        Admin discovery uses the same raw metadata cache and locking behavior, but
        its own cache namespace and an isolated forwarded-token provider. Its
        results therefore cannot be consumed by ordinary tool loading.
        """
        return await McpLoader._load_raw_tools(
            user_info=user_info,
            force_reload=force_reload,
            isolated_auth=True,
        )

    @staticmethod
    async def _load_raw_tools(
        user_info: AuthenticationResult,
        force_reload: bool | None = None,
        isolated_auth: bool = False,
    ) -> dict[str, list[CachedMCPTool]]:
        return await discover_raw_tools(
            user_info=user_info,
            settings=McpLoader._mcp_settings,
            connection_builder=McpLoader._build_connection,
            admin=isolated_auth,
            force_reload=force_reload,
        )

    @staticmethod
    def _build_connection(
        source_id: str,
        source_cfg: MCPSourceConfig,
        user_info: AuthenticationResult,
        isolated_auth: bool = False,
    ) -> Any | None:
        """Keep the loader seam while MCP owns all live connection construction."""
        return build_mcp_connection(
            source_id, source_cfg, user_info, isolated_auth=isolated_auth
        )

    @staticmethod
    def _to_cached_tool(tool: BaseTool, server_info: Any | None) -> CachedMCPTool:
        """Compatibility shim; metadata conversion is owned by MCP discovery."""
        return to_cached_tool(tool, server_info)

    @staticmethod
    def _apply_tool_customizations(
        wrapped_tool: BaseTool,
        source_id: str,
        source_config: MCPSourceConfig,
    ) -> None:
        """Compatibility shim; MCP policy adaptation lives in mcp_adapter."""
        mcp_adapter.apply_tool_customizations(wrapped_tool, source_id, source_config)

    @staticmethod
    async def _wrap_raw_tools(
        raw_by_source: dict[str, list[CachedMCPTool]],
        user_info: AuthenticationResult,
        sources: dict[str, MCPSourceConfig],
        admin_policies: dict[str, set[str]] | None = None,
    ) -> list[BaseTool]:
        """Compatibility shim; agent tool construction lives in mcp_adapter."""
        return await mcp_adapter.wrap_raw_tools(
            raw_by_source,
            user_info,
            sources,
            connection_builder=McpLoader._build_connection,
            admin_policies=admin_policies,
        )

    @staticmethod
    def _restore_server_metadata(
        wrapped_tool: BaseTool, server_info: dict[str, Any] | None
    ) -> None:
        """Compatibility shim for MCP server metadata restoration."""
        mcp_adapter.restore_server_metadata(wrapped_tool, server_info)

    @staticmethod
    def _resolve_group(
        source_id: str,
        source_config: MCPSourceConfig,
        tool_override: MCPToolOverride | None,
    ) -> str:
        """Compatibility shim for shared MCP group resolution."""
        return mcp_adapter.resolve_mcp_tool_group(
            source_id, source_config, tool_override
        )

    @staticmethod
    def _resolve_approval(
        source_config: MCPSourceConfig,
        tool_override: MCPToolOverride | None,
    ) -> dict[str, object]:
        """Compatibility shim for approval and classification resolution."""
        return mcp_adapter.resolve_approval_metadata(source_config, tool_override)

    @staticmethod
    def _warn_about_unknown_overrides(
        source_id: str, source_config: MCPSourceConfig, raw_tools: list[CachedMCPTool]
    ) -> None:
        """Compatibility shim for warnings about unmatched tool overrides."""
        mcp_adapter.warn_about_unknown_overrides(source_id, source_config, raw_tools)
