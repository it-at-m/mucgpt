---
# https://vitepress.dev/reference/default-theme-home-page
layout: home

hero:
    name: "MUCGPT"
    text: "AI for municipal work"
    tagline: A secure, self-hostable AI assistant platform for public administration — chat, reusable assistants, a collaborative canvas, and extensible tools. Built by the City of Munich, open for every organization.
    actions:
        - theme: brand
          text: Get Started
          link: /getting-started
        - theme: alt
          text: Explore Features
          link: /features
        - theme: alt
          text: GitHub
          link: https://github.com/it-at-m/mucgpt

features:
    - icon: 💬
      title: Chat
      details: Work with large language models in a clear chat workspace — model selection, creativity levels, and multi-turn conversations.
      link: /features#chat
    - icon: 🤝
      title: Assistants
      details: Reusable, workflow-specific chat configurations with their own instructions, tools, and sharing scope — created and shared across your organization.
      link: /features#create-assistants
    - icon: 📄
      title: Canvas
      details: Draft documents side by side with the agent — a rich-text canvas the agent writes and edits live, with versions and exports.
      link: /features#canvas
    - icon: 🔧
      title: Extensible tools
      details: Built-in and extendable tools, from summarization to MCP integrations with your internal services.
      link: /features#extensible-tools
    - icon: 🔐
      title: Privacy by design
      details: Confidentiality and personal-data levels make data handling visible and configurable across documents, chats, MCP sources, and assistants.
      link: /privacy-by-design
    - icon: 🛡️
      title: Governance
      details: Assistant prompts are screened against EU AI Act high-risk use cases before publication.
      link: /ai-governance
    - icon: 🚀
      title: Self-hostable
      details: Deploy on your own infrastructure with OpenAI-compatible models, SSO, LDAP, and MCP.
      link: /operations/docker-stack
---
