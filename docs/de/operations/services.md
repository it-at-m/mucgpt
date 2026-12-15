---
title: Dienste & Speicher
description: "PostgreSQL- und Redis/Valkey-Verbindungen, Sicherungen und Cache-Laufzeiten konfigurieren."
---

# Dienste & Speicher

MUCGPT speichert Daten in PostgreSQL und cacht in Redis/Valkey. Core- und Assistant-Service haben jeweils eigene Verbindungseinstellungen und können denselben PostgreSQL-Server nutzen, müssen aber getrennte Datenbanken verwenden.

Beide Schichten gehören zu jeder Bereitstellung — die Dienste verbinden sich beim Start damit.

## Datenbanken

**Core-Service** — Chats, Canvas-Dokumente, Dokumentenkatalog und die LangGraph-Checkpoints:

```yaml
db:
    host: "postgres"
    port: 5432
    name: "mucgpt" # beliebiger Datenbankname; der Compose-Stack nutzt "checkpoints"
    user: "mucgpt"
    # Das Passwort über MUCGPT_CORE_DB__PASSWORD bereitstellen, nicht hier speichern.
```

**Assistant-Service** — Assistenten, deren Versionen und Abonnements:

```yaml
db:
    host: "postgres"
    port: 5432
    name: "assistants"
    user: "mucgpt"
    # schema: "mucgpt" # optional: setzt search_path auf dieses PostgreSQL-Schema
    # Das Passwort über MUCGPT_ASSISTANT_DB__PASSWORD bereitstellen, nicht hier speichern.
```

Jedes Feld lässt sich über die Umgebungsvariablen `MUCGPT_CORE_DB__…` / `MUCGPT_ASSISTANT_DB__…` überschreiben (`HOST`, `PORT`, `NAME`, `USER`, `PASSWORD`, beim Assistant-Service zusätzlich `SCHEMA`). Eine vollständige Verbindungs-URL als einzelne Variable wird nicht unterstützt.

## Cache

Redis/Valkey enthält zeitlich begrenzte Caches, keine Quelldaten:

```yaml
redis:
    host: "valkey"
    port: 6379
    username: "default" # optional
    # Das Passwort über MUCGPT_CORE_REDIS__PASSWORD / MUCGPT_ASSISTANT_REDIS__PASSWORD bereitstellen.
```

| Zwischengespeicherte Daten                        | Dienst    | TTL-Einstellung                | Standard |
| ------------------------------------------------- | --------- | ------------------------------ | -------- |
| MCP-Werkzeug-Metadaten                            | core      | `mcp.cache_ttl`                | 12 h     |
| LDAP/Active-Directory-Abteilungsbaum              | assistant | `ldap.cache_ttl`               | 14 Tage  |
| Ergebnisse der Compliance-Prüfung von Assistenten | core      | `compliance_cache_ttl_seconds` | 30 min   |

Die meisten Cache-Einträge können bei Bedarf neu aufgebaut werden; ein vollständiges Leeren von Redis ist jedoch nicht immer folgenlos. Für die Compliance-Verifizierung schreibt der Core-Service Prüfergebnisse in Redis, und der Assistant-Service liest sie aus, bevor er ein verifiziertes Ergebnis akzeptiert. Beide Dienste müssen dieselbe Redis-/Valkey-Instanz und dieselbe logische Datenbank verwenden (die Clients nutzen Redis-Datenbank 0). Lassen Sie `compliance_cache_enabled` im Core-Service aktiviert, wenn `compliance_require_verification` im Assistant-Service aktiviert ist. Läuft ein Ergebnis ab, wird es verdrängt oder gelöscht, kann der Assistant-Service einen neuen oder geänderten Prompt beim Speichern ablehnen; führen Sie die Compliance-Prüfung vor dem Speichern erneut aus. Redis bleibt erforderlich — die Dienste initialisieren die Verbindung beim Start.

## Betriebshinweise

- **Sichern Sie die PostgreSQL-Datenbanken** (beide): Sie sind die Quelle der Wahrheit für Konversationen, Dokumente, Assistenten und Abonnements. Redis benötigt keine Sicherung.
- **Schemaänderungen erfolgen über die Migrations-Images**, niemals über manuelles DDL. Die erforderliche Reihenfolge steht unter [Bereitstellung](./docker-stack.md), das fence-aware Verfahren unter [Rollout der Konversationspersistenz](../development/conversation-persistence.md#schema-migration-and-rollout).
- **Beide Dienste stellen eine Health-Route für Probes bereit**, und der Core-Service kann Traces an Langfuse senden — siehe [Tracing & Observability](./observability.md).
- **Zugangsdaten gehören in Umgebungsvariablen**, nicht in `config.yaml` (siehe [Konfigurationsgrundlagen](./configuration.md#secrets)).
