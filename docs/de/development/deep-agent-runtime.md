---
title: Deep-Agent-Laufzeit
description: Wie der Core-Service den Agenten pro Anfrage aufbaut und ausführt.
---

# Deep-Agent-Laufzeit

Wie `mucgpt-core-service/app/agent` den Agenten aufbaut und ausführt. Modellprofile werden einmal beim Start registriert; der Agent selbst wird pro Anfrage in `init_agent()` aufgebaut.

![Deep-Agent-Laufzeit](../../development/architecture/03-deep-agent-runtime.png)

## Start (`warmup_app()`)

- **ModelRegistry** — ein Chatmodell pro `models[]`-Eintrag (siehe [Sprachmodelle](../operations/models.md)).
- **Harness-Profil pro Modell** — aktivierte Deep-Agents-Built-ins, Zusammenfassung (80 %, 10 behalten) nur bei `enable_summarization`, TodoList (bei `write_todos`), Laufzeitlimits pro Werkzeug aus `builtin_tool_run_limits` (Standard: 20 Aufrufe für `read_file` und `grep`; pro Modell konfigurierbar, `null` deaktiviert ein Limit), Sub-Agent nur bei task + `enable_subagents`.
- **PromptPool** — Langfuse-Prompts mit lokalen `.md`-Fallbacks (siehe [Prompts](../operations/prompts.md)).
- **Postgres** — `FencedPostgresSaver` und `AsyncPostgresStore`.

## Pro Anfrage (`init_agent()`)

- `ToolCollection.get_tools(user)` — lokale + MCP-Werkzeuge (siehe [Werkzeuge & MCP](./tools-mcp.md)).
- `CompositeBackend` — Zustandsdateien plus der schreibgeschützte Mount `/documents/` (siehe [Virtuelles Dateisystem](./virtual-file-system.md)).
- Checkpointer nur bei `persist` (andernfalls werden Freigabewerkzeuge entfernt).
- `MUCGPTAgent` → `create_deep_agent(...)` mit der MUCGPT-Middleware-Kette: Context → ToolStatus → ToolError → TokenUsage, plus Deep-Agents-Standards und den Extras aus dem Harness-Profil. Zustand ist `DefaultAgentState`, Kontext ist `RequestContext`, und `interrupt_on` umfasst Werkzeuge, die eine Freigabe erfordern.

## Agent-Schleife (ein Lauf)

1. START: Nachrichten (+ `data_sources`).
2. Modellaufruf: `ContextMiddleware` injiziert aktivierte Werkzeuge, Datum, `data_sources` und den Prompt; `ToolStatusMiddleware` ergänzt das Argument `status_message`; `TokenUsageMiddleware` zeichnet die Nutzung auf.
3. Werkzeugausführung (lokal · MCP · Built-ins): `ToolStatusMiddleware` entfernt `status_message` wieder, `ToolErrorMiddleware` ordnet Ausnahmen Werkzeugmeldungen zu.
4. Zurück zum Modell, bis keine Werkzeugaufrufe mehr ausstehen → END mit der endgültigen Antwort.
5. Ein Werkzeugaufruf, der eine Freigabe benötigt, löst vor der Werkzeugausführung eine Freigabe-Unterbrechung aus: Der Lauf pausiert, die Nutzerin bzw. der Nutzer entscheidet, der Lauf wird fortgesetzt.
6. Bei `persist` wird nach jedem Schritt ein Checkpoint geschrieben (`thread_id` = Konversations-ID).
