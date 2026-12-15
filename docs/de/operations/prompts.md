---
title: Prompts
description: "System- und Generierungs-Prompts mit Fallbacks je Bereitstellung konfigurieren."
---

# Prompts

Der Core-Dienst löst seine Prompts über einen Prompt-Pool auf: Unter `prompts:` in `config.yaml` konfigurierte Prompts werden aus Langfuse geladen, mit eingecheckten lokalen Markdown-Dateien als Fallback.

Siehe den [Leitfaden zu KI-Governance und Compliance-Prüfungen](./ai-governance.md) für den End-to-End-Prüfablauf, den Versionslebenszyklus, die Prüfwarteschlange und die betrieblichen Zuständigkeiten.

::: info Prompt-Verwaltung ist unabhängig vom Tracing
Prompts aus Langfuse zu laden und Ausführungs-Traces an Langfuse zu senden sind zwei getrennte, optionale Funktionen, die sich nur die Zugangsdaten teilen. Eine Bereitstellung kann eines von beidem, beides oder keines nutzen. Das Tracing ist unter [Tracing & Observability](./observability.md) dokumentiert.
:::

## Prompt-Konfiguration

Der optionale Abschnitt `prompts` ordnet die vom Core-Dienst verwendeten Prompt-Namen den in [Langfuse](https://langfuse.com/docs/prompt-management/overview) gespeicherten Prompts zu. Jeder Prompt wird unter seinem Langfuse-Ordner (`prompts.folders`) mit dem zu verwendenden Label konfiguriert; Ordner- und Prompt-Namen müssen exakt mit Langfuse übereinstimmen. Die vollständige YAML-Struktur finden Sie in `mucgpt-core-service/config.yaml.example`.

- `defaults/default_instructions`: allgemeine Systemanweisungen für den regulären Chat.
- `defaults/document_instructions`: weist den Agenten an, wie er mit angehängten Dokumenten auf dem schreibgeschützten Mount `/documents/` arbeitet.
- `generation_prompts/chat_title`: erzeugt prägnante Chat-Titel.
- `generation_prompts/assistant_name`: erzeugt Assistenten-Namen aus Prompt-Seeds.
- `generation_prompts/assistant_description`: erzeugt Assistenten-Beschreibungen aus Prompt-Seeds.
- `generation_prompts/assistant_systemprompt`: erzeugt Systemprompts für Assistenten aus Prompt-Seeds.
- `compliance_prompts/*`: prüft Assistenten-Prompts auf Hochrisiko-Anwendungsfälle (eu-ai-act) in den Bereichen Migration/Asyl/Grenzkontrolle, öffentliche Dienste, Beschäftigung und Bildung.

### Lokale Fallback-Prompts

Jeder der obigen Prompts liegt zusätzlich als eingecheckter Markdown-Fallback in `mucgpt-core-service/app/agent/prompt_pool/` (mit den Unterordnern `defaults/`, `generation_prompts/` und `compliance_prompts/`). Alle Fallbacks sind auf Englisch verfasst. Ohne Langfuse-Konfiguration sind diese Dateien maßgeblich. Mit konfiguriertem Langfuse wird der lokale Inhalt als Fallback an Langfuse übergeben: Langfuse-Prompts gewinnen, solange sie verfügbar sind, und die eingecheckten Dateien halten den Dienst lauffähig, wenn sie es nicht sind. Bereitstellungen können jeden Prompt über die obige `prompts`-Zuordnung überschreiben; die eingecheckten Dateien dienen dann als Ausgangsbasis.

Siehe auch: Die [Einstellungsübersicht](./feature-overview.md) listet alle Betriebseinstellungen und die zuständige Dokumentationsseite auf.
