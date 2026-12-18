---
title: Code-Landkarte
description: Wo die wichtigsten Komponenten, Einstiegspunkte und technischen Details im MUCGPT-Repository liegen.
---

# Code-Landkarte

Diese Seite ist ein Einstiegsindex in das Repository. Die `AGENTS.md` im
Wurzelverzeichnis bleibt die verbindliche Übersicht für Coding-Agenten; diese
Landkarte zeigt, wo das in den Entwicklungsdokumenten beschriebene Verhalten
implementiert ist.

## Komponenten

| Komponente         | Ort                                                                       | Zuständigkeit                                                                                                               |
| ------------------ | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Core-Service       | `mucgpt-core-service/app/`                                                | FastAPI-App, LangGraph-/Deep-Agents-Laufzeit, Werkzeuge, Dokument-Parsing, Persistenz, Canvas-Werkzeuge, Compliance-Prüfung |
| Assistant-Dienst   | `mucgpt-assistant-service/app/`                                           | FastAPI-CRUD und Teilen von Assistenten, LDAP-Organisationsbaum, Compliance-Verifikation beim Speichern                     |
| Migrationen        | `mucgpt-core-service/migrations/`, `mucgpt-assistant-service/migrations/` | Alembic-Schemata für Core- und Assistant-Datenbank, ausgeführt von separaten Migrationsimages                               |
| Frontend           | `mucgpt-frontend/src/`                                                    | React-19-/TypeScript-/Fluent-UI-Anwendung, Canvas-Editor, Assistenten- und Dokumentseiten                                   |
| Stack              | `stack/`                                                                  | Lokale Docker-Compose-Topologie (Gateway, Keycloak, Postgres, Valkey, Parser, MCP)                                          |
| Dokumentation      | `docs/`                                                                   | Diese VitePress-Website                                                                                                     |
| Gemeinsame Skripte | `scripts/licenses/`                                                       | Lizenzrichtlinie, Abhängigkeitsinventar, Drittanbieterhinweise                                                              |

## Einstiegspunkte des Core-Service

- `app/app.py`, `app/backend.py` — Prozesseinstieg und Zusammenbau der
  FastAPI-App; bindet API-Router unter `/api/` ein und enthält die `/v1`-Routen.
- `app/init_app.py` — Lifespan-Warmup/Destroy; initialisiert die Agent-Teile,
  Persistenzhelfer, Dokument-Store und Katalogmanager sowie die Modellregistry.
- `app/api/routers/` — `chat`, `compliance`, `generation`, `parsing`, `system`,
  `tools`, `document`, `export`.
- `app/agent/agent_executor.py` — führt einen Agentenlauf aus und sendet
  AG-UI-Ereignisse mit Langfuse-Tracing.
- `app/agent/deep_agent.py` — `MUCGPTAgent` als Hülle um Deep Agents; Graph- und
  Harness-Profil-Auswahl pro Anfrage.
- `app/agent/middleware.py` — `ContextMiddleware`, `ToolStatusMiddleware`,
  `ToolErrorMiddleware`, `TokenUsageMiddleware`; anfragespezifischer
  System-Prompt und Werkzeugfilter.
- `app/agent/tools/` — Spezifikationen lokaler Werkzeuge (`spec.py`, `tools.py`,
  `README.md`), MCP-Loader, Canvas-Werkzeuge, Werkzeuglimits und -richtlinien.
- `app/config/settings.py` — pydantic-settings-Konfiguration, Validierung und
  YAML-/Umgebungsvariablen-Priorität.
- `app/config/model_provider.py`, `harness_profiles.py` — Provider-/Modellregistry
  und Deep-Agents-Harness-Profile je Modell.
- `app/core/` — Persistenzhelfer, Dokumentdienste und -Backends, Compliance,
  Prompt-Pool, Helfer für das virtuelle Dateisystem, Cache, Authentifizierung.
- `app/database/` — SQLAlchemy-Modelle/-Sessions, Dokumentenkatalog und -Sperren,
  Canvas- und Konversationsrepositories, fenced Checkpointer.
