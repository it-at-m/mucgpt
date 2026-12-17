---
title: Integrations
description: The language models, tools, identity sources, and observability systems MUCGPT can connect to.
---

# Integrations

MUCGPT is designed to fit into existing municipal infrastructure instead of
requiring a fixed vendor stack. This page summarizes what can be connected and
where the operator documentation lives.

## Language models

MUCGPT connects to any **OpenAI-compatible LLM gateway or provider**, as well
as Azure OpenAI deployments. An organization chooses which models are offered
in the model picker and can mark internal task models for background tasks such
as chat titles and assistant drafts. Model traffic stays under the
organization’s control through its own gateway or provider agreement.

- Operator guide: [Language models](../operations/models.md)
- Prompt management and overrides: [Prompts](../operations/prompts.md)

## Agents and tools

Assistants can use built-in tools as well as tools from **MCP servers** (Model
Context Protocol). MCP servers are configured by the operator, loaded per user,
and constrained by per-turn tool budgets. Operators can enable an approval flow
for each MCP source with `require_approval`. This allows internal systems to be
exposed as governed tools without changing the MUCGPT codebase.

- Operator guide: [MCP & tool budgets](../operations/mcp.md)
- Internal design: [Tools & MCP](../development/tools-mcp.md)

## Identity and organization

Users authenticate through **OpenID Connect** via the RefArch API gateway
(typically with Keycloak). Roles distinguish regular users from
administrators. Optional **LDAP** integration provides the department tree used
to scope assistant sharing.

- Operator guide: [SSO & roles](../operations/sso.md) and [LDAP organization tree](../operations/ldap.md)

## Documents and the canvas

Uploaded documents are parsed server-side by Xberg and pass through a mandatory
owner review before an assistant may read them. The collaborative canvas lets
users and the agent edit a document side by side. Trusted domains for links and
images, allowed raw HTML in the canvas, and document protection levels are
configured by the operator.

- Operator guide: [Documents](../operations/documents.md), [Canvas](../operations/canvas-whitelist.md), [Links & images](../operations/link-domain-allowlist.md)
- Feature overview: [Features](./features.md#canvas)

## Privacy and observability

Optional **Langfuse** integration supports both tracing of agent runs and
prompt management from a Langfuse folder. Tracing is disabled by default and can
be pointed at a self-hosted Langfuse instance. Speech-to-text for dictation runs
entirely in the user’s browser.

- Operator guide: [Tracing & observability](../operations/observability.md), [On-device models](../operations/transcription.md)
- Privacy concepts: [Privacy by design](./privacy-by-design.md)
