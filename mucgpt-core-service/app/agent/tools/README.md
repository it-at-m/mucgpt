# Tool handling

This folder builds the tools the agent can call and the metadata the frontend
uses to let a user pick which tools are enabled. There are three kinds:

- **Local tools** - defined in this repo (`simplify.py`, `canvas.py`).
  Adding one is a code change.
- **Skills** - defined in this repo (`skills.py`): picker entries that never
  reach the model as callable tools; enabling one injects its prompt.
- **MCP tools** - loaded at runtime from configured MCP servers by the
  `mcp_service` feature package.
  Adding a server is a config change (`config.yaml` / `MUCGPT_CORE_MCP__...`),
  not a code change. Administrators can further restrict each configured source
  with a persisted tool allowlist. Internet search is provided through an MCP
  server.

## The pieces

**`spec.py` - `LocalTool`**
A small, frozen dataclass every local tool describes itself with: `id`
(matches the actual LangChain tool name), `factory` (builds the `BaseTool`),
`metadata` (per-language `{"name", "description"}` shown in the `/v1/tools`
tool picker), `needs_model` (does the factory need a bound LLM?),
`is_configured` (is this tool available in this deployment?), and `mcp_group`
(mirrors the `mcp_group` the built tool sets on its own `.metadata`, so it can
be reported without constructing the tool - see "State schema" below).

**`tools.py` - `LOCAL_TOOLS` and `ToolCollection`**
`LOCAL_TOOLS` is the list of all local tools (`[simplify.TOOL, *canvas.TOOLS]`).
`ToolCollection` is a thin, per-request object:
`ToolCollection(model).get_tools(user_info, enabled_tools=None)` builds every
configured local tool plus whatever `mcp_service.tools.get_tools` returns for
this user, and filters by `enabled_tools` if given. It's constructed fresh per
request in `init_app.py::init_agent`.

The local registry remains MCP-agnostic: `ToolCollection` composes local tools
with the MCP feature area's executable tools. See `app/mcp_service/README.md`
for MCP ownership, policy, cache, and rollout behavior.

The factories receive the unbound model. When a tool runs, `model.py` uses
`ToolRuntime.context` to select the current request's model and bind its user,
temperature, reasoning effort, and extra body. It preserves request metadata
and adds a `MUCGPT_TOOL_NAME:<id>` tag. Settings pass through
`ModelRegistry.normalize_model_settings`, just like the main agent's calls,
so reasoning defaults and supported parameters also apply inside local tools.

The local tools consume async model streams internally. Nested calls are tagged
`internal` so their text is excluded from user-facing assistant streams.
Simplify retains its existing section-based custom progress events and performs
one generation, one quality check, and at most one refinement (two or three
model calls).

**`tool_metadata.py` - `list_tool_metadata`**
Powers `GET /v1/tools`. For local tools and skills this is pure data lookup -
`LocalTool.display(lang)`/`SkillTool.display(lang)` returns the metadata dict
for a language, falling back to `"english"` if that entry has no translation
for the requested language yet. For MCP tools it calls
`mcp_service.tools.get_tools` (the same operation `ToolCollection.get_tools`
uses) and reads each tool's own `name`/`description`/`.metadata`. Nothing here
constructs a local tool instance or needs a model.

**`skills.py` - `SkillTool` and `SKILL_TOOLS`**
Skills are picker entries for prompt-only capabilities: same localized
metadata as tools, but no factory and no `BaseTool` - `ToolCollection` never
builds them. When a skill id is in the request's `enabled_tools`,
`ContextMiddleware` (`middleware.py::_inject_skill_prompts`) resolves its
prompt from the prompt pool (`prompt_folder`/`prompt_name`, local fallback in
`agent/prompt_pool/skills/`, Langfuse override via the `skills` folder in the
prompt config) and inserts it as a system message right after the request
system prompt on every model call.

**MCP feature package - `app/mcp_service/`**
Owns MCP configuration, authentication and connections, discovery/cache
coordination, persisted policy, admin inventory, and construction of executable
tools. Agent composition and metadata lookup use the package's documented
operations; MCP behavior does not belong in the local tool registry.

Discovery caches raw, secret-free tool schemas and uses distributed locks.
Persisted policy is applied on every executable-tool load, including cache hits;
policy read failures fail closed. See `app/mcp_service/README.md` for ownership,
policy, cache, failure, and rollout invariants. `agent/tools/mcp.py` remains a
compatibility facade for admin routes and legacy callers.

**State schema (`select_agent_state_schema`, `state_models/registry.py`)**
The agent picks a LangGraph state schema based on which `mcp_group` the
enabled tools share. This
reads `tool.metadata["mcp_group"]` off the actual constructed `BaseTool`
objects at request time - untouched by this cleanup. `LocalTool.mcp_group` is
a separate, read-only mirror of the same value used only by `tool_metadata.py`
so it doesn't have to construct a tool just to report its group.

## Adding a tool

**Local tool:** create a module with a `TOOL = LocalTool(id=..., factory=...,
metadata={...})` and add it to `LOCAL_TOOLS` in `tools.py`. That's it - both
`get_tools()` (real agent tool list) and `list_tool_metadata()` (`/v1/tools`)
pick it up automatically.

**MCP tool:** add the server to MCP config. No code change.

## Tool groups

