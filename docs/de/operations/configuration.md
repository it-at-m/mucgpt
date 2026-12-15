---
title: Konfiguration
description: "Wo MUCGPT-Einstellungen liegen, wie Secrets bereitgestellt werden und welche Konfigurationsquelle Vorrang hat."
---

# Konfiguration

Grundlagen der Konfiguration: wo Einstellungen abgelegt werden, wie Secrets bereitgestellt werden, welche Quelle Vorrang hat und wo MUCGPT Daten speichert.

## Secrets

**Speichern Sie niemals echte Secrets (Passwörter, API-Keys, Tokens) in `config.yaml`.** Konfigurationsdateien werden typischerweise als ConfigMaps gemountet (die Werte gelangen so in etcd) oder laufen Gefahr, in Git eingecheckt zu werden. Stellen Sie Secrets stattdessen über **Umgebungsvariablen** bereit — sie überschreiben immer YAML-Werte (siehe [Konfigurationspriorität](#konfigurationsprioritat)).

```bash
# Core service
MUCGPT_CORE_REDIS__PASSWORD=secret
MUCGPT_CORE_PROVIDERS__MY_GATEWAY__API_KEY=sk-...

# Assistant service and migrations
MUCGPT_ASSISTANT_DB__PASSWORD=secret
MUCGPT_ASSISTANT_LDAP__BIND_PASSWORD=secret

# Langfuse-Tracing (Standard-SDK-Variablen, kein MUCGPT_CORE_-Präfix)
LANGFUSE_PUBLIC_KEY=pk-lf-...
LANGFUSE_SECRET_KEY=sk-lf-...
LANGFUSE_HOST=https://your-langfuse-host.example.com
```

Injizieren Sie sie über Kubernetes Secrets, `environment:`-Einträge in docker-compose oder einen Secret Manager — nicht über die gemountete YAML-Datei.

API-Keys für Modelle werden **pro Provider** im Abschnitt `providers` konfiguriert (siehe [Modellkonfiguration über YAML](./models.md#modellkonfiguration-uber-yaml)) und können pro Provider über Umgebungsvariablen überschrieben werden: `MUCGPT_CORE_PROVIDERS__<PROVIDER>__API_KEY`. Das mittlere Segment muss den Provider-Key widerspiegeln (Groß-/Kleinschreibung wird nicht unterschieden): Provider `my_gateway` ergibt `MUCGPT_CORE_PROVIDERS__MY_GATEWAY__API_KEY`. Bevorzugen Sie Provider-Keys ohne Bindestrich, damit der Variablenname ein gültiger Shell-Bezeichner ist. Ganze Abschnitte können auch ersetzt werden: `MUCGPT_CORE_PROVIDERS` (JSON-Objekt) und `MUCGPT_CORE_MODELS` (JSON-Array, siehe [unten](./models.md#modellkonfiguration-uber-umgebungsvariablen)) — diese lassen sich ihrerseits als Secrets injizieren.

> **Warnung:** Die Umgebungsvariablen `MUCGPT_CORE_LANGFUSE__*` werden **nicht mehr gelesen** (still ignoriert) — ein häufiger Migrationsfehler. Verwenden Sie stattdessen die Standardvariablen `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY` und `LANGFUSE_HOST`; siehe [Tracing & Observability](./observability.md#tracing-aktivieren).

## Konfigurationspriorität

Einstellungen werden in dieser Reihenfolge geladen (die höchste Priorität gewinnt):

1. **Init-Werte** – Konstruktor-Kwargs / `init_settings`
2. **Umgebungsvariablen** – `MUCGPT_CORE_*` / `MUCGPT_ASSISTANT_*`, mit `__` für verschachtelte Abschnitte
3. **YAML-Konfigurationsdatei** – `config.yaml`, in jeden Container gemountet
4. **`.env`-Datei** – niedrigste Priorität; Werte hier überschreiben **nichts**, was in `config.yaml` oder in Umgebungsvariablen gesetzt wurde

Umgebungsvariablen überschreiben damit immer YAML-Werte. Dies ist der empfohlene Weg, **Secrets** bereitzustellen (siehe [Secrets](#secrets)), und praktisch, um sie in CI/CD zu injizieren, ohne sie in Konfigurationsdateien abzulegen.

## Datenablage im Überblick

MUCGPT speichert Daten in zwei Schichten:

- PostgreSQL (persistent):
    - Assistenten und ihre Versionen
    - Assistenten-Abonnements
    - Unterhaltungen (Core-Dienst): Eigentumsdaten und Metadaten in `chats`, Verläufe als LangGraph-Checkpoints, Canvas-Dokumente und der Dokumentkatalog
- Redis/Valkey (temporärer Cache):
    - Cache für MCP-Werkzeug-Metadaten (Core-Dienst, Key-Präfix: `mcp_tools_raw_v3:`)
    - Daten-Cache für LDAP/Active Directory (Assistant-Dienst, Key: `mucgpt:directory-tree:v1`)
    - Cache für die Compliance-Prüfung von Assistenten (Key-Präfix: `mucgpt:assistant-compliance:v1:`)

Hinweise:

- PostgreSQL ist die maßgebliche Datenquelle für Assistenten- und Abonnement-Daten.
- Redis/Valkey-Einträge basieren auf TTL und können ablaufen:
    - MCP-Werkzeuge: konfiguriert über `mcp.cache_ttl` (Standard: 12h)
    - LDAP-Verzeichnis-Cache: konfiguriert über `ldap.cache_ttl` (Standard: 14d)
    - Cache für Compliance-Prüfungen: konfiguriert über `compliance_cache_ttl_seconds` (Standard: 30m)

Verbindungseinstellungen für beide Datenbanken und den Cache: [Dienste & Speicher](./services.md).

## Browser-Speicher im Frontend

Zusätzlich zum Backend-Speicher nutzt das Frontend Browser-Speicher für UX-Zustände und lokalen Verlauf:

- IndexedDB:
    - `MUCGPT-ASSISTANTS` (Assistenten-Daten)
    - `MUCGPT-CHAT` (Chat-Cache, außerdem Favoriten und nur im Browser vorhandene Chats, bis sie migriert sind)
    - `MUCGPT-COMMUNITY-ASSISTANTS` (Daten von Community-Assistenten)
- localStorage:
    - UI-/Nutzereinstellungen (zum Beispiel Sprache, Theme, ausgewählte Werkzeuge, ausgewähltes Modell)
    - Canvas-Inhalt vor dem Chat, bis er mit einer Unterhaltung gespeichert wird (`canvas-draft`)
    - Verlaufs- und Inhalts-Cache geparster Dokumente (`MUCGPT_PARSED_DOCUMENTS_V1`)
- Cache API (Browser):
    - NeMo-Transkriptionsmodelldateien (Canary/Parakeet-Encoder/Decoder/Vokabular, Cache-Name `mucgpt-nemo-models-v1`)
    - Whisper-Transkriptionsmodelldateien (gecacht von transformers.js)
    - Verifikationsmarker für Transkriptionsmodelle (Cache-Name `mucgpt-transcription-meta-v1`)
- sessionStorage:
    - Routenlokaler Entwurfstext im Eingabefeld der Frage
- Cookies:
    - `XSRF-TOKEN` wird vom Frontend gelesen und als Request-Header `X-XSRF-TOKEN` gesendet

Hinweis: Browser-Speicher liegt lokal beim Client und kann vom Nutzer oder Browser gelöscht werden.

## Beispiele für Umgebungsvariablen-Overrides

Jede YAML-Einstellung kann überschrieben werden. Verschachtelte Abschnitte verwenden `__` (Doppelt-Unterstrich). Namen von Umgebungsvariablen bleiben GROSSGESCHRIEBEN und werden ohne Berücksichtigung der Groß-/Kleinschreibung gegen die kleingeschriebenen YAML-Keys gematcht:

```bash
# Top-level field
MUCGPT_CORE_VERSION=1.0.0              # → version: "1.0.0"
MUCGPT_CORE_AI_ACT_COMPLIANCE_CHECK_ENABLED=false  # → ai_act_compliance_check_enabled: false

# Nested field (DB section in assistant service)
MUCGPT_ASSISTANT_DB__HOST=postgres      # → db: { host: "postgres" }
MUCGPT_ASSISTANT_DB__PASSWORD=secret    # → db: { password: "secret" }

# Nested field (Redis section in core service)
MUCGPT_CORE_REDIS__HOST=valkey          # → redis: { host: "valkey" }

# Provider api_key (keyed by provider name; segment mirrors the provider key)
MUCGPT_CORE_PROVIDERS__MY_GATEWAY__API_KEY=sk-...  # → providers.my_gateway.api_key
```

> **Warnung:** Die Umgebungsvariablen `MUCGPT_CORE_LANGFUSE__*` werden nicht mehr gelesen (still ignoriert). Verwenden Sie stattdessen die Standard-Variablen `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` / `LANGFUSE_HOST` — siehe [Tracing & Observability](./observability.md#tracing-aktivieren).

## Aktualisierung von älteren Versionen

Das Konfigurationsformat hat sich im Laufe der Zeit geändert. Diese Schritte gelten beim Aktualisieren einer bestehenden Installation:

- **Stellen Sie Ihre `config.yaml`-Schlüssel auf Kleinschreibung um** (z. B. `models:`, `redis:`, `host:`, `password:`). Die meisten älteren YAML-Schlüssel in GROSSSCHREIBUNG werden ignoriert — ein `SSO:`-Abschnitt auf oberster Ebene sowie `ROLE`/`ADMIN_ROLE` unter `sso` **scheitern jedoch an der Startvalidierung** mit einer aussagekräftigen Fehlermeldung, weil stilles Ignorieren die SSO-Rollenprüfung deaktivieren würde. Andere Fehler führen ebenfalls zu einem lauten Startfehler (fehlende erforderliche Datenbankfelder, leere Modellliste).
- **Verschieben Sie die Modell-Verbindungseinstellungen in einen `providers`-Abschnitt** und referenzieren Sie ihn von jedem Modell über `provider: <key>` (siehe [Modellkonfiguration](./models.md#modellkonfiguration-uber-yaml)). Inline `type`/`endpoint`/`api_key`/`api_version` an `models[]`-Einträgen werden beim Start mit einem Verweis auf das neue Schema abgelehnt.
- **Ersetzen Sie die Umgebungsvariablen `MUCGPT_CORE_LANGFUSE__*` durch die Standardvariablen `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` / `LANGFUSE_HOST`** — die alten Variablen mit Präfix werden stillschweigend ignoriert (siehe [Tracing & Observability](./observability.md#tracing-aktivieren)).
- **Ersetzen Sie `MUCGPT_ASSISTANT_DATABASE_URL` durch verschachtelte DB-Einstellungen** wie `MUCGPT_ASSISTANT_DB__HOST`, `__NAME`, `__USER` und `__PASSWORD`. Der Override über die vollständige URL wird nicht mehr unterstützt; fehlende verschachtelte Einstellungen scheitern beim Migrationsstart mit einer aussagekräftigen Fehlermeldung.
- **Entfernen Sie `MIGRATION_SHOW_SQL` aus den Assistant-Migrations-Jobs.** Er wird nicht mehr unterstützt und ignoriert.

Betreiber, die eine bestimmte Einstellung suchen: Die [Einstellungsübersicht](./feature-overview.md) listet alle Funktionsschalter und die zuständige Seite auf.
