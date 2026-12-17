---
title: Code map
description: Where the main components, entry points, and deep dives live in the MUCGPT repository.
---

# Code map

This page is a starting index into the repository. The root `AGENTS.md` remains
the authoritative overview for coding agents; this map points to the places
where the behaviour described in the development docs lives.

## Components

| Component         | Location                                                                  | Responsibility                                                                                                         |
| ----------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Core service      | `mucgpt-core-service/app/`                                                | FastAPI app, LangGraph / Deep Agents runtime, tools, document parsing, persistence, canvas tools, compliance screening |
| Assistant service | `mucgpt-assistant-service/app/`                                           | FastAPI CRUD and sharing of assistants, LDAP organization tree, compliance verification on save                        |
| Migrations        | `mucgpt-core-service/migrations/`, `mucgpt-assistant-service/migrations/` | Alembic schemas for core and assistant databases, run by separate migration images                                     |
| Frontend          | `mucgpt-frontend/src/`                                                    | React 19 + TypeScript + Fluent UI application, canvas editor, assistant and document pages                             |
| Stack             | `stack/`                                                                  | Local Docker Compose topology (gateway, Keycloak, Postgres, Valkey, parser, MCP)                                       |
| Docs              | `docs/`                                                                   | This VitePress site                                                                                                    |
| Shared scripts    | `scripts/licenses/`                                                       | License policy, dependency inventory, third-party notices                                                              |

## Core service entry points

- `app/app.py`, `app/backend.py` — process entry and FastAPI app assembly; mounts
  API routers under `/api/` and includes `/v1` routes.
- `app/init_app.py` — lifespan warmup/destroy; initializes the agent pieces,
  persistence helpers, the document store and catalog managers, and the model
  registry.
- `app/api/routers/` — `chat`, `compliance`, `generation`, `parsing`, `system`,
  `tools`, `document`, `export`.
- `app/agent/agent_executor.py` — drives an agent run and emits AG-UI events
  with Langfuse tracing.
- `app/agent/deep_agent.py` — `MUCGPTAgent` wrapping Deep Agents; per-request
  graph and harness profile selection.
- `app/agent/middleware.py` — `ContextMiddleware`, `ToolStatusMiddleware`,
  `ToolErrorMiddleware`, `TokenUsageMiddleware`; request-scoped system prompt
  and tool filtering.
- `app/agent/tools/` — local tool specs (`spec.py`, `tools.py`, `README.md`),
  MCP loader, canvas tools, tool limits and policies.
- `app/config/settings.py` — pydantic-settings configuration, validation, and
  YAML/env precedence.
- `app/config/model_provider.py`, `harness_profiles.py` — provider/model registry
  and per-model Deep Agents harness profiles.
- `app/core/` — persistence helpers, document services and backends, compliance,
  prompt pool, virtual filesystem helpers, cache, auth.
- `app/database/` — SQLAlchemy models/sessions, document catalog and locks,
  canvas and conversation repositories, fenced checkpointer.
- `app/parsing/` — parser factory; Xberg is the supported backend.
- `app/guardrails/` — sensitive-content guardrails and scanning.
- `app/chat_migration/` — temporary browser-to-server chat import (remove after
  the migration window; see [Browser chat migration](./chat-migration.md)).
- `app/scripts/` — operator/dev diagnostics (`analyze_langfuse_trace.py`,
  `run_compliance_experiment.py`).

## Assistant service entry points

- `app/api/routers/` — `assistants`, `admin_assistants`, `users`, `department`,
  `system`.
- `app/database/assistant_repo.py`, `repo.py` — assistant persistence and
  sharing queries; immutable assistant versions live in the database.
- `app/core/organization/` — LDAP organization loader and directory cache.
- `app/core/auth.py` — role checks including the admin role.
- Schema lives in the separate `mucgpt-assistant-service/migrations/` component.

## Frontend entry points

- `src/index.tsx` — hash router and root index route; `/` renders
  `StartPageRedirect` and redirects to `/chat`. Feature pages live under
  `src/pages/` (`chat`, `assistant`, `discovery`, `documents`, `admin`,
  `tutorials`, `version`).
- `src/api/` — `core-client`, `assistant-client`, `user-client`; the chat stream
  is handled in the AG-UI client layer.
- `src/components/Canvas/` — canvas editor, diff review, versions drawer,
  limits, link and image policy.
- `src/components/AssistantDialogs/`, `AssistantDetailsSidebar/` — assistant
  creation and information surfaces.
- `src/components/MarkdownRenderer/`, `Answer/` — rendered answers and Mermaid,
  tables, code, images.
- `src/components/Transcription/`, `MicrophoneButton/` — on-device speech-to-text.
- `src/ui/theme/` — Fluent theme and app tokens. Read `DESIGN.md` for product
  design rules; `mucgpt-frontend/AGENTS.md` for frontend conventions.
- `src/mocks/` — MSW handlers for mocked development (`npm run dev`).

## Deep-dive documentation

| Topic                                    | Page                                                                                     |
| ---------------------------------------- | ---------------------------------------------------------------------------------------- |
| Agent construction, middleware, loop     | [Deep-Agent runtime](./deep-agent-runtime.md)                                            |
| Event stream to the frontend             | [AG-UI streaming](./ag-ui-streaming.md)                                                  |
| Request contract and forwarded props     | [AG-UI chat contract](./ag-ui-chat.md)                                                   |
| Tool sources, MCP, selection, approval   | [Tools & MCP](./tools-mcp.md)                                                            |
| Chat persistence and deletion            | [Conversation persistence](./conversation-persistence.md)                                |
| Documents and `/documents/` mount        | [Virtual file system](./virtual-file-system.md), [Document review](./document-review.md) |
| Canvas editing, review, versions         | [Canvas](./canvas.md)                                                                    |
| Compliance flow and verification         | [AI governance & compliance](../operations/ai-governance.md)                             |
| Browser chat import                      | [Browser chat migration](./chat-migration.md)                                            |
| Extending tools, providers, settings     | [Extending MUCGPT](./extending.md)                                                       |
| Machine-readable docs and agent workflow | [For AI agents](./for-ai-agents.md)                                                      |
