---
title: For AI agents
description: How to navigate MUCGPT documentation and repository conventions as an AI coding agent.
---

# For AI agents

This page is the orientation point for AI coding agents and for people who
maintain machine-readable documentation.

## Authoritative sources

- Root `AGENTS.md` is the authoritative overview of repository layout,
  configuration model, service architecture, testing quirks, and conventions.
  Read it before changing code; do not fork its content into separate docs
  pages.
- `mucgpt-frontend/AGENTS.md` and `DESIGN.md` are authoritative for frontend
  architecture, styling, accessibility, and design tokens.
- `mucgpt-core-service/app/agent/tools/README.md` is authoritative for tool
  handling.
- Conventional commit messages use gitmoji; branches use `feat/...` and pull
  requests target `main`.

## Documentation map

- `/product/` — product capabilities, integrations, privacy concepts,
  governance overview, architecture overview, roadmap.
- `/operations/` — safe operation, configuration, deployment, identity, models,
  connectors, feature configuration, governance details, helper scripts.
- `/development/` — runtime, contracts, persistence, virtual file system,
  document pipeline, canvas, extension guides, code map.

Summary pages link to the canonical page instead of duplicating detail. When
changing behavior, update the canonical page first, then any summaries that
would otherwise become wrong.

## Machine-readable output

The docs build generates `llms.txt` and `llms-full.txt` in the site output via
`vitepress-plugin-llms`, plus Markdown versions of the pages. Every page should
keep a frontmatter `title` and a one-sentence `description` so generated
summaries are useful. Deep technical pages should include exact source paths
and symbol names so an agent can open the implementation directly. Diagrams
should have text steps or tables alongside them where the diagram carries
information not present in prose.

## Working with the docs

Run `npm run check:docs` inside `docs/` — it builds VitePress and checks
internal links, anchor fragments, German/English locale parity, and required
frontmatter title/description. New pages
need a German counterpart with an identical heading structure. Do not edit
generated folders under `docs/.vitepress/dist` or `docs/.vitepress/cache`, and
do not edit `docs/node_modules`.

For code changes, run the relevant service checks from inside that service:

```bash
# Python service
uv run pytest
uv run ruff check
uv run ty check

# Frontend
npm run lint
npm run test
```

## Where to continue

- New to the codebase: start with the [Code map](./code-map.md).
- Extending tools, providers, or settings: [Extending MUCGPT](./extending.md).
- Understanding a specific subsystem: see the deep dives listed in the
  [Development overview](./index.md).
