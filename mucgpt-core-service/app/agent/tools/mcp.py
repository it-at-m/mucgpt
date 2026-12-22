import asyncio
from dataclasses import dataclass
from typing import Any

from fastmcp import Client
from fastmcp.client.elicitation import ElicitResult
from fastmcp.client.transports import SSETransport, StreamableHttpTransport
from httpx2 import Auth, Request
from langchain.mcp import MCPAdapter, as_langchain_tool
from langchain_core.tools import BaseTool
from mcp.types import Tool as MCPTool
from redis.asyncio import Redis
from redis.exceptions import LockError

from agent.tools.approval import approval_metadata
from config.settings import get_mcp_settings
from core.auth_models import AuthenticationResult
from core.cache import RedisCache
from core.logtools import getLogger
from core.persistance_helpers import PersistanceHelpers
from mcp_service.config import MCPSourceConfig, MCPToolOverride, MCPTransport
from mcp_service.policy_repository import MCPPolicyRepository


async def _decline_elicitation(*_args: Any, **_kwargs: Any) -> ElicitResult:
    """Keep MCP elicitation out of the chat stream until the UI supports it."""
    return ElicitResult(action="decline")


@dataclass(frozen=True)
class CachedMCPTool:
    """Secret-free MCP tool metadata retained between discovery and wrapping."""

    tool: MCPTool
    server_info: dict[str, Any] | None


class McpToolsRefreshUnavailableError(RuntimeError):
    """A forced admin refresh could not safely update the shared inventory cache."""


