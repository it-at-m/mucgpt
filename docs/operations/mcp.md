---
title: MCP
---

# MCP (optional)

Besides static tools, MUCGPT allows configuration of MCP sources, for which tools are fetched and can be called.

## Sources

Configure MCP in `core.config.yaml` under the `mcp` section:

```yaml
mcp:
    sources:
        "<source_id>":
            url: "http://mcpdoc-server:8088/sse"
            transport: "sse"
            # allowed_tools: ["search", "fetch"]
    cache_ttl: 43200 # seconds, default: 12h
```

Or via environment variable:

```bash
export MUCGPT_CORE_MCP__SOURCES='{"<source_id>": {"url": "...", "transport": "sse"}}'
export MUCGPT_CORE_MCP__CACHE_TTL=43200
```

- `sources`: Map of MCP source configurations.
    - `<source_id>`: Unique id of one MCP source.
        - `url`: URL of the MCP endpoint.
        - `transport`: Transport protocol (`"sse"` or `"streamable_http"`), see <https://modelcontextprotocol.io/specification/2025-06-18/basic/transports>
        - `group`: Group the source's tools appear under in the UI (default: the source id). Users select tool groups, not individual tools.
        - `allowed_tools`: Optional deployment-level list of exact, original MCP tool names permitted from this source. Omitted or `null` preserves the default and allows all discovered tools; `[]` disables all tools from the source. When set, newly advertised names remain unavailable until added. This deployment restriction is always authoritative, including when an administrator selects tools. It affects tools exposed to the agent and `/v1/tools`; it does not restrict discovery at the MCP server. Configuration changes require a core-service restart.
- `cache_ttl`: Time-to-live of cached MCP tools in seconds (default: 12h).
- `force_reload`: If `true`, agent tool loads bypass the cache and rediscover tools every time (default: `false`). This is a persistent setting, not a one-time refresh; changing core configuration requires a core-service restart.

MCP tools are discovered per user and cached in Redis/Valkey under the configured `cache_ttl`. The frontend refreshes the user-facing tool inventory when entering chat or assistant tool editing, opening the chat tool selector, and when the browser window regains focus. These refreshes apply current administrative policy without forcing MCP rediscovery; server-side tool changes still follow the discovery cache lifetime. If an inventory refresh fails, the frontend retains its last successful inventory rather than treating the failure as a deny-all update; reload or retry after connectivity returns. To refresh discovery immediately for the current user, call the authenticated gateway endpoint `GET /api/backend/v1/tools?force_reload=true` (direct core-service URL: `/api/v1/tools?force_reload=true`). This bypasses and refreshes that user's cache. The endpoint's `force_reload` query parameter defaults to `false` and is separate from the `mcp.force_reload` setting, which controls agent tool loads. Reloading the page is a fallback if a session does not reflect a policy update.

Tool selections are still stored by tool name, while users select MCP tools by group. Groups with no tools in the current permitted inventory are omitted from user-facing selectors. Unavailable saved tool IDs are preserved when changing other selections; if an allowlist removes the only saved member of a group's selection, that group fails closed and is not enabled. Update the assistant or user selection to include a remaining permitted member to enable the group again. A later stacked change will add user notifications when a selected group becomes unavailable.

Administrators can inspect configured sources and their discovered tool names with `GET /api/backend/v1/admin/mcp/sources` (direct core-service URL: `/api/v1/admin/mcp/sources`). For discovered tools, the response reports deployment and administrative permission separately, plus effective permission. It also includes the saved administrative selection, update attribution, and selected names not present in the administrator's current discovery. It does not return the complete deployment selection. Missing-name information is available only when discovery succeeds; if discovery is unavailable, the missing-name fields are `null`. A discovered inventory is user-specific when the source forwards user tokens; it is not treated as a complete list of valid names. A source marked `unavailable` could not be confirmed in the returned discovery data, while `available` with no tools is a successful empty inventory. Admin discovery continues to use a separate Redis cache namespace from ordinary tool loading.

Administrators can manage selections in **Administration → MCP tools**. The page allows selection of discovered, deployment-permitted tool names per configured source. Saved names that are not currently discoverable or are restricted by deployment remain visible and can be explicitly removed. Sources whose IDs contain `/` are read-only because the current policy route cannot reliably address them. The page's reload action reloads the inventory but does not force fresh MCP discovery; discovery can remain cached and user-specific, so the displayed tools are not necessarily globally exhaustive.

Administrators can replace the complete persisted selection for one configured source with `PUT /api/backend/v1/admin/mcp/sources/{source_id}/tools` (direct core-service URL: `/api/v1/admin/mcp/sources/{source_id}/tools`):

```json
{ "allowed_tools": ["searxng_web_search", "web_url_read"] }
```

