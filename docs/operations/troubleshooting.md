---
title: Troubleshooting
description: "Symptom-first entry points to diagnose and resolve MUCGPT issues."
---

# Troubleshooting

Check the service logs first; every entry below links to the page that owns the configuration.

## Startup and configuration

- **Core service fails settings validation** — usually an uppercase legacy YAML key, a missing required database field, an empty `models` list, or inline `type`/`endpoint`/`api_key` on a model entry. See [Upgrading from older versions](./configuration.md#upgrading-from-older-versions).
- **Assistant migrations fail** — `MUCGPT_ASSISTANT_DATABASE_URL` is no longer supported; provide the nested `MUCGPT_ASSISTANT_DB__HOST`, `__NAME`, `__USER` and `__PASSWORD` settings instead (see [Configuration basics](./configuration.md)).
- **Core fails at startup with a canvas or link error** — `canvas_allowed_html_tags` may only restrict the release's supported tag set, and `allowed_link_domains` rejects wildcard shapes that reach unintended hosts. See [Canvas](./canvas-whitelist.md) and [Links & images](./link-domain-allowlist.md).

## Chat and model responses

- **`Prompt configuration missing`** — prompts are fetched from Langfuse when configured; otherwise the core service uses the committed fallback files in `mucgpt-core-service/app/agent/prompt_pool/` (see [Prompt Configuration](./prompts.md#prompt-configuration)). A missing prompt means the file was removed or renamed: restore it, or configure a Langfuse prompt for that name, then rebuild the core-service image.
- **An answer stops mid-stream** — the model provider or gateway may have terminated the generation with a content policy (`content_filter` / `content_policy_violation`). Analyze the trace with `app/scripts/analyze_langfuse_trace.py` (see [Analyzing a single run](./observability.md#analyzing-a-single-run)); the application reports the failure, but the provider policy itself cannot be removed by MUCGPT.

## Authentication and access

- **`401` on every request** — the gateway did not forward a valid access token, or the token cannot be parsed. Check the gateway configuration and that the client sends the `Authorization` header.
- **`403` with "no access"** — the token is valid but holds none of the configured roles. Check `sso.role` / `sso.admin_role` in both services and that the identity provider emits them (see [SSO & roles](./sso.md)).
- **Admin functions unavailable** — `sso.admin_role` is unset or missing from the token; admin endpoints require it (`403 Administrator role required`).
- **Empty department tree in the assistant UI** — check `search_base`, `search_filter` and `required_attributes` against your directory schema, the ignore rules (`ignored_ou_*`), and TLS settings (`use_ssl`, `verify_ssl`, `ca_cert_file`). See [LDAP](./ldap.md).

## Database and migrations

- **Runtime database errors after an upgrade** — the core service does not create or upgrade its schema at startup. Stop writers, run the matching `mucgpt-core-migrations` Job to completion, then roll out the core image. Deploying the image before its migration Job, or keeping a stale migration image, causes runtime errors. See [Database migration ordering](./docker-stack.md#database-migration-ordering) and the [conversation persistence rollout](../development/conversation-persistence.md#schema-migration-and-rollout).
- **Overlapping migration Jobs fail after 30 seconds** — Jobs serialize through a PostgreSQL advisory lock. Set `MIGRATION_LOCK_TIMEOUT=0` to wait for the active Job instead of failing.

## MCP and tools

- **New or renamed MCP tools do not appear** — tools are cached per user for `mcp.cache_ttl` (default 12 h). Wait for expiry, or refresh the current user's tool list with the authenticated `GET /api/backend/v1/tools?force_reload=true` endpoint. `mcp.force_reload: true` instead disables cache reads on every agent tool load and requires a core-service restart after configuration changes. See [MCP](./mcp.md#sources).
- **A tool returns a budget error** — the per-turn tool budget was exhausted. Raise `run_limit` on the source or for that tool via `overrides` (see [Tool call budgets](./mcp.md#tool-call-budgets)).
- **A tool call asks for approval unexpectedly** — `require_approval` is enabled on the source or on a tool override; the confirmation shows the configured `data_classification` (see [Approval and data classification](./mcp.md#approval-and-data-classification)).

## Documents, canvas and links

- **A document cannot be attached to a chat** — `POST /v1/documents` returns `202`, and the document stays `pending_review` until its owner has reviewed and confirmed it; only confirmed documents are selectable. The library keeps it with a pending review, where the review can be resumed (see [Documents](./documents.md#document-review-and-sensitive-content-guardrails)).
- **Upload or review returns HTTP 503** — the scanner failed, and an unscanned revision cannot be published. Retry; persistent failures usually mean the core service is misconfigured or the file is unreadable.
- **The agent cannot read attached documents** — the parser must be enabled (`parser_backend: "xberg"`, `xberg_url`), and the model needs the filesystem built-ins (`read_file`, `grep`, …) under its `deep_agent.enabled_builtin_tools` (see [Documents](./documents.md#virtual-filesystem-for-selected-documents)).

## On-device transcription

- **No microphone button** — the server reports `transcription_enabled` as false when transcription is disabled, `transcription_model` is missing, or its id is unknown to the frontend registry.
- **Microphone is greyed out** — the model is awaiting download (the panel offers the download), or it is a WebGPU-only model on hardware without WebGPU. See [On-device models](./transcription.md).
