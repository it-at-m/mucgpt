from fastapi import APIRouter, Depends, HTTPException, Response

from agent.tools.mcp import McpLoader, McpToolsRefreshUnavailableError
from agent.tools.mcp_adapter import resolve_mcp_tool_group
from agent.tools.tool_metadata import list_tool_metadata
from api.api_models import (
    AdminMCPSourceInfo,
    AdminMCPSourceListResponse,
    AdminMCPToolInfo,
    AdminMCPToolPolicyRequest,
    ToolListResponse,
)
from config.settings import get_settings
from core.auth import authenticate_user, require_admin
from core.auth_models import AuthenticationResult
from core.logtools import getLogger
from core.persistance_helpers import PersistanceHelpers
from mcp_service.policy_repository import MCPPolicyRepository

router = APIRouter(prefix="/v1")

settings = get_settings()
logger = getLogger(name="mucgpt-core-mcp-policy")


@router.get(
    "/tools",
    summary="List available tools",
    description="Get a list of all available tool names/ids and details.",
    response_model=ToolListResponse,
    responses={200: {"description": "Successful Response"}},
)
async def list_tools(
    user_info=Depends(authenticate_user),
    lang: str = "deutsch",
    force_reload: bool = False,
) -> ToolListResponse:
    """
    Returns a list of all available tools with details, without requiring model initialization.

        Args:
        :param user_info: Authenticated user
        :param lang: Language for tool metadata. Supported: deutsch, english, français, bairisch, українська
        :param force_reload: If true, bypass cache and force-refresh MCP tools for this request
    """
    return await list_tool_metadata(
        lang=lang, user_info=user_info, force_reload=force_reload
    )


@router.get(
    "/admin/mcp/sources",
    summary="List configured MCP sources and discovered tools",
    description="Return a read-only MCP inventory for administrators.",
    response_model=AdminMCPSourceListResponse,
    tags=["Admin"],
)
async def list_admin_mcp_sources(
    user_info: AuthenticationResult = Depends(require_admin),
    force_reload: bool | None = None,
) -> AdminMCPSourceListResponse:
    """Return discovery and policy state without creating executable tools.

    Args:
    :param user_info: Authenticated administrator
    :param force_reload: If true, rediscover tools instead of reading the admin cache; omitted uses the configured default
    """
    sources = McpLoader._mcp_settings.sources or {}
    try:
        raw_by_source = await McpLoader.load_admin_raw_tools(
            user_info, force_reload=force_reload
        )
    except McpToolsRefreshUnavailableError as exc:
        raise HTTPException(
            status_code=503,
            detail="MCP tool inventory refresh is temporarily unavailable; retry the request.",
        ) from exc
    factory = PersistanceHelpers._get_session_factory()
    async with factory() as session:
        policies = await MCPPolicyRepository(session).get_policies(list(sources))
    inventory: list[AdminMCPSourceInfo] = []

    for source_id, source_config in sorted(sources.items()):
        discovered = raw_by_source.get(source_id)
        available = discovered is not None
        allowed_names = (
            set(source_config.allowed_tools)
            if source_config.allowed_tools is not None
            else None
        )
        discovered_names = {cached_tool.tool.name for cached_tool in discovered or []}
        overrides = {
            override.name: override for override in source_config.overrides or []
        }
        policy = policies.get(source_id)
        admin_allowed_names = set(policy.allowed_tools) if policy is not None else None
        display_name = next(
            (
                cached_tool.server_info.get("name")
                for cached_tool in discovered or []
                if cached_tool.server_info
                and isinstance(cached_tool.server_info.get("name"), str)
                and cached_tool.server_info["name"].strip()
            ),
            None,
        )
        inventory.append(
            AdminMCPSourceInfo(
                id=source_id,
                group=resolve_mcp_tool_group(source_id, source_config, None),
                display_name=display_name,
                discovery_status="available" if available else "unavailable",
                allowlist_configured=allowed_names is not None,
                admin_policy_configured=policy is not None,
                admin_allowed_tools=(
                    policy.allowed_tools if policy is not None else None
                ),
                policy_updated_at=(policy.updated_at if policy is not None else None),
                policy_updated_by=(policy.updated_by if policy is not None else None),
                tools=[
                    AdminMCPToolInfo(
                        name=cached_tool.tool.name,
                        group=resolve_mcp_tool_group(
                            source_id,
                            source_config,
                            overrides.get(cached_tool.tool.name),
                        ),
                        description=cached_tool.tool.description or "",
                        deployment_permitted=(
                            allowed_names is None
                            or cached_tool.tool.name in allowed_names
                        ),
                        admin_permitted=(
                            admin_allowed_names is None
                            or cached_tool.tool.name in admin_allowed_names
                        ),
                        permitted=(
                            (
                                allowed_names is None
                                or cached_tool.tool.name in allowed_names
                            )
                            and (
                                admin_allowed_names is None
                                or cached_tool.tool.name in admin_allowed_names
                            )
                        ),
                    )
                    for cached_tool in discovered or []
                ],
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

    return AdminMCPSourceListResponse(sources=inventory)


@router.put(
    "/admin/mcp/sources/{source_id:path}/tools",
    summary="Replace an MCP source's administrative tool allowlist",
    description=(
        "Replace the complete allowlist for one configured MCP source. An empty "
        "selection denies all tools from that source."
    ),
    status_code=204,
    tags=["Admin"],
)
async def update_admin_mcp_source_tools(
    source_id: str,
    request: AdminMCPToolPolicyRequest,
    user_info: AuthenticationResult = Depends(require_admin),
) -> Response:
    """Persist an explicit, deployment-bounded MCP tool selection."""
    sources = McpLoader._mcp_settings.sources or {}
    if source_id not in sources:
        raise HTTPException(status_code=404, detail="MCP source not found")
    if not user_info.user_id or not user_info.user_id.strip():
        raise HTTPException(status_code=403, detail="Administrator identity required")

    factory = PersistanceHelpers._get_session_factory()
    async with factory.begin() as session:
        changed = await MCPPolicyRepository(session).set_policy(
            source_id, request.allowed_tools, user_info.user_id
        )

    logger.info(
        "Administrator MCP tool policy %s for source '%s' by user '%s' (%s tools)",
        "updated" if changed else "unchanged",
        source_id,
        user_info.user_id,
        len(request.allowed_tools),
    )
    return Response(status_code=204)