The endpoint requires the configured administrator role. An empty list is an explicit deny-all policy; no saved row means no additional administrative restriction. Names are exact and case-sensitive; duplicate entries are normalized. Valid names need not appear in the administrator's current discovery, so a selected name may become available later if the configured server advertises it. Saving does not trigger discovery or automatically select newly advertised tools. Deployment `allowed_tools` and the saved administrative selection are intersected, so administrator policy cannot override a deployment denial. Database policy reads fail closed if they cannot be completed. Repeating an identical selection leaves its attribution and modification timestamp unchanged; concurrent different updates use last-write-wins. The administration UI reloads after writes and treats the returned policy as authoritative; it requires an explicit administrator choice before reapplying a submitted selection when the returned value differs. Policies are keyed by configured source ID, so reusing an ID for another server retains that source's saved policy. No reset-to-unrestricted operation is exposed: an absent policy is only the initial state, and an explicit empty policy disables all tools.

Administrative policies are deliberately enforced when MCP tools are loaded for a request. Changes apply to subsequent requests, including resumed agent runs that reload the current policy. Already running requests may continue using tools permitted at their initialization; immediate revocation within an ongoing request is not guaranteed. This is an intentional design decision to minimize implementation complexity and avoid an additional database lookup for every tool invocation. Do not use this feature as an emergency revocation mechanism.

## Authentication

Source credentials are configured per MCP source:

```yaml
mcp:
    sources:
        knowledge:
            url: "https://mcp.example.org/mcp"
            transport: "streamable_http"
            forward_token: true
            headers:
                X-Client: "mucgpt"
```

- `forward_token`: If the OAuth 2.0 JWT token used for authentication should be forwarded to the MCP endpoint. Only enable this for HTTPS endpoints or trusted internal networks — over plaintext HTTP anyone able to observe the connection can read the token.
- `headers`: Static headers sent with every request to this source. Values are treated as secrets; an `authorization` entry is ignored — use `forward_token` instead.
- `forward_auth_override`: Replaces the forwarded token with a fixed value. Requires `forward_token: true` (configs without it fail startup validation).

MCP source credentials are modeled as secret types, but outbound calls materialize them into HTTP headers at runtime. The mechanism reduces config and log leakage; it does not guarantee confidentiality against runtime inspection (process memory, crash dumps, verbose HTTP logging, TLS-terminating proxies). See [MCP credential handling](../development/workflow.md#mcp-credential-handling-security-note).

## Approval and data classification

MCP tools can require an explicit user decision before they run:

```yaml
mcp:
    sources:
        knowledge:
            url: "https://mcp.example.org/mcp"
            transport: "streamable_http"
            require_approval: true
            data_classification: "internal" # public | internal | confidential
```

- `require_approval` (default: `false`): every call of a tool from this source waits for user approval. The confirmation shows the tool name, its arguments and the configured data classification.
- `data_classification` (default: `public`): sensitivity label shown in that confirmation. It informs the user; it does not block execution by itself.

Both values, and the UI `group`, can be overridden per discovered tool via `overrides`:

Each tool name must appear at most once in a source's `overrides` list. Put all
settings for a tool in the same entry; the same name can be used for a different
MCP source.

```yaml
overrides:
    - name: "read_document"
      group: "Dokumente"
      require_approval: false
      data_classification: "public"
```

## Tool call budgets

MCP and local tools default to 10 calls per user turn, including approval
resumes. Set `run_limit` on an MCP source to replace that per-tool default;
source limits also cover newly discovered or renamed tools. An optional
`overrides` entry can replace the source limit for an exact discovered tool
name. Explicit `null` means unlimited:

```yaml
mcp:
    sources:
        knowledge:
            url: "https://mcp.example.org/mcp"
            transport: "streamable_http"
            run_limit: 4
            overrides:
                - name: "read_document"
                  run_limit: 8
                - name: "server_info"
                  run_limit: null
```

An omitted override inherits the source limit; explicit `null` disables the
limit for that tool. Limits must be positive integers. The source budget is
applied separately to each tool, not shared across the server. Excess calls
return a tool error so the agent can finish with its available information.
Configuration is applied on MCP cache hits as well as fresh discovery.

For Deep Agents built-ins, configure limits alongside enabled tools under each
model's `deep_agent` settings:

```yaml
deep_agent:
    enabled_builtin_tools: ["read_file", "grep"]
    builtin_tool_run_limits:
        read_file: 30
        grep: null
```

Enabled `read_file` and `grep` each default to 20 calls per turn. Partial
overrides retain unspecified defaults; explicit `null` disables one limit.
Other built-ins are unlimited unless configured here.

See also: [Settings overview](./feature-overview.md) lists every operator setting and the page that documents it.
