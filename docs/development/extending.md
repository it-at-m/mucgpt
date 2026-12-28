---
title: Extending MUCGPT
description: How to add a local tool, an MCP server, a model provider, or a configuration setting.
---

# Extending MUCGPT

This page describes the common extension paths. For tool internals, the
authoritative guide is
`mucgpt-core-service/app/agent/tools/README.md`; this page summarizes it and
links to the operator documentation for configuration.

## Add a local tool

Local tools are code changes described by a `LocalTool` spec in
`app/agent/tools/`:

1. Create a module that exports a `TOOL = LocalTool(...)` with an `id` matching
   the actual tool name, a `factory` that builds the `BaseTool`, per-language
   `metadata`, `needs_model`, `is_configured`, and optional group/limit fields.
2. Register the spec in `LOCAL_TOOLS` in `app/agent/tools/tools.py`.
3. Add tests for the tool and its metadata; `GET /v1/tools` and
   `ToolCollection.get_tools()` pick the tool up automatically.

`LocalTool.build()` calls `factory(model, logger)` when `needs_model=True` and
`factory(logger)` when `needs_model=False`. Model-dependent factories receive
the unbound model; follow the pattern in `simplify.py` to
resolve the current request’s model through `ToolRuntime.context`. Respect
`LocalTool.run_limit`. `ToolStatusMiddleware` in
`mucgpt-core-service/app/agent/middleware.py` adds the required `status_message`
argument to the model-visible tool schema and normally removes it before tool
execution. A new deployment-specific switch should go through settings and
`is_configured()` rather than hard-coded environment checks.

Operator view: [Tools & MCP configuration](../operations/mcp.md).

## Add a skill

Skills are picker entries that inject a prompt instead of providing a callable
tool. They are described by a `SkillTool` spec in `app/agent/tools/skills.py`:

1. Add a `SkillTool(...)` instance with an `id` matching the picker entry,
   per-language `metadata`, and a `prompt_name` (folder defaults to `skills`).
2. Add the prompt text as `app/agent/prompt_pool/skills/<prompt_name>.md`. A
   Langfuse mapping under the `skills` folder overrides it (see
   `config.yaml.example`).
3. Register the spec in `SKILL_TOOLS` in `skills.py` and add tests for the
   metadata listing and the prompt injection.

`ContextMiddleware` inserts the resolved prompt after the system prompt on
every model call of requests that enable the skill. Skills are never handed
to the model as callable tools.

## Add an MCP server

MCP servers are a configuration change, not a code change. Add the server under
`mcp.sources` (or `MUCGPT_CORE_MCP__...` environment overrides) with its URL,
transport, optional auth/token forwarding, `group`, `run_limit`,
`require_approval`, and per-tool `overrides`.

Do not bypass `McpLoader` in `app/agent/tools/mcp.py`: per-user loading,
Redis caching with distributed locks, per-tool metadata, approvals, data
classification, and limits all depend on it. Keep the cache behavior intact —
it is deliberately load-bearing. See [Tools & MCP](./tools-mcp.md) for the
runtime flow.

Operator view: [MCP & tool budgets](../operations/mcp.md).

## Add a model provider

Providers are declared under the `providers` section in the core service
configuration, and model entries reference them by key via `provider`.
Provider keys must be lowercase and must not contain `__` so environment
overrides such as `MUCGPT_CORE_PROVIDERS__MY_GATEWAY__API_KEY` resolve
correctly. Inline connection fields on model entries are rejected at startup.

The provider/model registry lives in `app/config/model_provider.py`; provider
types and model metadata are validated in `app/config/settings.py`. Per-model
Deep Agents built-ins and harness behavior belong in
`app/config/harness_profiles.py`, not in MCP policy. Add tests for both the
configuration validation and the runtime model binding. See
[Language models](../operations/models.md) for the operator configuration.

## Add a configuration setting

Settings are pydantic-settings classes in `app/config/settings.py` with
lowercase YAML keys, nesting via `__`, and a service prefix
(`MUCGPT_CORE_` or `MUCGPT_ASSISTANT_`). Add the field with its default and
validation, wire it where it is consumed, and add tests. Tests use `pytest-env`
to inject fake configuration, so a new required setting needs a test default.

Document an operator-visible setting in
[Settings overview](../operations/feature-overview.md) and in the feature page that
owns its behaviour; internal tuning stays with the feature. Update the
English page and its German counterpart together so locale parity holds.

## Adding documentation

New pages need a German counterpart with the same heading structure. Run
`npm run check:docs` in `docs/` before committing; it builds the site and
checks internal links, anchors, and locale parity. Pages should carry
frontmatter `title` and `description`, and deep dives should cite source paths
so readers and AI agents can continue from the docs into the code.
