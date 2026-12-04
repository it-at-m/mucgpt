---
title: Tracing & Observability
---

# Tracing & Observability

MUCGPT kann Ausführungs-Traces des Core-Service an [Langfuse](https://langfuse.com/) senden, und beide Dienste stellen Health-Endpunkte bereit, über die Deployment-Werkzeuge prüfen können, ob sie laufen. Das Tracing ist optional und standardmäßig deaktiviert.

::: info Langfuse-Prompts sind eine eigene Funktion
MUCGPT nutzt Langfuse für zwei voneinander unabhängige Dinge. Diese Seite beschreibt das **Tracing**: die Beobachtung, was eine Anfrage getan hat. [Prompts](./prompts.md) beschreibt die **Prompt-Verwaltung**: das Laden von System- und Generierungs-Prompts aus einem Langfuse-Ordner. Beides wird über dieselben Zugangsdaten konfiguriert, setzt das jeweils andere aber nicht voraus — eine Bereitstellung kann eines von beidem, beides oder keines nutzen.
:::

## Was das Tracing aufzeichnet

Das Tracing ist im **Core-Service** implementiert; der Assistant-Dienst sendet keine Traces.

| Trace                        | Erzeugt für                                | Aufgezeichneter Input                                   | Tags                                   |
| ---------------------------- | ------------------------------------------ | ------------------------------------------------------- | -------------------------------------- |
| `Agent`                      | jeden Chat-Lauf                            | die letzte Nutzernachricht                              | `assistant-<id>` / `default-assistant` |
| `assistant-compliance-check` | EU-AI-Act-Prüfung eines Prompts            | den System-Prompt des Assistenten                       | `assistant-compliance`                 |
| `assistant-draft-generation` | Assistenten-Entwurf aus einem Prompt-Samen | den Prompt-Samen                                        | `assistant-draft`                      |
| `chat-title-generation`      | generierte Chat-Titel                      | den letzten Frage-/Antwort-Turn und den aktuellen Titel | `chat-title`                           |

Ein Trace enthält die Modellgenerierungen, Werkzeugaufrufe, Wiederholungen und Fehler dieser Anfrage als Observations. Zusammengehörige Läufe teilen sich Metadaten:

- Die Läufe eines Chats werden zu einer Langfuse-**Session** zusammengefasst: `session_id` ist die Konversations-ID.
- Der Nutzer wird als **SHA-256-Hash** der Nutzer-ID des Identity Providers angehängt. Die unverschlüsselte Nutzer-ID wird nie gesendet.
- `LANGFUSE_RELEASE` wird aus der Dienstversion gefüllt, sodass Traces nach Bereitstellung gefiltert werden können.

## Tracing aktivieren

Setzen Sie die drei Standardvariablen des Langfuse-SDK in der Umgebung des Core-Service:

```bash
LANGFUSE_PUBLIC_KEY=pk-lf-...
LANGFUSE_SECRET_KEY=sk-lf-...
LANGFUSE_HOST=https://your-langfuse-host.example.com
```

- Alle drei werden vom Langfuse-SDK selbst gelesen; eine Einstellung mit MUCGPT-Präfix gibt es dafür nicht.
- **Setzen Sie `LANGFUSE_HOST` für ein selbst betriebenes Langfuse immer.** Ohne die Variable sendet das SDK Traces an Langfuse Cloud.
- Ohne Public- und Secret-Key bleibt das Tracing deaktiviert; der Core-Service protokolliert das einmalig beim Start.
- Das Tracing blockiert keine Anfrage: Schlägt die Initialisierung oder die Zugangsdatenprüfung fehl, wird der Fehler protokolliert und der Dienst läuft mit deaktiviertem Tracing.

> **Warnung:** Die Umgebungsvariablen `MUCGPT_CORE_LANGFUSE__*` werden **nicht mehr gelesen** (still ignoriert) — ein häufiger Migrationsfehler. Verwenden Sie die Standardvariablen oben.

MUCGPT führt kein Sampling durch. Solange das Tracing aktiv ist, wird jede getracte Anfrage exportiert; steuern Sie Menge und Aufbewahrung in Langfuse (Sampling, Aufbewahrungseinstellungen oder ein eigenes Langfuse-Projekt je Umgebung).

## Datenschutz

Das Aktivieren des Tracings sendet **echte Anfrageinhalte** an die Langfuse-Instanz — Nutzernachrichten, System-Prompts von Assistenten, Prompt-Samen, Chat-Titel und die daraus erzeugten Modellantworten. Der Trace verknüpft diese Läufe zusätzlich mit einer Session-ID und einer gehashten Nutzer-ID.

Behandeln Sie das Aktivieren des Tracings als Datenschutz-Entscheidung für die Bereitstellung:

- Richten Sie `LANGFUSE_HOST` nur auf einen Host, der für die verwendeten Schutzstufen freigegeben ist (siehe [Datenschutzstufen](./data-protection-policies.md)).
- Legen Sie die Aufbewahrung in Langfuse fest, bevor Sie das Tracing in einer produktiven Umgebung aktivieren; MUCGPT löscht keine Traces.
- Das Tracing ersetzt nicht die Guardrails für sensible Inhalte: Die Guardrails prüfen Inhalte, bevor sie weitergegeben werden, während das Tracing aufzeichnet, was bereits ausgetauscht wurde.
- Der [KI-Governance-Leitfaden](../ai-governance.md) führt es als Betreiberpflicht, die Observability-Konfiguration verfügbar und überwacht zu halten.

## Einen einzelnen Lauf analysieren

Der Core-Service enthält ein Diagnoseskript, das die zeitliche Abfolge eines Traces ausgibt:

```bash
uv run python app/scripts/analyze_langfuse_trace.py <trace-id>
```

Es zeigt Modell, Finish-Grund und Werkzeugaufrufe jeder Observation und markiert Abbrüche durch den Provider (`content_filter`, `content_policy_violation`) als `CONTENT_FILTERED`. Das ist meist der schnellste Weg, eine mitten im Stream abgebrochene Antwort zu erklären (siehe [Fehlerbehebung](./troubleshooting.md#chat-und-modellantworten)).

Verwenden Sie `--api-version v4` für eine Langfuse-v4-Instanz (Standard ist die alte v3-Trace-API), `--from-start-time` / `--to-start-time`, wenn der Trace außerhalb des standardmäßigen Sieben-Tage-Fensters liegt, und `--env-file <path>`, um die Zugangsdaten aus einer anderen dotenv-Datei zu lesen. Der Bericht lässt Inhalte von Observations standardmäßig aus; `--show-content` nimmt sie auf und sollte nur in einer freigegebenen Umgebung verwendet werden.

Das Skript ist ein Entwicklerwerkzeug; die vollständige Referenz steht im [Entwicklungsleitfaden](../../development/workflow.md#analyze-a-langfuse-trace).

## Health-Checks

Beide Dienste stellen eine Health-Route bereit, die `OK` mit Status `200` zurückgibt. Sie ist für Readiness- und Liveness-Probes gedacht; Metrik-Endpunkte gibt es nicht.

| Dienst           | Direkt am Dienst  | Über das Gateway          |
| ---------------- | ----------------- | ------------------------- |
| Core-Service     | `GET /api/health` | `GET /api/backend/health` |
| Assistant-Dienst | `GET /api/health` | nicht geroutet            |

Das Gateway schreibt `/api/backend/**` auf die `/api/...`-Pfade des Core-Service um, dessen Health-Route ist darüber also erreichbar. `/api/assistant/**` wird unverändert weitergeleitet, und der Assistant-Dienst stellt seine Health-Prüfung nur unter `/api/health` bereit — prüfen Sie diese direkt am Dienst (der Compose-Healthcheck macht dasselbe).

Keine der beiden Routen prüft nachgelagerte Abhängigkeiten (Datenbank, Cache, Modell-Provider); sie bestätigt nur, dass der Prozess läuft und Anfragen beantwortet.

## Siehe auch

- [Prompts](./prompts.md) — die separate, optionale Prompt-Verwaltung über Langfuse.
- [Einstellungsübersicht](./feature-overview.md) — jede Betreibereinstellung und die zuständige Seite.
- [Fehlerbehebung](./troubleshooting.md) — Einstiegspunkte nach Symptom.
