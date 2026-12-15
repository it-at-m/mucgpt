---
title: Quick start
description: "Start the full MUCGPT stack on one machine for local development and demos."
---

# Quick start

> **Local development and demo only:** The Docker Compose setup described here is intended exclusively for isolated local development and demonstrations. Do not use it unchanged for production or test systems; those systems require a separate, non-public and appropriately secured deployment procedure.

This page starts the full stack on one machine. For container images, release tags and database migration ordering see [Deployment](./docker-stack.md).

Operators looking for the complete operations documentation: [Operations overview](./index.md).

## Prerequisites

- Podman or Docker with Compose.
- A `keycloak` entry in your hosts file, resolving to the machine running the stack (needed for the login redirect).
- An API key for an OpenAI-compatible LLM endpoint.

Building the services from source or working on the code? See the [development guide](../development/workflow.md).

## 1. Configure the environment

```bash
cd stack
cp .env.example .env
cp core.config.yaml.example core.config.yaml
cp assistant.config.yaml.example assistant.config.yaml
```

Add the provider API key to `.env`. The `providers.my_gateway` entry in the example config has no API key, so the core service fails settings validation without it:

```bash
echo MUCGPT_CORE_PROVIDERS__MY_GATEWAY__API_KEY=sk-your-key >> .env
```

Then adjust `core.config.yaml` (providers, models, MCP sources) and `assistant.config.yaml` (database, LDAP) for your environment.

- Configuration files, environment overrides, secrets and precedence: [Configuration basics](./configuration.md).
- Provider and model setup: [Language models](./models.md).
- Upgrading an existing installation: [Upgrading from older versions](./configuration.md#upgrading-from-older-versions).

## 2. Start the stack

The commands below use Podman. To use Docker, first apply the Postgres volume changes in the [Docker-specific stack instructions](https://github.com/it-at-m/mucgpt/blob/main/stack/README.md#using-docker-instead-of-podman); the Compose file otherwise targets rootless Podman. Then replace `podman compose` with `docker compose` and `podman volume` with `docker volume` in the commands below.

```bash
podman compose up -d
```

If a `postgres-data` volume already exists from an older setup, changing `POSTGRES_DB` does not create the `assistants` database. Preserve the existing data and create the missing database once:

```bash
podman compose exec postgres psql -U admin -d postgres -c "CREATE DATABASE assistants;"
podman compose up -d
```

Alternatively, remove the volume for a fresh start — this permanently deletes all databases stored in it:

```bash
podman compose down
podman volume rm mucgpt-stack_postgres-data
podman compose up -d
```

## 3. Open MUCGPT

| Service        | URL                     | Credentials             |
| -------------- | ----------------------- | ----------------------- |
| MUCGPT         | `http://localhost:8083` | `demo-user` / `mucgpt`  |
| MUCGPT (admin) | `http://localhost:8083` | `demo-admin` / `mucgpt` |
| Keycloak admin | `http://localhost:8100` | `admin` / `admin`       |
| pgAdmin        | `http://localhost:5050` | `admin` / `admin`       |

The demo credentials are public example values for the isolated local environment only. Never reuse them in a test or production deployment.

## Next steps

- [Deployment](./docker-stack.md) — prebuilt images, release tags, database migration order.
- [Settings overview](./feature-overview.md) — every operator setting in one place.
- [Identity & access](./sso.md) — connect your identity provider and roles.
- [MCP & tool budgets](./mcp.md) — connect MCP servers for additional tools.
