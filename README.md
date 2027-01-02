<!-- PROJECT LOGO -->
<div align="center">
  <img src="mucgpt-frontend/src/assets/edelweiss_full_borderd.svg" alt="MUCGPT logo" width="900" />
</div>
<br />

<div align="center">

<!-- Project / Meta -->

### Project Information

[![Made with love by it@M][made-with-love-shield]][itm-opensource]
[![Gitmoij][gitmoij-shield]][gitmoij]
[![GitHub license][license-shield]][license]

<!-- Tech Stack -->

### Technology Stack

![Supported python versions][python-versions-shield]
![Supported npm versions][npm-versions-shield]
[![uv][uv-shield]][uv]
[![FastAPI][fastapi-shield]][fastapi]
[![React][react-shield]][react]
[![Postgres][postgres-shield]][postgres]
[![LangGraph][langgraph-shield]][langgraph]

<!-- CI -->

### Build Status

[![Assistant-service tests][assistant-service-tests-shield]][assistant-service-tests]
[![Core service tests][core-service-tests-shield]][core-service-tests]
[![Frontend tests][frontend-tests-shield]][frontend-tests]
[![E2E mock LLM checks][e2e-mock-llm-tests-shield]][e2e-mock-llm-tests]

<!-- Container Images -->

### Container Images

[![Frontend version][frontend-version-shield]][frontend-container]
[![Core service version][core-service-version-shield]][core-service-container]
[![Core migrations version][core-migrations-version-shield]][core-migrations-container]
[![Assistant service version][assistant-service-version-shield]][assistant-service-container]
[![Migrations service version][migrations-service-version-shield]][migrations-service-container]

