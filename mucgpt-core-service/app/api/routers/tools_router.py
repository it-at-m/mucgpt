from fastapi import APIRouter, Depends

from agent.tools.mcp import McpLoader
from agent.tools.tool_metadata import list_tool_metadata
from api.api_models import (
    AdminMCPSourceInfo,
    AdminMCPSourceListResponse,
    AdminMCPToolInfo,
    ToolListResponse,
)
from config.settings import get_settings
from core.auth import authenticate_user, require_admin
from core.auth_models import AuthenticationResult

router = APIRouter(prefix="/v1")

settings = get_settings()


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
) -> AdminMCPSourceListResponse:
    """Return discovered and allowlist state without creating executable tools."""
    sources = McpLoader._mcp_settings.sources or {}
    raw_by_source = await McpLoader.load_admin_raw_tools(user_info)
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
                display_name=display_name,
                discovery_status="available" if available else "unavailable",
                allowlist_configured=allowed_names is not None,
                tools=[
                    AdminMCPToolInfo(
                        name=cached_tool.tool.name,
                        description=cached_tool.tool.description or "",
                        permitted=(
                            allowed_names is None
                            or cached_tool.tool.name in allowed_names
                        ),
                    )
                    for cached_tool in discovered or []
                ],
                missing_allowed_tools=(
                    sorted(allowed_names - discovered_names)
                    if available and allowed_names is not None
                    else None
                ),
            )
        )

    return AdminMCPSourceListResponse(sources=inventory)
