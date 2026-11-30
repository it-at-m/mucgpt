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
[![GitHub release version][github-release-shield]][releases]
[![Demo-Frontend][pages-shield]][pages]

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

<!-- Container Images -->

### Container Images

[![Frontend version][frontend-version-shield]][frontend-container]
[![Core service version][core-service-version-shield]][core-service-container]
[![Core migrations version][core-migrations-version-shield]][core-migrations-container]
[![Assistant service version][assistant-service-version-shield]][assistant-service-container]
[![Migrations service version][migrations-service-version-shield]][migrations-service-container]

All release images are published to GitHub Container Registry (links above) and mirrored to the openCode container registry (GitLab registry of gitlab.opencode.de). You find the links below. Both carry the same tags (`<version>` and `latest`) and the same runnable platform images, so you can pull from whichever registry suits your deployment:

[![Frontend version][frontend-opencode-version-shield]][opencode-container-registry]
[![Core service version][core-opencode-version-shield]][opencode-container-registry]
[![Core migrations version][core-migrations-opencode-version-shield]][opencode-container-registry]
[![Assistant service version][assistant-opencode-version-shield]][opencode-container-registry]
[![Migrations service version][migrations-opencode-version-shield]][opencode-container-registry]

</div>

<!-- ABOUT THE PROJECT -->

[made-with-love-shield]: https://img.shields.io/badge/made%20with%20%E2%9D%A4%20by-it%40M-blue?style=for-the-badge
[license-shield]: https://img.shields.io/github/license/it-at-m/itm-prettier-codeformat?style=for-the-badge&color=blue
[github-release-shield]: https://img.shields.io/github/v/release/it-at-m/mucgpt?style=for-the-badge&color=blue
[python-versions-shield]: https://img.shields.io/badge/python-3.13-blue?style=for-the-badge
[gitmoij-shield]: https://img.shields.io/badge/gitmoij-😜😍-blue?style=for-the-badge
[npm-versions-shield]: https://img.shields.io/badge/node-24+-blue?style=for-the-badge
[uv-shield]: https://img.shields.io/badge/⚡-uv-blue?style=for-the-badge
[fastapi-shield]: https://img.shields.io/badge/fastapi-blue?style=for-the-badge&logo=fastapi&logoColor=white
[react-shield]: https://shields.io/badge/react-blue?logo=react&style=for-the-badge&logoColor=white
[postgres-shield]: https://img.shields.io/badge/postgres-blue?&style=for-the-badge&logo=postgresql&logoColor=white
[langgraph-shield]: https://img.shields.io/badge/LangGraph-blue?&style=for-the-badge&logo=langgraph&logoColor=white
[pages-shield]: https://img.shields.io/badge/Demo-blue?logo=github&logoColor=white&style=for-the-badge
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
[assistant-service-tests]: https://github.com/it-at-m/mucgpt/actions/workflows/test-assistant-service.yaml
[core-service-tests]: https://github.com/it-at-m/mucgpt/actions/workflows/test-core-service.yaml
[frontend-container]: https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-frontend
[core-service-container]: https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-core
[core-migrations-container]: https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-core-migrations
[assistant-service-container]: https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-assistant
[migrations-service-container]: https://github.com/it-at-m/mucgpt/pkgs/container/mucgpt%2Fmucgpt-assistant-migrations
[opencode-container-registry]: https://gitlab.opencode.de/landeshauptstadt-muenchen/mucgpt/container_registry

