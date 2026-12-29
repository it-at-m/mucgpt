from typing import Any

from fastmcp import Client
from fastmcp.client.elicitation import ElicitResult
from fastmcp.client.transports import SSETransport, StreamableHttpTransport

from core.auth_models import AuthenticationResult
from core.logtools import getLogger
from mcp_service.auth import McpBearerAuthProvider
from mcp_service.config import MCPSourceConfig, MCPTransport

_logger = getLogger(name="mucgpt-core-mcp-connections")


async def decline_elicitation(*_args: Any, **_kwargs: Any) -> ElicitResult:
    """Keep MCP elicitation out of the chat stream until the UI supports it."""
    return ElicitResult(action="decline")


def build_mcp_connection(
    source_id: str,
    source_cfg: MCPSourceConfig,
    user_info: AuthenticationResult,
    isolated_auth: bool = False,
) -> Client | None:
    """Build a fresh live FastMCP client; callers must not cache the result."""
    headers: dict[str, str] = {}
    if source_cfg.headers:
        headers.update(
            {
                header_name: header_value.get_secret_value()
                for header_name, header_value in source_cfg.headers.items()
                if header_name.lower() != "authorization"
            }
        )

    auth: McpBearerAuthProvider | None = None
    if source_cfg.forward_token:
        auth_override = (
            source_cfg.forward_auth_override.get_secret_value()
            if source_cfg.forward_auth_override
            else None
        )
        auth = McpBearerAuthProvider(
            uid=user_info.user_id,
            token=user_info.token,
            auth_override=auth_override,
            isolated_token=user_info.token if isolated_auth else None,
        )

    if source_cfg.transport is MCPTransport.SSE:
        transport = SSETransport(source_cfg.url, headers=headers)
    elif source_cfg.transport is MCPTransport.STREAMABLE_HTTP:
        transport = StreamableHttpTransport(source_cfg.url, headers=headers)
    else:
        _logger.error(
            f"Unsupported transport protocol {source_cfg.transport} "
            f"for MCP source {source_id}"
        )
        return None

    _logger.debug(
        f"Header names configured for source '{source_id}': {sorted(headers.keys())}"
    )
    # Prevent the adapter's default interrupt-based elicitation, which the UI
    # cannot yet display or resolve.
    return Client(transport, auth=auth, elicitation_handler=decline_elicitation)
