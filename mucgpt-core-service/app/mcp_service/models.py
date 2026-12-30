from dataclasses import dataclass
from typing import Any

from mcp.types import Tool as MCPTool


@dataclass(frozen=True)
class CachedMCPTool:
    """Secret-free MCP tool metadata retained between discovery and wrapping."""

    tool: MCPTool
    server_info: dict[str, Any] | None
