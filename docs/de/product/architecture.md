---
title: Architektur
---

# Architektur

MUCGPT verwendet eine moderne Microservices-Architektur, die auf Skalierbarkeit und Wartbarkeit optimiert ist:

- **Frontend**: Benutzeroberflächenschicht, erstellt mit React (basierend auf einer Vorlage von [Microsoft Azure](https://github.com/Azure-Samples/azure-search-openai-demo)); empfängt Agent-Ausführungen als [AG-UI](https://docs.ag-ui.com/)-Ereignisstrom
- **API-Gateway**: Einstiegspunkt für alle Client-Anfragen, basierend auf dem Spring-basierten [RefArch-Gateway](https://refarch.oss.muenchen.de/gateway.html) mit OAuth2/OpenID Connect
- **Core-Dienst**: Orchestrierung des LLM-Agenten (LangGraph / Deep Agents), Integration von Werkzeugen, Dokumentparsen und serverseitige Konversationspersistenz
- **Assistenten-Dienst**: Konfigurationsverwaltung für Assistenten — Erstellung, Änderung und Freigabe
- **PostgreSQL**: Getrennte Core- und Assistenten-Datenbanken für persistente Daten
- **Identitätsanbieter**: Authentifizierung über OpenID Connect (Keycloak im lokalen Stack)

![MUCGPT-Architekturübersicht](../../architecture.png){.light-only}
![MUCGPT-Architekturübersicht (Dunkelmodus)](../../architecture-dark.png){.dark-only}

## Komponenten im Detail

Die Nutzer kommunizieren mit einem Java-**API-Gateway**, das die OpenID-Connect-Anmeldung und die Token-Validierung abwickelt (Single Sign-on via Keycloak). Dahinter teilen sich zwei Python-**FastAPI**-Dienste die Arbeit:

- **MUCGPT-Core** orchestriert den LLM-Agenten mit [LangGraph](https://www.langchain.com/langgraph) und Deep Agents, stellt lokale und MCP-Tools bereit, analysiert hochgeladene Dokumente (via Xberg) und persistiert Konversationen und Canvas-Dokumente in PostgreSQL.
- **MUCGPT-Assistants** verwaltet Assistentenkonfigurationen und deren Freigabeumfang und nutzt den LDAP-Abteilungsbaum für die organisatorische Eingrenzung.

Der Core-Dienst verbindet sich mit einem **OpenAI-kompatiblen oder Azure-LLM-Anbieter**, optionalen **MCP-Servern** für zusätzliche Werkzeuge, optionalem **Tracing und Prompts** via [Langfuse](https://langfuse.com/) (siehe [Tracing & Observability](../../operations/observability.md)) und einem optionalen **Dienst zum Parsen von Dokumenten** (Xberg). Beide Dienste nutzen Redis/Valkey für Caching und Koordination, einschließlich gemeinsam genutzter Compliance-Prüfergebnisse. Sie verwenden getrennte PostgreSQL-Datenbanken, die auf demselben Server liegen können. Der lokale Compose-Stack nutzt getrennte PostgreSQL-Instanzen und Keycloak; andere Deployments können einen anderen OIDC-Anbieter verwenden. Für jede Datenbank gibt es eine separate, einmalig ausgeführte Migrationskomponente.

## Vertiefung

Detaillierte Laufzeitdiagramme finden Sie im Abschnitt Entwicklung: [AG-UI-Streaming](../../development/ag-ui-streaming.md), die [Deep-Agent-Laufzeitumgebung](../../development/deep-agent-runtime.md) und [Tools & MCP](../../development/tools-mcp.md).
