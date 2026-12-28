"""Adapt discovered MCP metadata into policy-aware agent tools."""

from collections.abc import Callable
from typing import Any

from langchain.mcp import as_langchain_tool
from langchain_core.tools import BaseTool

from agent.tools.approval import approval_metadata
from core.auth_models import AuthenticationResult
from core.logtools import getLogger
from mcp_service.config import MCPSourceConfig, MCPToolOverride
from mcp_service.models import CachedMCPTool

_logger = getLogger(name="mucgpt-core-mcp-adapter")
ConnectionBuilder = Callable[[str, MCPSourceConfig, AuthenticationResult], Any | None]


def resolve_mcp_tool_group(
    source_id: str,
    source_config: MCPSourceConfig,
    tool_override: MCPToolOverride | None,
) -> str:
    """Resolve a tool group: its override, then the source group, then source id."""
    override_group = tool_override.group if tool_override is not None else None
    return override_group or source_config.group or source_id


def resolve_approval_metadata(
    source_config: MCPSourceConfig,
    tool_override: MCPToolOverride | None,
) -> dict[str, object]:
    """Resolve approval and data classification from the tool override or source."""
    require_approval = (
        tool_override.require_approval
        if tool_override is not None and tool_override.require_approval is not None
        else source_config.require_approval
    )
    classification = (
        tool_override.data_classification
        if tool_override is not None and tool_override.data_classification is not None
        else source_config.data_classification
    )
    return approval_metadata(
        require_approval=require_approval,
        data_classification=classification,
    )


def apply_tool_customizations(
    wrapped_tool: BaseTool,
    source_id: str,
    source_config: MCPSourceConfig,
) -> None:
    """Apply configured description, group, approval, classification and run limit."""
    tool_override = next(
        (
            override
            for override in source_config.overrides or []
            if override.name == wrapped_tool.name
        ),
        None,
    )
    custom_description = tool_override.description if tool_override else None

    metadata = dict(getattr(wrapped_tool, "metadata", {}) or {})
    original_description = metadata.pop("description", None)
    # Tool run limits are owned by configuration; the middleware supplies its
    # shared default only when neither source nor tool specifies one.
    metadata.pop("run_limit", None)
    metadata.update(
        {
            "mcp_source": source_id,
            "mcp_group": resolve_mcp_tool_group(
                source_id, source_config, tool_override
            ),
            **resolve_approval_metadata(source_config, tool_override),
        }
    )

    if tool_override is not None and "run_limit" in tool_override.model_fields_set:
        metadata["run_limit"] = tool_override.run_limit
    elif "run_limit" in source_config.model_fields_set:
        metadata["run_limit"] = source_config.run_limit

    description = custom_description or original_description
    if description:
        metadata["description"] = description
        wrapped_tool.description = description

    wrapped_tool.metadata = metadata


def restore_server_metadata(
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


def warn_about_unknown_overrides(
    source_id: str,
    source_config: MCPSourceConfig,
    raw_tools: list[CachedMCPTool],
) -> None:
    """Warn when configured tool overrides do not match discovered tool names."""
    tool_names = {raw_tool.tool.name for raw_tool in raw_tools}
    for override in source_config.overrides or []:
        if override.name not in tool_names:
            _logger.warning(
                f"MCP source '{source_id}' has an override for unknown tool "
                f"'{override.name}'; it has no effect"
            )


async def wrap_raw_tools(
    raw_by_source: dict[str, list[CachedMCPTool]],
    user_info: AuthenticationResult,
    sources: dict[str, MCPSourceConfig],
    *,
    connection_builder: ConnectionBuilder,
    admin_policies: dict[str, set[str]] | None = None,
) -> list[BaseTool]:
    """Build live agent tools from cached metadata and apply all configured policies.

    Connections are rebuilt from the current user and source configuration on each
    call; only secret-free tool metadata is retained in the discovery cache.
    """
    tools: list[BaseTool] = []

    for source_id, raw_tools in raw_by_source.items():
        source_config = sources.get(source_id)
        if source_config is None:
            _logger.warning(
                f"Cached MCP source '{source_id}' is no longer configured; skipping"
            )
            continue

        warn_about_unknown_overrides(source_id, source_config, raw_tools)

        if source_config.allowed_tools is not None:
            allowed_tools = set(source_config.allowed_tools)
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
            client = connection_builder(source_id, source_config, user_info)
            if client is None:
                continue
        except Exception as exc:
            # Connection errors may include configured URLs or credential values.
            _logger.error(
                f"Failed to configure MCP connection for '{source_id}' while "
                f"wrapping cached tools (error type: {type(exc).__name__})"
            )
            continue

        for cached_tool in raw_tools:
            try:
                wrapped_tool = await as_langchain_tool(cached_tool.tool, client)
                restore_server_metadata(wrapped_tool, cached_tool.server_info)
                apply_tool_customizations(wrapped_tool, source_id, source_config)
                tools.append(wrapped_tool)
            except Exception as exc:
                _logger.error(
                    f"Failed to wrap cached MCP tool '{cached_tool.tool.name}' from "
                    f"'{source_id}' (error type: {type(exc).__name__})"
                )

    return tools
