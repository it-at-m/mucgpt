---
title: Services & storage
---

# Services & storage

MUCGPT persists data in PostgreSQL and caches in Redis/Valkey. The core and assistant services each have their own connection settings and can share a PostgreSQL server, but they must use separate databases.

Both layers are part of every deployment — the services connect to them at startup.

## Databases

**Core service** — chats, canvas documents, the document catalog and the LangGraph checkpoints:

```yaml
db:
    host: "postgres"
    port: 5432
    name: "mucgpt" # any database name; the Compose stack uses "checkpoints"
    user: "mucgpt"
    # Provide the password via MUCGPT_CORE_DB__PASSWORD instead of storing it here.
```

**Assistant service** — assistants, their versions and subscriptions:

```yaml
db:
    host: "postgres"
    port: 5432
    name: "assistants"
    user: "mucgpt"
    # schema: "mucgpt" # optional: sets search_path to this PostgreSQL schema
    # Provide the password via MUCGPT_ASSISTANT_DB__PASSWORD instead of storing it here.
```

Override any field with the `MUCGPT_CORE_DB__…` / `MUCGPT_ASSISTANT_DB__…` environment variables (`HOST`, `PORT`, `NAME`, `USER`, `PASSWORD`, and `SCHEMA` for the assistant service). A complete connection URL cannot be set as a single variable.

## Cache

Redis/Valkey holds time-limited caches, not source data:

```yaml
redis:
    host: "valkey"
    port: 6379
    username: "default" # optional
    # Provide the password via MUCGPT_CORE_REDIS__PASSWORD / MUCGPT_ASSISTANT_REDIS__PASSWORD.
```

| Cached data                               | Service   | TTL setting                    | Default |
| ----------------------------------------- | --------- | ------------------------------ | ------- |
| MCP tool metadata                         | core      | `mcp.cache_ttl`                | 12 h    |
| LDAP/Active Directory department tree     | assistant | `ldap.cache_ttl`               | 14 days |
| Assistant compliance verification results | core      | `compliance_cache_ttl_seconds` | 30 min  |

Every entry expires on its own; the caches can be emptied at any time and rebuild on the next request. Redis is still required — the services initialize the connection at startup.

## Operational notes

- **Back up the PostgreSQL databases** (both of them): they are the source of truth for conversations, documents, assistants and subscriptions. Redis needs no backup.
- **Schema changes go through the migration images**, never through manual DDL. See [Deployment](./docker-stack.md) for the required order and the [conversation persistence rollout](../development/conversation-persistence.md#schema-migration-and-rollout) for the fence-aware procedure.
- **Credentials belong in environment variables**, not in `config.yaml` (see [Configuration basics](./configuration.md#secrets)).
