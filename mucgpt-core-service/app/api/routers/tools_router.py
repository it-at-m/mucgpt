from fastapi import APIRouter, Depends, HTTPException, Response

from agent.tools.tool_metadata import list_tool_metadata
from api.api_models import (
    AdminMCPSourceInfo,
    AdminMCPSourceListResponse,
    AdminMCPToolInfo,
    AdminMCPToolPolicyRequest,
    ToolListResponse,
)
from core.auth import authenticate_user, require_admin
from core.auth_models import AuthenticationResult
from mcp_service.admin import (
    AdminMCPSourceInventory,
    McpAdminIdentityRequiredError,
    McpAdminSourceNotFoundError,
    list_admin_mcp_inventory,
    replace_admin_mcp_policy,
)
from mcp_service.discovery import McpToolsRefreshUnavailableError

router = APIRouter(prefix="/v1")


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
    try:
        inventory = await list_admin_mcp_inventory(user_info, force_reload=force_reload)
    except McpToolsRefreshUnavailableError as exc:
        raise HTTPException(
            status_code=503,
            detail="MCP tool inventory refresh is temporarily unavailable; retry the request.",
        ) from exc
    return AdminMCPSourceListResponse(
        sources=[_serialize_admin_source(source) for source in inventory]
    )


def _serialize_admin_source(source: AdminMCPSourceInventory) -> AdminMCPSourceInfo:
    """Translate MCP service inventory into the HTTP response model."""
    return AdminMCPSourceInfo(
        id=source.id,
        group=source.group,
        display_name=source.display_name,
        discovery_status=source.discovery_status,
        allowlist_configured=source.allowlist_configured,
        admin_policy_configured=source.admin_policy_configured,
        admin_allowed_tools=source.admin_allowed_tools,
        policy_updated_at=source.policy_updated_at,
        policy_updated_by=source.policy_updated_by,
        tools=[
            AdminMCPToolInfo(
                name=tool.name,
                group=tool.group,
                description=tool.description,
                deployment_permitted=tool.deployment_permitted,
                admin_permitted=tool.admin_permitted,
                permitted=tool.permitted,
            )
            for tool in source.tools
        ],
        missing_allowed_tools=source.missing_allowed_tools,
        missing_admin_allowed_tools=source.missing_admin_allowed_tools,
    )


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
    try:
        await replace_admin_mcp_policy(
            source_id, request.allowed_tools, user_info.user_id
        )
    except McpAdminSourceNotFoundError as exc:
        raise HTTPException(status_code=404, detail="MCP source not found") from exc
    except McpAdminIdentityRequiredError as exc:
        raise HTTPException(
            status_code=403, detail="Administrator identity required"
        ) from exc
    return Response(status_code=204)
