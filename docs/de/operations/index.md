---
title: Betrieb
description: "Überblick über den Betrieb von MUCGPT: Bereitstellung, Konfiguration, Identität, Modelle, Konnektoren, Governance und Hilfsskripte."
---

# Betrieb

Alles, was Betreiber brauchen, um MUCGPT in Betrieb zu nehmen, an die eigene Infrastruktur anzubinden und zuverlässig zu betreiben. Die Seiten sind wie in der Seitenleiste gruppiert; eine einzige Tabelle mit allen Einstellungen finden Sie in der [Einstellungsübersicht](./feature-overview.md).

::: warning Nur für lokale Entwicklung und Demo
Das im Schnellstart beschriebene Docker-Compose-Setup ist ausschließlich für isolierte lokale Entwicklung und Demonstrationen gedacht. Verwenden Sie es nicht unverändert für Produktions- oder Testsysteme; diese erfordern ein separates, nicht öffentliches und angemessen abgesichertes Bereitstellungsverfahren.
:::

::: warning Reihenfolge der Datenbankmigrationen
Der Core-Service erstellt oder aktualisiert sein Datenbankschema nicht beim Start: Führen Sie den passenden `mucgpt-core-migrations`-Job vollständig aus, **bevor** Sie ein neues Core-Image ausrollen. Ein zuerst ausgerolltes Image oder ein veraltetes Migrationsimage verursacht Laufzeit-Datenbankfehler. Siehe [Reihenfolge der Datenbankmigrationen](./docker-stack.md#reihenfolge-der-datenbankmigrationen).
:::

## Erste Schritte

- [Sicher betreiben](./safe-operation.md) — Checkliste für den Produktivstart, Aktualisierungen, Kapazität und Störungsbehebung.
- [Schnellstart](./getting-started.md) — den vollständigen Stack auf einem Rechner starten.
- [Konfigurationsgrundlagen](./configuration.md) — wo Einstellungen liegen, wie Secrets bereitgestellt werden, welche Quelle Vorrang hat.
- [Dienste & Speicher](./services.md) — Verbindungen zu PostgreSQL und Redis/Valkey, Sicherungen, Cache-Laufzeiten.
- [Tracing & Observability](./observability.md) — optionales Langfuse-Tracing und die Health-Checks.
- [Bereitstellung](./docker-stack.md) — vorgebaute Images, Release-Tags, Reihenfolge der Datenbankmigrationen.
- [Fehlerbehebung](./troubleshooting.md) — Einstiegspunkte nach Symptom auf die zuständige Seite.
- [Hilfsskripte](./scripts/index.md) — operative Skripte, beginnend mit der Agent-Ops-Diagnose.

## Identität & Zugriff

- [SSO & Rollen](./sso.md) — den Identity Provider anbinden und festlegen, wer MUCGPT oder die Admin-API nutzen darf.
- [LDAP-Organisationsbaum](./ldap.md) — der Abteilungsbaum, der den Freigabeumfang von Assistenten eingrenzt.

## Modelle, Prompts & Konnektoren

- [Sprachmodelle](./models.md) — Provider, Modelleinträge und die Metadaten der Modellauswahl.
- [Prompts](./prompts.md) — System- und Generierungs-Prompts, mit eingecheckten Fallbacks je Bereitstellung.
- [MCP & Tool-Budgets](./mcp.md) — MCP-Server anbinden, Freigaben und Limits pro Nutzeranfrage.
- [Modelle im Browser](./transcription.md) — Sprache-zu-Text im Browser und die Modellauswahl.

## Funktionskonfiguration

- [Dokumente](./documents.md) — Upload und Parsing, die verpflichtende Prüfung durch die besitzende Person und die Dokumentenbibliothek.
- [Canvas](./canvas-whitelist.md) — rohe HTML-Tags und Inhaltsgrenzen der Canvas.
- [Links & Bilder](./link-domain-allowlist.md) — vertrauenswürdige Domains für gerenderte Links und Bilder.

## Governance

- [Guardrails](./guardrails.md) — zentral konfigurierte Prüfungen und ihre aktuelle Zuordnung zu Dokumenten.
- [KI-Governance & Compliance](./ai-governance.md) — EU-AI-Act-Prüfung von Assistenten-Prompts und der Ablauf der rechtlichen Freigabe.
- [Datenschutzstufen](./data-protection-policies.md) — Stufen für Vertraulichkeit und personenbezogene Daten.

## Alle Einstellungen

Die [Einstellungsübersicht](./feature-overview.md) listet jede Betreibereinstellung, ihren Standardwert und die zuständige Seite. Interne Feinabstimmung ohne sichtbare Auswirkung ist bei der jeweiligen Funktion dokumentiert.