class McpLoader:
    # "_raw" marks the cache schema: only secret-free raw MCPTool metadata (see
    # _wrap_raw_tools' docstring). Older deployments cached a different shape
    # (pickled live BaseTool objects) under the plain "mcp_tools" prefix. Keeping
    # the prefix distinct means any pre-upgrade entries still sitting in Redis are
    # simply never read - a clean cache miss - instead of reaching _wrap_raw_tools
    # with the wrong shape and crashing on the first read after a deploy. If this
    # cache's stored shape ever changes again, bump this suffix again rather than
    # reusing a prefix that may already hold a different payload shape.
    _CACHE_PREFIX = "mcp_tools_raw_v3"
    _ADMIN_CACHE_PREFIX = "mcp_admin_tools_raw_v1"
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

        Only secret-free raw tool metadata (name/description/inputSchema) is ever cached in Redis.
        Auth/headers are rebuilt fresh from current config + user_info on every call, cache hit or
        not, so no credential ever gets persisted to the cache.

        Why this matters (this used to be a real vulnerability, not just a style choice):
        a LangChain `BaseTool` object is not inert metadata. Each tool's invocation closure
        holds a live reference to its full MCP connection dict — including any decrypted
        secret header values and a per-user bearer-auth object. Earlier versions of this
        loader cached those whole `BaseTool` objects via `RedisCache`, which serializes with
        `cloudpickle` (see core/cache.py). Unlike `json`, `cloudpickle` happily serializes
        arbitrary Python object graphs, closures and all — so credentials were being written
        into Redis without a single line of this file ever mentioning `secret_value`. The
        result: anyone with read access to that Redis instance could recover live, working
        credentials for up to `CACHE_TTL` (12h by default) after they were cached, well past
        the lifetime of the request that produced them. That's why every code path below
        keeps only secret-free raw `MCPTool` metadata in the cached payload, and always
        rebuilds the live connection/auth via `_build_connection` fresh from current config
        and `user_info` — never from anything that was ever persisted to Redis.
        """
        sources = McpLoader._mcp_settings.sources or {}
        McpLoader._logger.debug(
            f"Configured MCP sources: {list(sources.keys()) if sources else []}"
        )

        if not sources:
            return []

        raw_by_source = await McpLoader._load_raw_tools(
            user_info=user_info,
            cache_prefix=McpLoader._CACHE_PREFIX,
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
            cache_prefix=McpLoader._ADMIN_CACHE_PREFIX,
            force_reload=force_reload,
            isolated_auth=True,
        )

    @staticmethod
    async def _load_raw_tools(
        user_info: AuthenticationResult,
        cache_prefix: str,
        force_reload: bool | None = None,
        isolated_auth: bool = False,
    ) -> dict[str, list[CachedMCPTool]]:
        sources = McpLoader._mcp_settings.sources or {}
        if not sources:
            return {}

        if user_info is None or not user_info.user_id:
            raise ValueError("A user with an id is required to discover MCP tools")

        uid = user_info.user_id
        cache_key = f"{cache_prefix}:{uid}"

        # Decide effective force-reload behavior
        effective_force = (
            McpLoader._mcp_settings.force_reload
            if force_reload is None
            else force_reload
        )

        async def cached_or_none() -> dict[str, list[CachedMCPTool]] | None:
            raw_dump: (
                dict[str, list[CachedMCPTool]] | None
            ) = await RedisCache.get_object(cache_key)
            return raw_dump

        if not effective_force:
            cached = await cached_or_none()
            if cached is not None:
                return cached
        else:
            McpLoader._logger.info(
                "Force-reload enabled: bypassing MCP tools cache read"
            )

        # Helper to discover raw (secret-free) tool metadata from all sources
        async def fetch_all_tools() -> tuple[dict[str, list[CachedMCPTool]], set[str]]:
            raw_by_source: dict[str, list[CachedMCPTool]] = {}
            failed_sources: set[str] = set()

            for source_id, source_cfg in sources.items():
                # Deliberately omit source_cfg.url: some MCP source conventions put
                # API keys in the query string, and logging the full URL would open
                # a second place for that secret to leak besides Redis.
                McpLoader._logger.debug(
                    f"Configuring MCP connection for source '{source_id}' "
                    f"with transport '{source_cfg.transport}'"
                )

                try:
                    if isolated_auth:
                        client = McpLoader._build_connection(
                            source_id,
                            source_cfg,
                            user_info,
                            isolated_auth=True,
                        )
                    else:
                        client = McpLoader._build_connection(
                            source_id, source_cfg, user_info
                        )
                    if client is None:
                        # Unsupported transport: this source can never yield tools, so
                        # count it as failed rather than caching an empty healthy result.
                        failed_sources.add(source_id)
                        continue

                    async with MCPAdapter(client) as adapter:
                        live_tools = await adapter.list_tools()
                        server_info = getattr(client, "server_info", None)
                        raw_tools = [
                            McpLoader._to_cached_tool(tool, server_info)
                            for tool in live_tools
                        ]

                    raw_by_source[source_id] = raw_tools
                    McpLoader._logger.debug(
                        f"Retrieved MCP tools from '{source_id}': {len(raw_tools)}"
                    )
                except Exception as e:
                    McpLoader._logger.error(
                        f"Exception while fetching MCP tools from '{source_id}'",
                        exc_info=e,
                    )
                    failed_sources.add(source_id)

            return raw_by_source, failed_sources

        redis: Redis = await RedisCache.get_redis()
        # Serialize discovery per user and cache namespace. Admin and ordinary
        # discovery have isolated caches and should not block each other.
        lock_name = f"{cache_prefix}:{uid}:lock"
        forced_admin_refresh = (
            effective_force and cache_prefix == McpLoader._ADMIN_CACHE_PREFIX
        )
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
                McpLoader._logger.debug("Acquired MCP tools lock")

                cached_before_refresh: dict[str, list[CachedMCPTool]] | None = None
                cache_read_succeeded = False
                if forced_admin_refresh:
                    try:
                        cached_before_refresh = await cached_or_none()
                        cache_read_succeeded = True
                    except Exception:
                        # A forced refresh must still run if the old cache cannot be read.
                        McpLoader._logger.warning(
                            "Could not inspect MCP tools cache before forced refresh",
                            exc_info=True,
                        )

                # Re-check cache after acquiring the lock unless forced reload
                if not effective_force:
                    cached = await cached_or_none()
                    if cached is not None:
                        return cached

                raw_by_source, failed_sources = await fetch_all_tools()
                total_tools = sum(len(v) for v in raw_by_source.values())

                if failed_sources:
                    # Do not cache partial/empty results for the full TTL.
                    if total_tools > 0:
                        short_ttl = 60  # Short TTL for partial success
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
                            McpLoader._logger.warning(
                                "Partial forced MCP tool load: preserving the existing admin inventory; failed sources=%s",
                                sorted(list(failed_sources)),
                            )
                        else:
                            McpLoader._logger.warning(
                                "Partial MCP tool load: failed sources=%s, caching partial set for %ss",
                                sorted(list(failed_sources)),
                                short_ttl,
                            )
                            await RedisCache.set_object(
                                key=cache_key,
                                obj=raw_by_source,
                                ttl=short_ttl,
                            )
                    else:
                        McpLoader._logger.warning(
                            "All MCP sources failed (%s); returning empty set without caching",
                            sorted(list(failed_sources)),
                        )
                    return raw_by_source

                # Healthy load: cache with full TTL
                await RedisCache.set_object(
                    key=cache_key,
                    obj=raw_by_source,
                    ttl=McpLoader._mcp_settings.cache_ttl,
                )
                return raw_by_source

        except LockError as exc:
            if forced_admin_refresh:
                McpLoader._logger.warning(
                    "Could not acquire MCP tools lock; failing forced admin refresh"
                )
                raise McpToolsRefreshUnavailableError(
                    "Could not acquire the MCP tools lock for the forced admin refresh"
                ) from exc

            # Another worker is warming the cache. Wait for a bounded deadline
            # and retry cache reads instead of returning [] immediately.
            McpLoader._logger.warning(
                "Could not acquire MCP tools lock; waiting up to 3s for cache warm-up"
            )
            for _ in range(15):  # ~3s total @ 200ms
                if not effective_force:
                    cached = await cached_or_none()
                    if cached is not None:
                        return cached
                await asyncio.sleep(0.2)

            # If still not available, perform an uncached load to avoid hiding tools.
            McpLoader._logger.warning(
                "Cache not ready after wait; performing uncached MCP tool load"
            )
            raw_by_source, _failed = await fetch_all_tools()
            return raw_by_source
        except Exception as e:
            McpLoader._logger.error(
                "Failed to acquire/use MCP tools lock",
                exc_info=e,
            )
            raise

    @staticmethod
    def _build_connection(
        source_id: str,
        source_cfg: MCPSourceConfig,
        user_info: AuthenticationResult,
        isolated_auth: bool = False,
    ) -> Client | None:
        """Build a live FastMCP client with headers/auth for one MCP source.

        This is the only place credentials are ever materialized. It must be called
        fresh for every use (discovery and tool invocation alike) and its result must
        never be cached, since it carries plaintext secrets (static headers, forwarded
        bearer tokens, auth overrides).
        """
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
            McpLoader._logger.error(
                f"Unsupported transport protocol {source_cfg.transport} "
                f"for MCP source {source_id}"
            )
            return None

        header_names = sorted(headers.keys())
        McpLoader._logger.debug(
            f"Header names configured for source '{source_id}': {header_names}"
        )

        # Passing a handler prevents MCPAdapter from installing its default
        # interrupt-based elicitation flow, which has no frontend counterpart yet.
        return Client(transport, auth=auth, elicitation_handler=_decline_elicitation)

    @staticmethod
    def _to_cached_tool(tool: BaseTool, server_info: Any | None) -> CachedMCPTool:
        """Extract secret-free metadata from a discovered MCP tool for the cache."""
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
                McpLoader._logger.error(
                    f"Failed to configure MCP connection for '{source_id}' while wrapping cached tools",
                    exc_info=e,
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
                        f"'{source_id}'",
                        exc_info=e,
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


class McpBearerAuthProvider(Auth):
    """
    Authentication scheme with updatable token per user for MCP requests.
    Supports explicit auth override and fallback token forwarding.
    """

    _tokens: dict[str, str] = {}

    def __init__(
        self,
        uid: str,
        token: str,
        auth_override: str | None = None,
        isolated_token: str | None = None,
    ) -> None:
        self._uid = uid
        self._auth_override = auth_override
        self._isolated_token = isolated_token
        if isolated_token is None:
            McpBearerAuthProvider._tokens[uid] = token

    @staticmethod
    def set_token(uid: str, token: str) -> None:
        McpBearerAuthProvider._tokens[uid] = token

    def auth_flow(self, request: Request):
        if self._auth_override:
            request.headers["Authorization"] = self._auth_override
            yield request
            return

        token = (
            self._isolated_token
            if self._isolated_token is not None
            else McpBearerAuthProvider._tokens.get(self._uid)
        )
        if token is None:
            raise ValueError("Token is None but needed")

        normalized = token.strip()
        if token != normalized:
            McpLoader._logger.warning("Given authentication token was not normalized.")
        scheme, sep, _ = normalized.partition(" ")
        if sep and scheme.lower() in {"bearer", "basic"}:
            request.headers["Authorization"] = normalized
        else:
            request.headers["Authorization"] = f"Bearer {normalized}"

        yield request
