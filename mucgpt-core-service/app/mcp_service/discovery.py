import asyncio
from collections.abc import Callable
from typing import Any

from langchain.mcp import MCPAdapter
from langchain_core.tools import BaseTool
from mcp.types import Tool as MCPTool
from redis.asyncio import Redis
from redis.exceptions import LockError

from core.auth_models import AuthenticationResult
from core.cache import RedisCache
from core.logtools import getLogger
from mcp_service.cache import (
    ADMIN_CACHE_PREFIX,
    ADMIN_LOCK_PREFIX,
    ORDINARY_CACHE_PREFIX,
    ORDINARY_LOCK_PREFIX,
)
from mcp_service.config import MCPConfig
from mcp_service.models import CachedMCPTool

_logger = getLogger(name="mucgpt-core-mcp-discovery")


class McpToolsRefreshUnavailableError(RuntimeError):
    """A forced admin refresh could not safely update the shared inventory cache."""


async def discover_raw_tools(
    user_info: AuthenticationResult,
    settings: MCPConfig,
    connection_builder: Callable[..., Any],
    *,
    admin: bool = False,
    force_reload: bool | None = None,
) -> dict[str, list[CachedMCPTool]]:
    """Discover and cache secret-free tool metadata for one user and scope."""
    sources = settings.sources or {}
    if not sources:
        return {}

    if user_info is None or not user_info.user_id:
        raise ValueError("A user with an id is required to discover MCP tools")

    uid = user_info.user_id
    cache_prefix = ADMIN_CACHE_PREFIX if admin else ORDINARY_CACHE_PREFIX
    lock_prefix = ADMIN_LOCK_PREFIX if admin else ORDINARY_LOCK_PREFIX
    cache_key = f"{cache_prefix}:{uid}"
    effective_force = settings.force_reload if force_reload is None else force_reload

    async def cached_or_none() -> dict[str, list[CachedMCPTool]] | None:
        raw_dump: dict[str, list[CachedMCPTool]] | None = await RedisCache.get_object(
            cache_key
        )
        return raw_dump

    if not effective_force:
        cached = await cached_or_none()
        if cached is not None:
            return cached
    else:
        _logger.info("Force-reload enabled: bypassing MCP tools cache read")

    async def fetch_all_tools() -> tuple[dict[str, list[CachedMCPTool]], set[str]]:
        raw_by_source: dict[str, list[CachedMCPTool]] = {}
        failed_sources: set[str] = set()

        for source_id, source_cfg in sources.items():
            # Do not log URLs: MCP source conventions may put secrets in query strings.
            _logger.debug(
                f"Configuring MCP connection for source '{source_id}' "
                f"with transport '{source_cfg.transport}'"
            )
            try:
                client = connection_builder(
                    source_id,
                    source_cfg,
                    user_info,
                    **({"isolated_auth": True} if admin else {}),
                )
                if client is None:
                    failed_sources.add(source_id)
                    continue

                async with MCPAdapter(client) as adapter:
                    live_tools = await adapter.list_tools()
                    server_info = getattr(client, "server_info", None)
                    raw_tools = [
                        to_cached_tool(tool, server_info) for tool in live_tools
                    ]

                raw_by_source[source_id] = raw_tools
                _logger.debug(
                    f"Retrieved MCP tools from '{source_id}': {len(raw_tools)}"
                )
            except Exception as exc:
                # Third-party exception text can contain credentials or URLs.
                _logger.error(
                    f"Exception while fetching MCP tools from '{source_id}' "
                    f"(error type: {type(exc).__name__})"
                )
                failed_sources.add(source_id)

        return raw_by_source, failed_sources

    redis: Redis = await RedisCache.get_redis()
    lock_name = f"{lock_prefix}:{uid}:lock"
    forced_admin_refresh = admin and effective_force
    if forced_admin_refresh:
        lock = redis.lock(
            name=lock_name,
            timeout=60,
            blocking_timeout=10,
            raise_on_release_error=False,
        )
    else:
        lock = redis.lock(name=lock_name, timeout=60, blocking_timeout=10)

    try:
        async with lock:
            _logger.debug("Acquired MCP tools lock")
            cached_before_refresh: dict[str, list[CachedMCPTool]] | None = None
            cache_read_succeeded = False
            if forced_admin_refresh:
                try:
                    cached_before_refresh = await cached_or_none()
                    cache_read_succeeded = True
                except Exception:
                    _logger.warning(
                        "Could not inspect MCP tools cache before forced refresh",
                        exc_info=True,
                    )

            if not effective_force:
                cached = await cached_or_none()
                if cached is not None:
                    return cached

            raw_by_source, failed_sources = await fetch_all_tools()
            total_tools = sum(len(tools) for tools in raw_by_source.values())

            if failed_sources:
                if total_tools > 0:
                    short_ttl = 60
                    preserve_existing_inventory = forced_admin_refresh and (
                        not cache_read_succeeded
                        or (
                            cached_before_refresh is not None
                            and all(
                                source_id in cached_before_refresh
                                for source_id in sources
                            )
                        )
                    )
                    if preserve_existing_inventory:
                        _logger.warning(
                            "Partial forced MCP tool load: preserving the existing admin inventory; failed sources=%s",
                            sorted(list(failed_sources)),
                        )
                    else:
                        _logger.warning(
                            "Partial MCP tool load: failed sources=%s, caching partial set for %ss",
                            sorted(list(failed_sources)),
                            short_ttl,
                        )
                        await RedisCache.set_object(
                            key=cache_key, obj=raw_by_source, ttl=short_ttl
                        )
                else:
                    _logger.warning(
                        "All MCP sources failed (%s); returning empty set without caching",
                        sorted(list(failed_sources)),
                    )
                return raw_by_source

            await RedisCache.set_object(
                key=cache_key, obj=raw_by_source, ttl=settings.cache_ttl
            )
            return raw_by_source

    except LockError as exc:
        if forced_admin_refresh:
            _logger.warning(
                "Could not acquire MCP tools lock; failing forced admin refresh"
            )
            raise McpToolsRefreshUnavailableError(
                "Could not acquire the MCP tools lock for the forced admin refresh"
            ) from exc

        _logger.warning(
            "Could not acquire MCP tools lock; waiting up to 3s for cache warm-up"
        )
        for _ in range(15):
            if not effective_force:
                cached = await cached_or_none()
                if cached is not None:
                    return cached
            await asyncio.sleep(0.2)

        _logger.warning("Cache not ready after wait; performing uncached MCP tool load")
        raw_by_source, _failed = await fetch_all_tools()
        return raw_by_source
    except Exception as exc:
        _logger.error("Failed to acquire/use MCP tools lock", exc_info=exc)
        raise


def to_cached_tool(tool: BaseTool, server_info: Any | None) -> CachedMCPTool:
    """Extract only secret-free tool schema and server identity for Redis."""
    args_schema = tool.args_schema
    if isinstance(args_schema, dict):
        input_schema = args_schema
    elif args_schema is not None:
        model_json_schema = getattr(args_schema, "model_json_schema", None)
        input_schema = (
            model_json_schema()
            if model_json_schema is not None
            else args_schema.schema()  # ty: ignore[deprecated]  # Pydantic v1 compatibility.
        )
    else:
        input_schema = {"type": "object", "properties": {}}
    return CachedMCPTool(
        tool=MCPTool(
            name=tool.name,
            description=tool.description,
            input_schema=input_schema,
        ),
        server_info=(
            server_info.model_dump(exclude_none=True)
            if server_info is not None
            else None
        ),
    )