MUCGPT is a system that enables users to interact with a large language model (LLM) through a web interface. This interaction is facilitated by an agentic system that can access several tools. To get a feel for it, take a look at our [demo frontend](https://it-at-m.github.io/mucgpt/).

Roles and rights management is facilitated by access to an OpenID Connect provider.

Users can create their own assistants and share them within the organization. A personal assistant is a configuration of the MUCGPT agent, particularly the activated tools and system prompts.

See the [open issues](https://github.com/it-at-m/mucgpt/issues) for a full list of proposed features (and known issues).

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
[releases]: https://github.com/it-at-m/mucgpt/releases
[gitmoij]: https://gitmoji.dev/
[uv]: https://github.com/astral-sh/uv
[fastapi]: https://fastapi.tiangolo.com/
[postgres]: https://www.postgresql.org/
[langgraph]: https://langchain-ai.github.io/langgraph/
[pages]: https://it-at-m.github.io/mucgpt/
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

Please check the [Getting Started documentation](docs/GETTING_STARTED.md) for detailed instructions on configuration, LDAP, SSO, MCP setup, and running the application.

## 🛤️ Roadmap

```mermaid
%%{init:
{
  "theme": "base",
  "themeVariables": {
      "primaryColor": "#F8B6B8",
      "primaryTextColor": "#222222",
      "primaryBorderColor": "#F6A6A6",
      "lineColor": "#FFE5B4",
      "secondaryColor": "#B6E2D3",
      "tertiaryColor": "#FFFFFF",
      "background": "#FFF8F0",
      "fontSize": "18px",
      "fontFamily": "Inter, sans-serif"
  }
}
}%%
timeline
  title 🚀 MUCGPT Roadmap (July 2026)

  section 🔄 Ongoing
    Improve UI/UX
    Improve agentic capabilities

  section 2.0.x 🛠️ Admin Tools
    Add admin/beta user roles
    Delete/disable assistants
    Track assistant stats 📊

  section 2.1 📄 Chat with Docs
    Upload docs (limited)
    Search web 🌐

  section 2.2 🔒 Privacy Update
    Internal vs. confidential areas
    Restrict models/tools/assistants in each area

  section 2.3 🧠 Knowledge Base
    Sync chats across devices
    Assistants use KB data
```

## 📃 Documentation

## Architecture Overview

MUCGPT uses a modern microservices architecture optimized for scalability and maintainability:

- **Frontend**: User interface layer built with React; receives agent runs as an [AG-UI](https://docs.ag-ui.com/) event stream
- **API Gateway**: Entry point for all client requests
- **Core Service**: LLM agent orchestration and tool integration
- **Assistant Service**: Configuration management for assistants
- **PostgreSQL**: Database for persistence
- **Keycloak**: Authentication and user management

<!-- markdownlint-disable MD033 -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/architecture-dark.png">
  <img alt="MUCGPT Architecture Diagram" src="docs/architecture.png">
</picture>
<!-- markdownlint-enable MD033 -->

The architecture of MUCGPT is structured into these primary components: the frontend, the core service for handling tools and the communication with the LLM, and the assistant service. Additionally, it features an API Gateway, a database, and integrates Single Sign-On (SSO) for authentication.

The frontend is based on a template from [Microsoft Azure](https://github.com/Azure-Samples/azure-search-openai-demo) and is implemented using React, Typescript and Javascript.

The framework used to implement the backends (the core- and the assistant service) of MUCGPT is called [FastAPI](https://fastapi.tiangolo.com/). It is a modern, fast (high-performance), web framework for building APIs with Python based on standard Python type hints. The `core service` uses LangGraph to connect to LLMs.
Each service provides specialized functionality:

- **Core Service**: Manages LLM interactions and orchestrates tools. It uses LangGraph to create an agent architecture that can process user requests, call appropriate tools, and generate responses.

- **AG-UI**: The Core Service streams agent runs to the frontend via the [AG-UI protocol](https://docs.ag-ui.com/), an open standard for agent–UI communication. Text, tool calls and status updates arrive as standardized events, which the frontend renders live.

- **Assistant Service**: Manages the creation, modification, and sharing of assistant configurations. These configurations define which tools are available to an agent and what system prompts guide their behavior.

- **Migration Service**: Handles database migrations for the Assistant Service, ensuring schema updates are applied consistently.

- **Document Parsing**: Extracts text and structure from uploaded documents for the Core Service. Currently, only Xberg is supported as the parsing backend.

The API Gateway is developed in Java based on the [Spring Cloud Gateway](https://spring.io/projects/spring-cloud-gateway), providing robust routing, security, and scalability for all services. [IT@M](https://github.com/it-at-m) distributes the gateway as a container image: `ghcr.io/it-at-m/refarch/refarch-gateway`. For detailed documentation, see the [gateway documentation](https://refarch.oss.muenchen.de/gateway.html).

Authentication is managed using [Keycloak](https://www.keycloak.org/), a robust open-source identity and access management solution. Keycloak handles user authentication, authorization, and user management for the MUCGPT platform, enabling secure Single Sign-On (SSO) across all services.
For more details on customizing authentication or extending user management, refer to the [Keycloak Migration Framework documentation](https://mayope.github.io/keycloakmigration/).

[Langfuse](https://langfuse.com/) is an open-source LLM observability platform that supports agent tracing and prompt management. It is optional in MUCGPT. Internal prompts can also be retrieved from Langfuse through `PROMPTS` in `core.config.yaml`; see the [Getting Started guide](docs/operations/prompts.md#prompt-configuration).

For more information, see the [MUCGPT Features documentation](/docs/FEATURES.md).

## 🖊️ Contributing

Contributions are what make the open source community such an amazing place to learn, inspire, and create. Any contributions you make are **greatly appreciated**.

If you have a suggestion that would make this better, please open an issue with the tag "enhancement", fork the repo and create a pull request. You can also simply open an issue with the tag "enhancement".
Don't forget to give the project a star! Thanks again!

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
