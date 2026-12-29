---
title: Architecture
---

# Architecture

MUCGPT uses a modern microservices architecture optimized for scalability and maintainability:

- **Frontend**: User interface layer built with React (based on a template from [Microsoft Azure](https://github.com/Azure-Samples/azure-search-openai-demo)); receives agent runs as an [AG-UI](https://docs.ag-ui.com/) event stream
- **API Gateway**: Entry point for all client requests, based on the Spring-based [RefArch gateway](https://refarch.oss.muenchen.de/gateway.html) with OAuth2/OpenID Connect
- **Core service**: LLM agent orchestration (LangGraph / Deep Agents), tool integration, document parsing, and server-side conversation persistence
- **Assistant service**: Configuration management for assistants — creation, modification, and sharing
- **PostgreSQL**: Separate core and assistant databases for persistent data
- **Identity provider**: OpenID Connect authentication (Keycloak in the local stack)

![MUCGPT architecture overview](../architecture.png){.light-only}
![MUCGPT architecture overview (dark mode)](../architecture-dark.png){.dark-only}

## Components in detail

The user talks to a Java **API gateway** that handles OpenID Connect login and token validation (single sign-on via Keycloak). Behind it, two Python **FastAPI** services split the work:

- **MUCGPT-Core** orchestrates the LLM agent with [LangGraph](https://www.langchain.com/langgraph) and Deep Agents, exposes local and MCP tools, parses uploaded documents (via Xberg), and persists conversations and canvas documents in PostgreSQL.
- **MUCGPT-Assistants** manages assistant configurations and their sharing scope, using the LDAP department tree for organizational scoping.

The core service connects to an **OpenAI-compatible or Azure LLM provider**, optional **MCP servers** for additional tools, optional **tracing and prompts** via [Langfuse](https://langfuse.com/) (see [Tracing & observability](../operations/observability.md)), and an optional **document parsing service** (Xberg). Both services use Redis/Valkey for caching and coordination, including shared compliance verification results. They use separate PostgreSQL databases, which may reside on the same server. The local Compose stack uses separate PostgreSQL instances and Keycloak; other deployments can use a different OIDC provider. Each database has a separate run-once migration component.

## Deep dive

Detailed runtime diagrams live in the development section: [AG-UI streaming](../development/ag-ui-streaming.md), the [Deep-Agent runtime](../development/deep-agent-runtime.md), and [Tools & MCP](../development/tools-mcp.md).
