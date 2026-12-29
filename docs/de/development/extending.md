---
title: MUCGPT erweitern
description: Wie Sie ein lokales Werkzeug, einen MCP-Server, einen Modell-Provider oder eine Konfigurationseinstellung hinzufügen.
---

# MUCGPT erweitern

Diese Seite beschreibt die üblichen Erweiterungswege. Für die Interna der
Werkzeuge ist `mucgpt-core-service/app/agent/tools/README.md` maßgeblich; diese
Seite fasst sie zusammen und verlinkt auf die Betreiberdokumentation für die
Konfiguration.

## Ein lokales Werkzeug hinzufügen

Lokale Werkzeuge sind Code-Änderungen, die durch eine `LocalTool`-Spezifikation
in `app/agent/tools/` beschrieben werden:

1. Legen Sie ein Modul an, das `TOOL = LocalTool(...)` exportiert, mit einer
   `id` gleich dem tatsächlichen Werkzeugnamen, einer `factory`, die das
   `BaseTool` baut, mehrsprachigen `metadata`, `needs_model`, `is_configured`
   sowie optionalen Gruppen-/Limitfeldern.
2. Registrieren Sie die Spezifikation in `LOCAL_TOOLS` in
   `app/agent/tools/tools.py`.
3. Ergänzen Sie Tests für das Werkzeug und seine Metadaten; `GET /v1/tools` und
   `ToolCollection.get_tools()` finden das Werkzeug automatisch.

`LocalTool.build()` ruft bei `needs_model=True` `factory(model, logger)` auf und
bei `needs_model=False` `factory(logger)`. Modellabhängige Factories erhalten
das ungebundene Modell; verwenden Sie das Muster aus
`simplify.py`, um das Modell der aktuellen Anfrage über `ToolRuntime.context`
aufzulösen. Beachten Sie `LocalTool.run_limit`. `ToolStatusMiddleware` in
`mucgpt-core-service/app/agent/middleware.py` ergänzt das für das Modell sichtbare
Werkzeugschema um das erforderliche Argument `status_message` und entfernt es
normalerweise vor der Werkzeugausführung. Ein neuer bereitstellungsspezifischer
Schalter gehört über Einstellungen und `is_configured()` gelöst, nicht über fest
codierte Umgebungsprüfungen.

Betreibersicht: [Werkzeuge & MCP](../operations/mcp.md).

## Einen Skill hinzufügen

Skills sind Picker-Einträge, die einen Prompt einschleusen, statt ein
aufrufbares Werkzeug bereitzustellen. Sie werden durch eine `SkillTool`-
Spezifikation in `app/agent/tools/skills.py` beschrieben:

1. Ergänzen Sie eine `SkillTool(...)`-Instanz mit einer `id` gleich dem
   Picker-Eintrag, mehrsprachigen `metadata` und einem `prompt_name`
   (Ordner standardmäßig `skills`).
2. Hinterlegen Sie den Prompttext als
   `app/agent/prompt_pool/skills/<prompt_name>.md`. Eine Langfuse-Zuordnung
   unter dem `skills`-Ordner überschreibt ihn (siehe `config.yaml.example`).
3. Registrieren Sie die Spezifikation in `SKILL_TOOLS` in `skills.py` und
   ergänzen Sie Tests für die Metadaten-Auflistung und die Prompt-Injection.

`ContextMiddleware` fügt den aufgelösten Prompt bei jedem Modellaufruf nach
dem System-Prompt ein, wenn die Anfrage den Skill aktiviert. Skills werden
dem Modell nie als aufrufbare Werkzeuge übergeben.

## Einen MCP-Server hinzufügen

MCP-Server sind eine Konfigurationsänderung, keine Code-Änderung. Fügen Sie den
Server unter `mcp.sources` (oder über `MUCGPT_CORE_MCP__...`-Umgebungsvariablen)
mit URL, Transport, optionaler Authentifizierung/Token-Weitergabe, `group`,
`run_limit`, `require_approval` und werkzeugspezifischen `overrides` hinzu.

Umgehen Sie `McpLoader` in `app/agent/tools/mcp.py` nicht: Pro-Nutzer-Laden,
Redis-Caching mit verteilten Sperren, Werkzeugmetadaten, Freigaben,
Datenklassifikation und Limits hängen alle davon ab. Behalten Sie das
Cache-Verhalten bei — es ist bewusst tragend. Den Laufzeitablauf beschreibt
[Werkzeuge & MCP](../../development/tools-mcp.md).

Betreibersicht: [MCP & Tool-Budgets](../operations/mcp.md).

## Einen Modell-Provider hinzufügen

Provider werden im Abschnitt `providers` der Core-Service-Konfiguration
deklariert, und Modelleinträge verweisen über `provider` per Schlüssel darauf.
Provider-Schlüssel müssen kleingeschrieben sein und dürfen kein `__` enthalten,
damit Umgebungsüberschreibungen wie
`MUCGPT_CORE_PROVIDERS__MY_GATEWAY__API_KEY` korrekt aufgelöst werden. Inline-
Verbindungsfelder an Modelleinträgen werden beim Start abgelehnt.

Die Provider-/Modellregistry liegt in `app/config/model_provider.py`;
Provider-Typen und Modellmetadaten werden in `app/config/settings.py` validiert.
Deep-Agents-Built-ins und Harness-Verhalten je Modell gehören in
`app/config/harness_profiles.py`, nicht in die MCP-Richtlinie. Ergänzen Sie
Tests für die Konfigurationsvalidierung und das Auflösen des Modells zur
Laufzeit. Die Betreiberkonfiguration steht unter
[Sprachmodelle](../operations/models.md).

## Eine Konfigurationseinstellung hinzufügen

Einstellungen sind pydantic-settings-Klassen in `app/config/settings.py` mit
kleingeschriebenen YAML-Schlüsseln, Verschachtelung über `__` und einem
Service-Präfix (`MUCGPT_CORE_` oder `MUCGPT_ASSISTANT_`). Fügen Sie das Feld mit
Standardwert und Validierung hinzu, verdrahten Sie es an der Verbrauchsstelle
und ergänzen Sie Tests. Tests nutzen `pytest-env` für gefälschte
Konfiguration; eine neue Pflichteinstellung braucht daher einen Testwert.

Dokumentieren Sie eine für Betreibende sichtbare Einstellung in der
[Einstellungsübersicht](../operations/feature-overview.md) und auf der
Funktionsseite, der ihr Verhalten gehört; interne Feinabstimmung bleibt bei der
Funktion. Aktualisieren Sie die englische Seite und ihr deutsches Gegenstück
gemeinsam, damit die Locale-Parität erhalten bleibt.

## Dokumentation ergänzen

Neue Seiten brauchen ein deutsches Gegenstück mit derselben
Überschriftenstruktur. Führen Sie vor dem Commit `npm run check:docs` in `docs/`
aus; es baut die Website und prüft interne Links, Anker und Locale-Parität.
Seiten sollten Frontmatter mit `title` und `description` tragen, und technische
Detailseiten sollten Quellpfade nennen, damit Lesende und KI-Agenten von der
Dokumentation in den Code weitergehen können.
