"""Temporary compatibility facade for MCP admin routes and legacy callers.

Agent tool construction lives in :mod:`mcp_service.tools`; the admin inventory
route remains here until its business logic moves in the next refactor step.
"""

from typing import Any

from langchain_core.tools import BaseTool

from config.settings import get_mcp_settings
from core.auth_models import AuthenticationResult
from core.cache import RedisCache as RedisCache
from core.logtools import getLogger
from mcp_service import tools as mcp_tools
from mcp_service.cache import ADMIN_CACHE_PREFIX, ORDINARY_CACHE_PREFIX
from mcp_service.config import MCPSourceConfig, MCPToolOverride
from mcp_service.connections import build_mcp_connection
from mcp_service.discovery import (
    McpToolsRefreshUnavailableError as McpToolsRefreshUnavailableError,
)
from mcp_service.discovery import discover_raw_tools, to_cached_tool
from mcp_service.models import CachedMCPTool


class McpLoader:
    """Compatibility methods; MCP implementation is owned by ``mcp_service``."""

    _CACHE_PREFIX = ORDINARY_CACHE_PREFIX
    _ADMIN_CACHE_PREFIX = ADMIN_CACHE_PREFIX
    _logger = getLogger(name="mucgpt-core-mcp-loader")
    _mcp_settings = get_mcp_settings()

    @staticmethod
    async def load_mcp_tools(
        user_info: AuthenticationResult,
        force_reload: bool | None = None,
    ) -> list[BaseTool]:
        """Compatibility wrapper around the MCP feature area's tool operation."""
        return await mcp_tools._get_tools(
            user_info,
            settings=McpLoader._mcp_settings,
            force_reload=force_reload,
            connection_builder=McpLoader._build_connection,
            policy_loader=McpLoader._load_admin_policy_names,
        )

    @staticmethod
    async def _load_admin_policy_names(
        sources: dict[str, MCPSourceConfig],
    ) -> dict[str, set[str]]:
        return await mcp_tools.load_admin_policy_names(sources)

    @staticmethod
    async def load_admin_raw_tools(
        user_info: AuthenticationResult,
        force_reload: bool | None = None,
    ) -> dict[str, list[CachedMCPTool]]:
        """Discover secret-free admin inventory in its isolated cache namespace."""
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
        return build_mcp_connection(
            source_id, source_cfg, user_info, isolated_auth=isolated_auth
        )

    @staticmethod
    def _to_cached_tool(tool: BaseTool, server_info: Any | None) -> CachedMCPTool:
        return to_cached_tool(tool, server_info)

    @staticmethod
    def _apply_tool_customizations(
        wrapped_tool: BaseTool,
        source_id: str,
        source_config: MCPSourceConfig,
    ) -> None:
        mcp_tools.apply_tool_customizations(wrapped_tool, source_id, source_config)

    @staticmethod
    async def _wrap_raw_tools(
        raw_by_source: dict[str, list[CachedMCPTool]],
        user_info: AuthenticationResult,
        sources: dict[str, MCPSourceConfig],
        admin_policies: dict[str, set[str]] | None = None,
    ) -> list[BaseTool]:
        return await mcp_tools.wrap_raw_tools(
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
        mcp_tools.restore_server_metadata(wrapped_tool, server_info)

    @staticmethod
    def _resolve_group(
        source_id: str,
        source_config: MCPSourceConfig,
        tool_override: MCPToolOverride | None,
    ) -> str:
        return mcp_tools.resolve_mcp_tool_group(source_id, source_config, tool_override)

    @staticmethod
    def _resolve_approval(
        source_config: MCPSourceConfig,
        tool_override: MCPToolOverride | None,
    ) -> dict[str, object]:
        return mcp_tools.resolve_approval_metadata(source_config, tool_override)

    @staticmethod
    def _warn_about_unknown_overrides(
        source_id: str, source_config: MCPSourceConfig, raw_tools: list[CachedMCPTool]
    ) -> None:
        mcp_tools.warn_about_unknown_overrides(source_id, source_config, raw_tools)
