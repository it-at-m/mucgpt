---
title: Entwicklung
description: Architektur, Verträge und Leitfäden für Mitwirkende an MUCGPT.
---

# Entwicklungsdokumentation

Dieser Abschnitt richtet sich an Mitwirkende, Maintainer und KI-Coding-Agenten. Er dokumentiert, wie MUCGPT intern funktioniert, wo der Code liegt und wie Sie MUCGPT sicher erweitern. Für produktbezogene Inhalte siehe [MUCGPT kennenlernen](../product/index.md); für den Betrieb einer Bereitstellung siehe [Betrieb](../operations/index.md).

## Einstieg hier

| Seite                                  | Inhalt                                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------- |
| [Entwicklungsleitfaden](./workflow.md) | uv-Workflow, Tests, Linting, Typprüfung, Releases, Lizenzwerkzeuge                          |
| [E2E-Tests](./e2e-testing.md)          | Playwright-Suite gegen den lokalen Compose-Stack, Browser-Anmeldestatus                     |
| [Code-Landkarte](./code-map.md)        | Wo Komponenten, Einstiegspunkte und Subsystem-Dokumentation liegen                          |
| [Für KI-Agenten](./for-ai-agents.md)   | Maßgebliche Quellen, Dokumentationsübersicht, maschinenlesbare Ausgabe und Arbeitsprüfungen |

## Architektur und Verträge

| Seite                                                    | Inhalt                                                                                           |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| [AG-UI-Streaming](./ag-ui-streaming.md)                  | Wie ein Chat-Lauf AG-UI-Ereignisse vom Core-Service an das Frontend streamt                      |
| [Deep-Agent-Laufzeit](./deep-agent-runtime.md)           | Agent-Aufbau pro Anfrage, Middleware und die Agent-Schleife                                      |
| [Werkzeuge & MCP](./tools-mcp.md)                        | Werkzeugquellen, Laden pro Person, Auswahl und Freigabe                                          |
| [AG-UI-Chat-Vertrag](./ag-ui-chat.md)                    | Anfrageformen, Versionsaushandlung, der Namespace `forwardedProps.mucgpt`                        |
| [Konversationspersistenz](./conversation-persistence.md) | Serverseitige Chat-Persistenz, Löschung und Rollout-Verfahren                                    |
| [Browser-Chat-Migration](./chat-migration.md)            | Temporärer Import browserlokaler Chats (IndexedDB) auf den Server                                |
| [Virtuelles Dateisystem](./virtual-file-system.md)       | Der schreibgeschützte Mount `/documents/` und die Dokumentenbibliothek                           |
| [Dokumentenprüfungs-Ablauf](./document-review.md)        | Parsing, Prüfung durch die besitzende Person, Guardrails, Veröffentlichung und Wiederherstellung |
| [Canvas](./canvas.md)                                    | Canvas-Werkzeuge, Persistenz, Prüfung, Versionen und Grenzen                                     |

Die Compliance-Prüfung, Verifikation und der Versionslebenszyklus sind auf der Betreiberseite [KI-Governance & Compliance](../operations/ai-governance.md) im Detail beschrieben; sie ist die maßgebliche technische Beschreibung dieses Ablaufs.

## Erweitern und Pflegen

| Seite                              | Inhalt                                                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| [MUCGPT erweitern](./extending.md) | Ein lokales Werkzeug, einen MCP-Server, einen Modell-Provider oder eine Konfigurationseinstellung hinzufügen |

Die Architekturdiagramme unter `architecture/` sind bearbeitbare Excalidraw-Quellen neben ihren gerenderten PNGs — siehe [Architektur auf GitHub](https://github.com/it-at-m/mucgpt/tree/main/docs/development/architecture).
