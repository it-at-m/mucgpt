# Developer documentation

Internal documentation for MUCGPT contributors and maintainers. These files are
not part of the public VitePress documentation site in [`docs/`](../docs/).

| Document                                                | Contents                                                                     |
| ------------------------------------------------------- | ---------------------------------------------------------------------------- |
| [DEVELOPMENT.md](DEVELOPMENT.md)                        | uv workflow, tests, linting, type checking, releases, license tooling        |
| [AG_UI_CHAT.md](AG_UI_CHAT.md)                          | AG-UI chat endpoint request contract (request shapes, negotiation, `mucgpt`) |
| [conversation-persistence.md](conversation-persistence.md) | Server-side chat persistence, deletion, and rollout procedure             |
| [virtual-file-system/README.md](virtual-file-system/README.md) | The read-only `/documents/` virtual filesystem mount for chat requests |
| [architecture/](architecture/)                          | Deep-Agent runtime, AG-UI streaming, and tools/MCP diagrams (Excalidraw + PNG) |