All release images are published to GitHub Container Registry (links above) and mirrored to the [openCode container registry][opencode-container-registry] — same tags, same runnable platform images. Tags, pull examples, and database migration ordering: [Run with Docker](https://mucgpt.oss.muenchen.de/operations/docker-stack).

[![Frontend version][frontend-opencode-version-shield]][opencode-container-registry]
[![Core service version][core-opencode-version-shield]][opencode-container-registry]
[![Core migrations version][core-migrations-opencode-version-shield]][opencode-container-registry]
[![Assistant service version][assistant-opencode-version-shield]][opencode-container-registry]
[![Migrations service version][migrations-opencode-version-shield]][opencode-container-registry]

</div>

<!-- ABOUT THE PROJECT -->

[made-with-love-shield]: https://img.shields.io/badge/made%20with%20%E2%9D%A4%20by-it%40M-blue?style=for-the-badge
[license-shield]: https://img.shields.io/github/license/it-at-m/itm-prettier-codeformat?style=for-the-badge&color=blue
[python-versions-shield]: https://img.shields.io/badge/python-3.13-blue?style=for-the-badge
[gitmoij-shield]: https://img.shields.io/badge/gitmoij-😜😍-blue?style=for-the-badge
[npm-versions-shield]: https://img.shields.io/badge/node-24+-blue?style=for-the-badge
[uv-shield]: https://img.shields.io/badge/⚡-uv-blue?style=for-the-badge
[fastapi-shield]: https://img.shields.io/badge/fastapi-blue?style=for-the-badge&logo=fastapi&logoColor=white
[react-shield]: https://shields.io/badge/react-blue?logo=react&style=for-the-badge&logoColor=white
[postgres-shield]: https://img.shields.io/badge/postgres-blue?&style=for-the-badge&logo=postgresql&logoColor=white
[langgraph-shield]: https://img.shields.io/badge/LangGraph-blue?&style=for-the-badge&logo=langgraph&logoColor=white
<!-- Note: shields tag filters are plain globs — no character classes or exclusions.
     `mucgpt-core-*` therefore also matches `mucgpt-core-migrations-*` tags (harmless while
     the core tag is created after the migrations tag in each release train), and
     `mucgpt-assistant-0*` exists to avoid matching `mucgpt-assistant-migrations-*`; update
     it when the assistant service moves past 0.x. -->
[frontend-version-shield]: https://img.shields.io/github/v/tag/it-at-m/mucgpt?filter=mucgpt-frontend-*&label=frontend&style=for-the-badge&color=blue
[core-service-version-shield]: https://img.shields.io/github/v/tag/it-at-m/mucgpt?filter=mucgpt-core-*&label=core-service&style=for-the-badge&color=blue
[core-migrations-version-shield]: https://img.shields.io/github/v/tag/it-at-m/mucgpt?filter=mucgpt-core-migrations-*&label=core-migrations&style=for-the-badge&color=blue
[assistant-service-version-shield]: https://img.shields.io/github/v/tag/it-at-m/mucgpt?filter=mucgpt-assistant-0*&label=assistant-service&style=for-the-badge&color=blue
[migrations-service-version-shield]: https://img.shields.io/github/v/tag/it-at-m/mucgpt?filter=mucgpt-assistant-migrations-*&label=migrations&style=for-the-badge&color=blue
<!-- The openCode badges read the newest matching git tag from the GitLab mirror
     (server-side prefix search, newest tag first). The `core`/`assistant` prefixes also
     match their `-migrations` sibling tags; the value stays correct as long as no
     migrations tag is created after the newest sibling tag. GitLab search cannot exclude
     the siblings and shields cannot post-process the JSON response. -->
[frontend-opencode-version-shield]: https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fgitlab.opencode.de%2Fapi%2Fv4%2Fprojects%2F7202%2Frepository%2Ftags%3Fsearch%3D%255Emucgpt-frontend-%26order_by%3Dupdated%26sort%3Ddesc%26per_page%3D1&query=%24%5B0%5D.name&label=openCode%20frontend&style=for-the-badge&color=blue
[core-opencode-version-shield]: https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fgitlab.opencode.de%2Fapi%2Fv4%2Fprojects%2F7202%2Frepository%2Ftags%3Fsearch%3D%255Emucgpt-core-%26order_by%3Dupdated%26sort%3Ddesc%26per_page%3D1&query=%24%5B0%5D.name&label=openCode%20core&style=for-the-badge&color=blue
[core-migrations-opencode-version-shield]: https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fgitlab.opencode.de%2Fapi%2Fv4%2Fprojects%2F7202%2Frepository%2Ftags%3Fsearch%3D%255Emucgpt-core-migrations-%26order_by%3Dupdated%26sort%3Ddesc%26per_page%3D1&query=%24%5B0%5D.name&label=openCode%20core%20migrations&style=for-the-badge&color=blue
[assistant-opencode-version-shield]: https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fgitlab.opencode.de%2Fapi%2Fv4%2Fprojects%2F7202%2Frepository%2Ftags%3Fsearch%3D%255Emucgpt-assistant-%26order_by%3Dupdated%26sort%3Ddesc%26per_page%3D1&query=%24%5B0%5D.name&label=openCode%20assistant&style=for-the-badge&color=blue
[migrations-opencode-version-shield]: https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fgitlab.opencode.de%2Fapi%2Fv4%2Fprojects%2F7202%2Frepository%2Ftags%3Fsearch%3D%255Emucgpt-assistant-migrations-%26order_by%3Dupdated%26sort%3Ddesc%26per_page%3D1&query=%24%5B0%5D.name&label=openCode%20migrations&style=for-the-badge&color=blue
[assistant-service-tests-shield]: https://github.com/it-at-m/mucgpt/actions/workflows/test-assistant-service.yaml/badge.svg
[core-service-tests-shield]: https://github.com/it-at-m/mucgpt/actions/workflows/test-core-service.yaml/badge.svg
[frontend-tests-shield]: https://github.com/it-at-m/mucgpt/actions/workflows/test-frontend.yaml/badge.svg
[e2e-mock-llm-tests-shield]: https://github.com/it-at-m/mucgpt/actions/workflows/test-e2e-mock-llm.yaml/badge.svg
[assistant-service-tests]: https://github.com/it-at-m/mucgpt/actions/workflows/test-assistant-service.yaml
[core-service-tests]: https://github.com/it-at-m/mucgpt/actions/workflows/test-core-service.yaml
[frontend-tests]: https://github.com/it-at-m/mucgpt/actions/workflows/test-frontend.yaml
[e2e-mock-llm-tests]: https://github.com/it-at-m/mucgpt/actions/workflows/test-e2e-mock-llm.yaml
[frontend-container]: https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-frontend
[core-service-container]: https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-core
[core-migrations-container]: https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-core-migrations
[assistant-service-container]: https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-assistant
[migrations-service-container]: https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-assistant-migrations
[opencode-container-registry]: https://gitlab.opencode.de/landeshauptstadt-muenchen/mucgpt/container_registry

MUCGPT is a web interface to large language models (LLMs) for public administration, built by [it@M](https://opensource.muenchen.de/) (City of Munich). Users chat with an agentic system that can use tools (including MCP), work on a shared canvas, and create and share **assistants** — reusable configurations of the agent with their own system prompts and enabled tools. Roles and rights management is facilitated by access to an OpenID Connect provider.

The [documentation](https://mucgpt.oss.muenchen.de/) describes all capabilities in detail; the [open issues](https://github.com/it-at-m/mucgpt/issues) list proposed features and known issues.

## Table of contents

- [Built With](#️built-with)
- [Getting Started](#getting-started)
- [Roadmap](#%EF%B8%8F-roadmap)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [License](#license)
- [Contact](#contact)

[itm-opensource]: https://opensource.muenchen.de/
[license]: https://github.com/it-at-m/mucgpt/blob/main/LICENSE
[gitmoij]: https://gitmoji.dev/
[uv]: https://github.com/astral-sh/uv
[fastapi]: https://fastapi.tiangolo.com/
[postgres]: https://www.postgresql.org/
[langgraph]: https://langchain-ai.github.io/langgraph/
[react]: https://react.dev/

## ⚒️ Built With

### Backend

- [Python 3.13](https://www.python.org/downloads/)
- [FastAPI](https://fastapi.tiangolo.com/)
- [LangGraph](https://www.langchain.com/langgraph)

### Frontend

- [React](https://de.react.dev/)
- [Typescript](https://www.typescriptlang.org/)
- [Javascript](https://wiki.selfhtml.org/wiki/JavaScript)

### Deployment

- [Node.js 24+](https://nodejs.org/en/download/package-manager)
- [Git](https://git-scm.com/downloads)
- Python 3.13
- [uv](https://github.com/astral-sh/uv)
- Docker

## 🏃‍♂️‍➡️ Getting started

Please check the [Getting Started documentation](https://mucgpt.oss.muenchen.de/operations/getting-started) for detailed instructions on configuration, LDAP, SSO, MCP setup, and running the application.

## 🛤️ Roadmap

The roadmap — what shipped in 2026 and what is planned next — lives in the [documentation](https://mucgpt.oss.muenchen.de/product/roadmap).

## 📃 Documentation

The full documentation is rendered at **[mucgpt.oss.muenchen.de](https://mucgpt.oss.muenchen.de/)** — features, getting started, operations guides, AI governance, architecture, and developer docs (sources in [`docs/`](https://github.com/it-at-m/mucgpt/tree/main/docs)).

### Architecture Overview

MUCGPT uses a modern microservices architecture: a React frontend that receives agent runs as an [AG-UI](https://docs.ag-ui.com/) event stream, a Java [RefArch API gateway](https://refarch.oss.muenchen.de/gateway.html) with OpenID Connect single sign-on, two Python FastAPI services — the core service (LangGraph agent orchestration, tools, document parsing, persistence) and the assistant service (assistant configurations and sharing) — plus PostgreSQL, Redis/Valkey, and Keycloak.

<!-- markdownlint-disable MD033 -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/architecture-dark.png">
  <img alt="MUCGPT Architecture Diagram" src="docs/architecture.png">
</picture>
<!-- markdownlint-enable MD033 -->

The full component overview — service responsibilities, integrations (LLM gateways, MCP servers, Langfuse), and the rendered diagram — is part of the [architecture documentation](https://mucgpt.oss.muenchen.de/product/architecture).

## 🖊️ Contributing

Contributions are what make the open source community such an amazing place to learn, inspire, and create. Any contributions you make are **greatly appreciated**.

If you have a suggestion that would make this better, please open an issue with the tag "enhancement", fork the repo and create a pull request. You can also simply open an issue with the tag "enhancement".
Don't forget to give the project a star! Thanks again!

See [CONTRIBUTING.md](/CONTRIBUTING.md) for the contribution flow — including the **feature documentation checklist** that lists which docs to update (here and in the external docs repos) when a big new feature is implemented.

1. Open an issue with the tag "enhancement"
2. Fork the Project
3. Create your Feature Branch (`git checkout -b feature/AmazingFeature`)
4. Commit your Changes (`git commit -m 'Add some AmazingFeature'`)
5. Push to the Branch (`git push origin feature/AmazingFeature`)
6. Open a Pull Request

More about this in the [CODE_OF_CONDUCT](/CODE_OF_CONDUCT.md) file.

## 📝 License

Distributed under the MIT License. See [LICENSE](LICENSE) file for more information.

## 📬 Contact

it@M - <mucgpt@muenchen.de>