Users only see and select tool groups, never single MCP tools. Every MCP tool
gets an `mcp_group` from `mcp_service.tools.resolve_mcp_tool_group`: a matching
per-tool `overrides` entry's `group`, else the source's `group`, else the source
id. Local tools have no group and stay individual entries.

Requests still carry single tool ids in `enabled_tools`. The tool filter in
`middleware.py` (`_filter_request_tools`) enables the whole group as soon as one
of its tools is enabled, so stored assistant selections keep working when a
group gains tools or is split via per-tool group overrides.

## Approval and data classification

Two settings per tool, resolved like the group: a matching `overrides` entry's
value, else the source's value, else the default.

- `require_approval` (default `false`): the run pauses before the tool runs and
  the user decides in the chat whether the call is sent. The source value also
  covers tools the server adds later, so a new tool of an approval-bound server
  is never sent unasked.
- `data_classification` (`public`, `internal` or `confidential`, default
  `public`): the highest protection level of the data the tool may receive.
  The levels are ascending; a tool approved for `internal` data may also receive
  public data. Users see it in the approval step. MUCGPT only shows the
  classification; it does not check the data.

```yaml
"searxng":
  require_approval: true
  overrides:
    - name: "searxng_instance_info"
      require_approval: false
```

Local tools can set `LocalTool.run_limit` to replace the default. Configured
limits end up in each tool's `BaseTool.metadata` (`agent/tools/approval.py`);
the middleware applies the default when no limit is present.

## Tool call limits

Every MCP and local tool defaults to 10 calls per turn. MCP sources can set
`run_limit` to replace that per-tool default; it also applies to newly
discovered or renamed tools. An override with `run_limit` replaces the source
limit; an omitted field inherits it, while explicit `null` makes that tool
unlimited. Limits must be positive integers. This is not a shared budget
across tools or the source.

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

Configured limits are resolved into `BaseTool.metadata["run_limit"]` when tools
are wrapped, including on cache hits. `agent/tool_limits.py` builds LangChain
limiters from that metadata and applies the default when no limit is configured.
Excess calls return an error to the model, allowing it to finish or use other
tools. The budget survives approval pauses and resets for a new user turn. Tools
that share a name (e.g. from two MCP sources) share the strictest limit. Calls
over the budget are blocked without asking for approval; rejected calls still
count as attempts. Tools called inside a subagent (`task`, with
`enable_subagents`) inherit the limit. For now subagents are disabled so this is
currently not relevant.

Built-ins use `models[].deep_agent.builtin_tool_run_limits` instead. Enabled
`read_file` and `grep` default to 20 calls each; other built-ins are unlimited.
Partial overrides retain these defaults, and `null` disables an individual
limit (`builtin_tool_run_limits: null` disables all of them). Harness profiles
contain only built-in/model behavior, not MCP policy.

## Approval pauses

How a paused run works (`deep_agent.py`, `agent_executor.py`,
`chat_router.py`):

- `interrupt_on` lists every tool with `require_approval`. Before such a call
  runs, the run stops and the checkpoint keeps it.
- `/v1/chat/v2/completions` ends the run with an AG-UI interrupt outcome: one
  interrupt per paused call, its id being the tool call id, with the tool name,
  the arguments (without `status_message`) and the data classification.
- The client continues with `resume` (one answer per paused call). Only
  `status: "resolved"` with `payload: {"decision": "approve"}` runs a call;
  anything else counts as a rejection. The call that runs is always the one in
  the checkpoint, never arguments from the client.
- The server checkpoints the resolved tool identity with the model's tool call.
  MCP identity includes its source and a digest of the configured URL (never the
  URL itself). Resume is refused if that identity is missing, ambiguous, or no
  longer matches the registered tool; this also applies to older pending
  approvals, which must be restarted with a new message.
- A new user message instead of an answer cancels the paused calls (deepagents'
  `PatchToolCallsMiddleware` answers them as cancelled); they never run.
- A persisted conversation runs one request at a time (Redis lock in
  `chat_router.py`); a second one gets 409, so an approved call never runs twice.
- Approval-bound tools are left out wherever a run could not pause and continue,
  i.e. without a checkpointer (`persist: false`, e.g. assistant previews).

## What used to be here, and why it's gone

- **`ToolCollection.add_instructions`** - injected a system message describing
  enabled tools. Deleted: it had zero callers anywhere in the service.
- **`tool_collection` field on `_ConfiguredLangChainAgentGraph`/
  `MUCGPTAgent`** (`deep_agent.py`) - stored on `self`, never read
  again. Deleted; only the resolved `tools: list[BaseTool]` is threaded
  through.
- **`llm_user`/`assistant_id` params on `get_tools`/`_bind_model`** - meant to
  tag the local tools' own LLM calls with the requesting user and
  assistant, same as the main model gets. Deleted because they were
  structurally unreachable: tools are constructed in `init_agent()`, but
  `llm_user` (a department-prefix derived from `user_info.department`) and
  `assistant_id` are only computed later, per-call, inside
  `AgentExecutor.run_with_streaming`/`run_without_streaming`
  (`agent_executor.py`) - by which point the tool objects (with their model
  baked into a closure) already exist. The only real call site
  (`init_app.py::init_agent`) never passed them, so this was already dead in
  practice.

  Local tools now receive that request data at execution time through
  `ToolRuntime.context`, so their nested model calls no longer depend on
  construction-time bindings.
