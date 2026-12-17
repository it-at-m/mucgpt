---
title: Development
description: Architecture, contracts, and contributor guides for MUCGPT.
---

# Development documentation

This section is for contributors, maintainers, and AI coding agents. It
documents how MUCGPT works internally, where the code lives, and how to extend
it safely. For product-level material see [Evaluate MUCGPT](../product/index.md);
for operating a deployment see [Operations](../operations/index.md).

## Start here

| Page                              | Contents                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------- |
| [Development guide](workflow.md)  | uv workflow, tests, linting, type checking, releases, license tooling                 |
| [E2E testing](e2e-testing.md)     | Playwright suite against the local Compose stack, login browser state                 |
| [Code map](code-map.md)           | Where components, entry points, and subsystem docs live                               |
| [For AI agents](for-ai-agents.md) | Authoritative sources, documentation map, machine-readable output, and working checks |

## Architecture and contracts

| Page                                                    | Contents                                                                   |
| ------------------------------------------------------- | -------------------------------------------------------------------------- |
| [AG-UI streaming](ag-ui-streaming.md)                   | How a chat run streams AG-UI events from the core service to the frontend  |
| [Deep-Agent runtime](deep-agent-runtime.md)             | Agent construction per request, middleware, and the agent loop             |
| [Tools & MCP](tools-mcp.md)                             | Tool sources, per-user loading, selection and approval                     |
| [AG-UI chat contract](ag-ui-chat.md)                    | Request shapes, version negotiation, the `forwardedProps.mucgpt` namespace |
| [Conversation persistence](conversation-persistence.md) | Server-side chat persistence, deletion, and rollout procedure              |
| [Browser chat migration](chat-migration.md)             | Temporary import of browser-only chats (IndexedDB) into the server         |
| [Virtual file system](virtual-file-system.md)           | The read-only `/documents/` mount and the document library                 |
| [Document review pipeline](document-review.md)          | Parsing, owner review, guardrails, publication, and recovery               |
| [Canvas](canvas.md)                                     | Canvas tools, persistence, review, versions, and limits                    |

Compliance screening, verification, and version lifecycle are detailed on the
operator page [AI governance & compliance](../operations/ai-governance.md); it is
the canonical technical description of that flow.

## Extending and maintaining

| Page                             | Contents                                                                      |
| -------------------------------- | ----------------------------------------------------------------------------- |
| [Extending MUCGPT](extending.md) | Add a local tool, an MCP server, a model provider, or a configuration setting |

The current product overview is `docs/architecture.excalidraw`. The older `docs/architecture/01-overview.excalidraw` is retained as a historical reference, not a second current overview. The runtime diagrams under `docs/development/architecture/` are editable Excalidraw sources next to their rendered PNGs. See [diagram maintenance](workflow.md#maintaining-diagrams) and [the runtime sources on GitHub](https://github.com/it-at-m/mucgpt/tree/main/docs/development/architecture).
