# MCP feature service

`app/mcp_service/` owns MCP-specific configuration, authentication and
connections, discovery and caching, policy access, administrative inventory,
and conversion of discovered metadata into executable LangChain tools. MCP is
an internal feature package, not a separately deployed service.

## Integration points and dependencies

- Agent composition calls `mcp_service.tools.get_tools(user_context)` to obtain
  executable MCP tools. `ToolCollection` combines those with the local tool
  registry; local tools and their registry do not depend on MCP.
- The admin API calls `mcp_service.admin.list_admin_mcp_inventory` and
  `replace_admin_mcp_policy`. The API layer retains route declarations,
  authentication/authorization, HTTP models, and status-code mapping.
- This package uses shared authentication types, Redis/cache infrastructure,
  persistence helpers, and database models. MCP policy business rules stay in
  this package; database session and schema infrastructure remain in
  `database/` and migrations.
- Approval middleware and classification primitives remain shared agent
  behavior. MCP tool construction supplies the configured metadata they
  consume.

Place future MCP behavior in the relevant module here (`config`, `auth`,
`connections`, `discovery`, `policy_repository`, `admin`, or `tools`) and expose
only the operation needed by its caller. Do not move MCP logic back into the
local tool registry or duplicate it in API routes.

## Configuration and policy

Sources are configured through the core service's `mcp.sources` settings. A
source can restrict tools with its deployment `allowed_tools` list; a persisted
administrative allowlist further intersects that selection. An absent admin
policy means no additional admin restriction. A persisted empty list is an
explicit deny-all policy.

The current policy is read on every executable-tool load, including discovery
cache hits. Therefore an admin policy update takes effect on the next tool
load without rediscovering the server's tool schemas. Policy read errors
propagate rather than treating the source as unrestricted.

## Discovery cache and rollout

Redis stores only raw, secret-free tool schemas and sanitized server identity.
It must not store MCP clients, auth objects, credentials, or callable tool
closures. Connections and executable tools are rebuilt from current
configuration and the current user's authentication context on each load.
Ordinary-user and administrative discovery use separate cache namespaces and
authentication scopes.

Cache payload namespaces are versioned because their serialized type layout or
module path can change. A deployment that changes the payload namespace causes
the new workers to miss the old discovery payload and rediscover; old payloads
are left to expire by their TTL rather than deleted. Lock namespaces remain
compatible during a rolling deployment so old and new workers coordinate
refreshes. This supports rollback without changing saved policy: administrative
allowlists live in the database and are unaffected by cache invalidation or
rediscovery.

Policy is always applied after discovery, whether metadata came from Redis or a
fresh server query. A cache hit is not authorization and must never bypass
current deployment or persisted policy.

## Failure behavior

- A discovery failure for one source does not expose its tools; successful
  sources may still be returned. Partial results with discovered tools are
  cached briefly; empty results are not cached.
- Failure to load persisted policy propagates and fails the tool load closed.
- A forced admin refresh that cannot acquire its cache lock reports
  `McpToolsRefreshUnavailableError` so the API can return service unavailable;
  it does not claim that stale inventory was refreshed.
- Tool wrapping or connection failures are logged without raw endpoint URLs,
  tokens, or configured secret values and do not create cached executable
  closures.
