"""Administrative MCP inventory and policy operations."""

from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from config.settings import get_mcp_settings
from core.auth_models import AuthenticationResult
from core.logtools import getLogger
from core.persistance_helpers import PersistanceHelpers
from mcp_service.config import MCPSourceConfig, MCPToolOverride
from mcp_service.connections import build_mcp_connection
from mcp_service.discovery import discover_raw_tools
from mcp_service.models import CachedMCPTool
from mcp_service.policy_repository import MCPPolicyRepository
from mcp_service.tools import resolve_mcp_tool_group

_logger = getLogger(name="mucgpt-core-mcp-policy")


class McpAdminSourceNotFoundError(LookupError):
    """Raised when an administrative policy targets an unconfigured source."""


class McpAdminIdentityRequiredError(ValueError):
    """Raised when a policy update has no attributable administrator identity."""


@dataclass(frozen=True)
class AdminMCPToolInventory:
    name: str
    group: str
    description: str
    deployment_permitted: bool
    admin_permitted: bool
    permitted: bool


@dataclass(frozen=True)
class AdminMCPSourceInventory:
    id: str
    group: str
    display_name: str | None
    discovery_status: Literal["available", "unavailable"]
    allowlist_configured: bool
    admin_policy_configured: bool
    admin_allowed_tools: list[str] | None
    policy_updated_at: datetime | None
    policy_updated_by: str | None
    tools: list[AdminMCPToolInventory]
    missing_allowed_tools: list[str] | None
    missing_admin_allowed_tools: list[str] | None


async def list_admin_mcp_inventory(
    user_info: AuthenticationResult,
    force_reload: bool | None = None,
) -> list[AdminMCPSourceInventory]:
    """Return discovered inventory combined with current deployment/admin policy."""
    settings = get_mcp_settings()
    sources = settings.sources or {}
    raw_by_source = await discover_raw_tools(
        user_info=user_info,
        settings=settings,
        connection_builder=build_mcp_connection,
        admin=True,
        force_reload=force_reload,
    )

    factory = PersistanceHelpers._get_session_factory()
    async with factory() as session:
        policies = await MCPPolicyRepository(session).get_policies(list(sources))

    inventory: list[AdminMCPSourceInventory] = []
    for source_id, source_config in sorted(sources.items()):
        discovered = raw_by_source.get(source_id)
        available = discovered is not None
        source_tools = discovered or []
        discovered_names = {cached_tool.tool.name for cached_tool in source_tools}
        allowed_names = (
            set(source_config.allowed_tools)
            if source_config.allowed_tools is not None
            else None
        )
        overrides = {
            override.name: override for override in source_config.overrides or []
        }
        policy = policies.get(source_id)
        admin_allowed_names = set(policy.allowed_tools) if policy is not None else None
        display_name = next(
            (
                cached_tool.server_info.get("name")
                for cached_tool in source_tools
                if cached_tool.server_info
                and isinstance(cached_tool.server_info.get("name"), str)
                and cached_tool.server_info["name"].strip()
            ),
            None,
        )

        tools = [
            _tool_inventory(
                source_id,
                source_config,
                cached_tool,
                overrides.get(cached_tool.tool.name),
                allowed_names,
                admin_allowed_names,
            )
            for cached_tool in source_tools
        ]
        inventory.append(
            AdminMCPSourceInventory(
                id=source_id,
                group=resolve_mcp_tool_group(source_id, source_config, None),
                display_name=display_name,
                discovery_status="available" if available else "unavailable",
                allowlist_configured=allowed_names is not None,
                admin_policy_configured=policy is not None,
                admin_allowed_tools=(
                    policy.allowed_tools if policy is not None else None
                ),
                policy_updated_at=policy.updated_at if policy is not None else None,
                policy_updated_by=policy.updated_by if policy is not None else None,
                tools=tools,
                missing_allowed_tools=(
                    sorted(allowed_names - discovered_names)
                    if available and allowed_names is not None
                    else None
                ),
                missing_admin_allowed_tools=(
                    sorted(admin_allowed_names - discovered_names)
                    if available and admin_allowed_names is not None
                    else None
                ),
            )
        )

    return inventory


def _tool_inventory(
    source_id: str,
    source_config: MCPSourceConfig,
    cached_tool: CachedMCPTool,
    override: MCPToolOverride | None,
    allowed_names: set[str] | None,
    admin_allowed_names: set[str] | None,
) -> AdminMCPToolInventory:
    name = cached_tool.tool.name
    deployment_permitted = allowed_names is None or name in allowed_names
    admin_permitted = admin_allowed_names is None or name in admin_allowed_names
    return AdminMCPToolInventory(
        name=name,
        group=resolve_mcp_tool_group(source_id, source_config, override),
        description=cached_tool.tool.description or "",
        deployment_permitted=deployment_permitted,
        admin_permitted=admin_permitted,
        permitted=deployment_permitted and admin_permitted,
    )


async def replace_admin_mcp_policy(
    source_id: str,
    allowed_tools: list[str],
    admin_id: str | None,
) -> bool:
    """Replace a configured source's allowlist atomically.

    The session factory owns the transaction boundary here, matching the admin
    endpoint's existing atomic update behavior.
    """
    sources = get_mcp_settings().sources or {}
    if source_id not in sources:
        raise McpAdminSourceNotFoundError(source_id)
    if not admin_id or not admin_id.strip():
        raise McpAdminIdentityRequiredError

    factory = PersistanceHelpers._get_session_factory()
    async with factory.begin() as session:
        changed = await MCPPolicyRepository(session).set_policy(
            source_id, allowed_tools, admin_id
        )

    _logger.info(
        "Administrator MCP tool policy %s for source '%s' by user '%s' (%s tools)",
        "updated" if changed else "unchanged",
        source_id,
        admin_id,
        len(allowed_tools),
    )
    return changed


__all__ = [
    "AdminMCPSourceInventory",
    "AdminMCPToolInventory",
    "McpAdminIdentityRequiredError",
    "McpAdminSourceNotFoundError",
    "list_admin_mcp_inventory",
    "replace_admin_mcp_policy",
]