- `app/parsing/` — Parser-Factory; Xberg ist das unterstützte Backend.
- `app/guardrails/` — Guardrails und Scans für sensible Inhalte.
- `app/chat_migration/` — temporärer Import browsergespeicherter Chats auf den
  Server (nach dem Migrationsfenster entfernen; siehe
  [Browser-Chat-Migration](./chat-migration.md)).
- `app/scripts/` — Betreiber-/Entwicklerdiagnosen (`analyze_langfuse_trace.py`,
  `run_compliance_experiment.py`).

## Einstiegspunkte des Assistant-Dienstes

- `app/api/routers/` — `assistants`, `admin_assistants`, `users`, `department`,
  `system`.
- `app/database/assistant_repo.py`, `repo.py` — Assistentenpersistenz und
  Freigabeabfragen; unveränderliche Assistentenversionen liegen in der
  Datenbank.
- `app/core/organization/` — Loader für die LDAP-Organisation und
  Verzeichnis-Cache.
- `app/core/auth.py` — Rollenprüfungen einschließlich der Administratorenrolle.
- Das Schema liegt in der separaten Komponente
  `mucgpt-assistant-service/migrations/`.

## Einstiegspunkte des Frontends

- `src/index.tsx` — Hash-Router und Root-Indexroute; `/` rendert
  `StartPageRedirect` und leitet zu `/chat` weiter. Feature-Seiten liegen unter
  `src/pages/` (`chat`, `assistant`, `discovery`, `documents`, `admin`,
  `tutorials`, `version`).
- `src/api/` — `core-client`, `assistant-client`, `user-client`; der
  Chat-Stream wird in der AG-UI-Client-Schicht verarbeitet.
- `src/components/Canvas/` — Canvas-Editor, Diff-Prüfung, Versionsleiste,
  Grenzen, Link- und Bildrichtlinie.
- `src/components/AssistantDialogs/`, `AssistantDetailsSidebar/` — Oberflächen
  zum Erstellen und Anzeigen von Assistenten.
- `src/components/MarkdownRenderer/`, `Answer/` — gerenderte Antworten mit
  Mermaid, Tabellen, Code, Bildern.
- `src/components/Transcription/`, `MicrophoneButton/` — Sprache-zu-Text im
  Browser.
- `src/ui/theme/` — Fluent-Theme und App-Tokens. Für Produktdesignregeln gilt
  `DESIGN.md`; für Frontend-Konventionen `mucgpt-frontend/AGENTS.md`.
- `src/mocks/` — MSW-Handler für die gemockte Entwicklung (`npm run dev`).

## Technische Detailseiten

| Thema                                            | Seite                                                                                                         |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Agent-Konstruktion, Middleware, Ablauf           | [Deep-Agent-Laufzeit](../../development/deep-agent-runtime.md)                                                |
| Ereignisstrom zum Frontend                       | [AG-UI-Streaming](../../development/ag-ui-streaming.md)                                                       |
| Anfragevertrag und Forwarded Props               | [AG-UI-Chat-Vertrag](../../development/ag-ui-chat.md)                                                         |
| Werkzeugquellen, MCP, Auswahl, Freigabe          | [Werkzeuge & MCP](../../development/tools-mcp.md)                                                             |
| Chat-Persistenz und Löschung                     | [Konversationspersistenz](../../development/conversation-persistence.md)                                      |
| Dokumente und `/documents/`-Mount                | [Virtuelles Dateisystem](../../development/virtual-file-system.md), [Dokumentenprüfung](./document-review.md) |
| Canvas-Bearbeitung, Prüfung, Versionen           | [Canvas](./canvas.md)                                                                                         |
| Compliance-Ablauf und Verifikation               | [KI-Governance & Compliance](../operations/ai-governance.md)                                                  |
| Browser-Chat-Import                              | [Browser-Chat-Migration](./chat-migration.md)                                                                 |
| Werkzeuge, Provider, Einstellungen erweitern     | [MUCGPT erweitern](./extending.md)                                                                            |
| Maschinenlesbare Dokumentation und Agentenablauf | [Für KI-Agenten](./for-ai-agents.md)                                                                          |
