---
title: Operating safely
description: A checklist and lifecycle guide for running MUCGPT with safe configuration, backups, upgrades, and monitoring.
---

# Operating safely

This page is the operator’s checklist for running MUCGPT responsibly. It links
the concrete settings and procedures to the pages that document them, and
covers the lifecycle from first deployment to upgrades and incident response.

## Before you go live

### Identity and access

- Connect your identity provider and define the administrator role. Admin
  endpoints (including the legal review queue) require it. See
  [SSO & roles](./sso.md).
- Restrict who receives the administrator role and review it regularly.
- If you use departmental sharing, connect LDAP and confirm the organization
  tree resolves as expected. See [LDAP organization tree](./ldap.md).

### Network and exposure

- Publish only the API gateway and the frontend. Keep the core service, the
  assistant service, PostgreSQL, Redis/Valkey, and optional parser services on
  the internal network.
- Terminate TLS at your ingress or gateway and enforce it for users.
- Never expose the local Docker Compose setup as a production or test
  deployment and never reuse its demo credentials. See [Deployment](./docker-stack.md).

### Secrets and configuration

- Provide database passwords, provider API keys, and other secrets through
  environment variables, not in `config.yaml`. See
  [Configuration basics](./configuration.md).
- Use the standard `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, and
  `LANGFUSE_HOST` variables. The old `MUCGPT_CORE_LANGFUSE__*` variables are
  silently ignored.
- Know which settings need a service restart and keep your configuration in
  version control without secrets. Validate a configuration in a test system
  before rolling it out.

### Data protection and governance

- Configure the protection levels that apply to your organization and review
  [Data protection levels](./data-protection-policies.md) and
  [Privacy by design](../product/privacy-by-design.md).
- Decide whether Langfuse tracing is allowed. Tracing sends real request
  content to the configured Langfuse host; point it only at an approved host
  and agree on retention before enabling it. See
  [Tracing & observability](./observability.md).
- Configure [guardrails](./guardrails.md), document parsing and owner review,
  canvas HTML allowlists, and trusted domains for links and images. See
  [Documents](./documents.md), [Canvas](./canvas-whitelist.md), and
  [Links & images](./link-domain-allowlist.md).
- For MCP servers, review which tools are available, set per-turn tool budgets,
  and understand the approval flow. See [MCP & tool budgets](./mcp.md).
- Enable the EU AI Act compliance check and legal review if your governance
  process requires it, and make sure reviewers know how to process the review
  queue. See [AI governance & compliance](./ai-governance.md).

### Backups and recovery

- Back up both PostgreSQL databases: they are the source of truth for
  conversations, canvas documents, the document catalog, assistants, and
  subscriptions. See [Services & storage](./services.md).
- Redis/Valkey holds time-limited caches and needs no backup, but the core and
  assistant services must share the same instance for compliance verification
  to work.
- Test a restore into a non-production environment before you rely on a
  backup procedure.
- Keep your migration images and deployment manifests available so you can
  reproduce a release.

## Upgrade and migration lifecycle

MUCGPT releases are independently versioned per component. Follow the
database migration ordering for every release:

1. For a core release, stop accepting new generation requests and stop or drain
   every old writer before running the migration Job. Do not run the core
   migration while old writers remain.
2. Run the matching migration image as a deployment Job and wait for it to
   finish successfully **before** rolling out the new service image.
3. Roll out the service image and verify health and core flows.

The core service does not create or upgrade its database schema at startup.
Deploying a core image before its migration Job, or retaining a stale migration
image, causes runtime database errors. See
[Deployment](./docker-stack.md#database-migration-ordering) for the full
procedure.

The migration runner supports `MIGRATION_CHECK_ONLY` to connect and report the
current revision without changes, and `MIGRATION_LOCK_TIMEOUT` (0 waits
indefinitely) to coordinate overlapping Jobs. Take a fresh database backup
before running migrations.

## Capacity and limits

- Size database connections for the combined services sharing a PostgreSQL
  server. The core service keeps two psycopg pools plus two SQLAlchemy engines
  and the assistant service one pool; all pool and engine sizes are configurable
  per component, and their defaults stay modest. Keep the total below
  PostgreSQL's `max_connections`. When a service cannot obtain a connection in
  time it answers with `429` and a `Retry-After` header instead of hanging
  (RefArch-family gateways rewrite backend 5xx responses, so the busy signal
  must be a 4xx status); document operations that outlive their configured
  deadline are reported the same way. The frontend retries assistant listings
  and the document library listing transparently and shows a "try again
  shortly" message otherwise. See
  [Documents](./documents.md#postgresql-pool-sizing-and-diagnostics)
  and [Services & storage](./services.md).
- Every user has ten document library slots. Rows in `processing` or `deleting`
  keep their slot until cleanup succeeds, and the recovery sweeper reclaims
  stale rows. See [Documents](./documents.md).
- Size ingestion, cleanup, and proxy timeouts together: keep ingress timeouts
  comfortably above `documents.ingestion_timeout` plus
  `documents.cleanup_timeout`. See [Documents](./documents.md#document-operation-deadlines).
- Canvas content and editor input are bounded by configured character limits.
  See [Canvas](./canvas-whitelist.md#content-limits).
- Compliance verification relies on a shared Redis cache with a TTL. If a
  cached result expires or is evicted, run the compliance check again before
  saving.

## Monitoring and incident response

- Use the health routes for liveness and readiness probes. They confirm the
  process is serving requests but do not check database, cache, or model
  providers. Add your own checks for critical dependencies. See
  [Tracing & observability](./observability.md#health-checks).
- Collect service logs and, if enabled, Langfuse traces. When an answer stops
  mid-stream or a run looks wrong, analyze the trace with the
  [Langfuse trace analysis script](./scripts/agent-ops/langfuse-trace.md).
- Use [Troubleshooting](./troubleshooting.md) as the symptom-first entry point.
- Review [Helper scripts](./scripts/index.md) before running diagnostics against
  a productive deployment; diagnostics can print content unless content output
  is left disabled.
