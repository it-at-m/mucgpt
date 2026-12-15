---
title: Operations
description: "Overview of operating MUCGPT: deployment, configuration, identity, models, connectors, governance, and helper scripts."
---

# Operations

Everything an operator needs to get MUCGPT running, connect it to your infrastructure, and keep it running. The pages are grouped the same way as the sidebar; a single table of every setting is in the [settings overview](./feature-overview.md).

::: warning Local development and demo only
The Docker Compose setup described in the quick start is intended exclusively for isolated local development and demonstrations. Do not use it unchanged for production or test systems; those systems require a separate, non-public and appropriately secured deployment procedure.
:::

::: warning Database migration ordering
The core service does not create or upgrade its database schema at startup: run the matching `mucgpt-core-migrations` Job to completion **before** rolling out a new core image. Deploying the image first, or retaining a stale migration image, causes runtime database errors. See [Database migration ordering](./docker-stack.md#database-migration-ordering).
:::

## Start here

- [Operating safely](./safe-operation.md) — go-live checklist, upgrade lifecycle, capacity, and incident response.
- [Quick start](./getting-started.md) — start the full stack on one machine.
- [Configuration basics](./configuration.md) — where settings live, how secrets are provided, which source wins.
- [Services & storage](./services.md) — PostgreSQL and Redis/Valkey connections, backups, cache lifetimes.
- [Tracing & observability](./observability.md) — optional Langfuse tracing and the health checks.
- [Deployment](./docker-stack.md) — prebuilt images, release tags, database migration ordering.
- [Troubleshooting](./troubleshooting.md) — symptom-first entry points into the right page.
- [Helper scripts](./scripts/index.md) — operational scripts starting with the agent-ops diagnostics.

## Identity & access

- [SSO & roles](./sso.md) — connect the identity provider and define who may use MUCGPT or the admin API.
- [LDAP organization tree](./ldap.md) — the department tree used to scope assistant publishing.

## Models, prompts & connectors

- [Language models](./models.md) — providers, model entries, and the model picker metadata.
- [Prompts](./prompts.md) — system and generation prompts, with committed fallbacks per deployment.
- [MCP & tool budgets](./mcp.md) — connect MCP servers, approvals, and per-turn tool limits.
- [On-device models](./transcription.md) — browser speech-to-text and its model line-up.

## Feature configuration

- [Documents](./documents.md) — document upload and parsing, the mandatory owner review, and the document library.
- [Canvas](./canvas-whitelist.md) — raw HTML tags and content limits of the canvas.
- [Links & images](./link-domain-allowlist.md) — trusted domains for rendered links and images.

## Governance

- [Guardrails](./guardrails.md) — centrally configured checks and their current document attachment.
- [AI governance & compliance](./ai-governance.md) — EU AI Act screening of assistant prompts and the legal review flow.
- [Data protection levels](./data-protection-policies.md) — confidentiality and personal-data levels.

## All settings

The [settings overview](./feature-overview.md) lists every operator setting, its default, and the page that documents it. Internal tuning without a user-visible effect stays with the feature it belongs to.
