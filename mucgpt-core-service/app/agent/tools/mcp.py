from typing import Any

from langchain.mcp import as_langchain_tool
from langchain_core.tools import BaseTool

from agent.tools.approval import approval_metadata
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
        """Apply description overrides and group metadata to a wrapped MCP tool in place."""
        tool_override = next(
            (
                override
                for override in source_config.overrides or []
                if override.name == wrapped_tool.name
            ),
            None,
        )
        custom_desc = tool_override.description if tool_override else None

        existing_metadata = dict(getattr(wrapped_tool, "metadata", {}) or {})
        old_description = existing_metadata.pop("description", None)
        # No configured limit falls through to the shared default in
        # tool_run_limit_middleware. Preserve an explicit null as unlimited.
        existing_metadata.pop("run_limit", None)

        metadata = {
            **existing_metadata,
            "mcp_source": source_id,
            "mcp_group": McpLoader._resolve_group(
                source_id=source_id,
                source_config=source_config,
                tool_override=tool_override,
            ),
            **McpLoader._resolve_approval(source_config, tool_override),
        }
        if tool_override is not None and "run_limit" in tool_override.model_fields_set:
            metadata["run_limit"] = tool_override.run_limit
        elif "run_limit" in source_config.model_fields_set:
            metadata["run_limit"] = source_config.run_limit

        if custom_desc:
            metadata["description"] = custom_desc
            wrapped_tool.description = custom_desc
        elif old_description:
            metadata["description"] = old_description
            wrapped_tool.description = old_description

        wrapped_tool.metadata = metadata

    @staticmethod
    async def _wrap_raw_tools(
        raw_by_source: dict[str, list[CachedMCPTool]],
        user_info: AuthenticationResult,
        sources: dict[str, MCPSourceConfig],
        admin_policies: dict[str, set[str]] | None = None,
    ) -> list[BaseTool]:
        """Turn cached-or-fresh raw tool metadata into live, invocable LangChain tools.

        Runs on every return path (cache hit, fresh fetch, lock-wait fallback) since the
        connection/auth attached here is always rebuilt live and never itself cached.
        """
        tools: list[BaseTool] = []

        for source_id, raw_tools in raw_by_source.items():
            source_cfg = sources.get(source_id)
            if source_cfg is None:
                McpLoader._logger.warning(
                    f"Cached MCP source '{source_id}' is no longer configured; skipping"
                )
                continue

            McpLoader._warn_about_unknown_overrides(source_id, source_cfg, raw_tools)

            if source_cfg.allowed_tools is not None:
                allowed_tools = set(source_cfg.allowed_tools)
                raw_tools = [
                    cached_tool
                    for cached_tool in raw_tools
                    if cached_tool.tool.name in allowed_tools
                ]
                if not raw_tools:
                    continue

            admin_allowed_tools = (admin_policies or {}).get(source_id)
            if admin_allowed_tools is not None:
                raw_tools = [
                    cached_tool
                    for cached_tool in raw_tools
                    if cached_tool.tool.name in admin_allowed_tools
                ]
                if not raw_tools:
                    continue

            try:
                client = McpLoader._build_connection(source_id, source_cfg, user_info)
                if client is None:
                    continue
            except Exception as e:
                # Client/transport errors can embed configured URLs or credentials.
                McpLoader._logger.error(
                    f"Failed to configure MCP connection for '{source_id}' while "
                    f"wrapping cached tools (error type: {type(e).__name__})"
                )
                continue

            for cached_tool in raw_tools:
                try:
                    wrapped_tool = await as_langchain_tool(cached_tool.tool, client)
                    McpLoader._restore_server_metadata(
                        wrapped_tool, cached_tool.server_info
                    )
                    McpLoader._apply_tool_customizations(
                        wrapped_tool, source_id, source_cfg
                    )
                    tools.append(wrapped_tool)
                except Exception as e:
                    McpLoader._logger.error(
                        f"Failed to wrap cached MCP tool '{cached_tool.tool.name}' from "
                        f"'{source_id}' (error type: {type(e).__name__})"
                    )

        return tools

    @staticmethod
    def _restore_server_metadata(
        wrapped_tool: BaseTool, server_info: dict[str, Any] | None
    ) -> None:
        """Restore server identity captured during discovery without reconnecting."""
        if server_info is None:
            return

        metadata = dict(getattr(wrapped_tool, "metadata", {}) or {})
        mcp_metadata = dict(metadata.get("mcp") or {})
        mcp_metadata["server"] = server_info
        metadata["mcp"] = mcp_metadata
        wrapped_tool.metadata = metadata

    @staticmethod
    def _resolve_group(
        source_id: str,
        source_config: MCPSourceConfig,
        tool_override: MCPToolOverride | None,
    ) -> str:
        """Resolve a tool group: its override, then the source group, then the source id.

        Every MCP tool belongs to a group because users only ever see and select groups.
        """
        override_group = getattr(tool_override, "group", None)
        return override_group or source_config.group or source_id

    @staticmethod
    def _resolve_approval(
        source_config: MCPSourceConfig,
        tool_override: MCPToolOverride | None,
    ) -> dict[str, object]:
        """Resolve approval and data classification: the override's value, else the source's.

        `require_approval` is compared with `is None` so that an override can set it to False.
        """
        require_approval = getattr(tool_override, "require_approval", None)
        classification = getattr(tool_override, "data_classification", None)
        return approval_metadata(
            require_approval=(
                source_config.require_approval
                if require_approval is None
                else require_approval
            ),
            data_classification=classification or source_config.data_classification,
        )

    @staticmethod
    def _warn_about_unknown_overrides(
        source_id: str, source_config: MCPSourceConfig, raw_tools: list[CachedMCPTool]
    ) -> None:
        tool_names = {raw_tool.tool.name for raw_tool in raw_tools}
        for override in source_config.overrides or []:
            if override.name not in tool_names:
                McpLoader._logger.warning(
                    f"MCP source '{source_id}' has an override for unknown tool "
                    f"'{override.name}'; it has no effect"
                )
