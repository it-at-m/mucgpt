---
title: Fehlerbehebung
description: "Symptomorientierte Einstiegspunkte zur Diagnose und Behebung von MUCGPT-Problemen."
---

# Fehlerbehebung

Prüfen Sie zuerst die Dienst-Logs; jeder Eintrag verlinkt auf die Seite mit der zuständigen Konfiguration.

## Start und Konfiguration

- **Der Core-Service scheitert an der Einstellungsvalidierung** — meist ein alter YAML-Schlüssel in GROSSSCHREIBUNG, ein fehlendes erforderliches Datenbankfeld, eine leere `models`-Liste oder Inline-Werte `type`/`endpoint`/`api_key` an einem Modelleintrag. Siehe [Aktualisierung von älteren Versionen](./configuration.md#aktualisierung-von-alteren-versionen).
- **Assistant-Migrationen scheitern** — `MUCGPT_ASSISTANT_DATABASE_URL` wird nicht mehr unterstützt; setzen Sie stattdessen die verschachtelten Einstellungen `MUCGPT_ASSISTANT_DB__HOST`, `__NAME`, `__USER` und `__PASSWORD` (siehe [Konfigurationsgrundlagen](./configuration.md)).
- **Der Core scheitert beim Start an einer Canvas- oder Link-Einstellung** — `canvas_allowed_html_tags` darf die unterstützte Tag-Menge der Version nur einschränken, und `allowed_link_domains` lehnt Wildcard-Formen ab, die unbeabsichtigte Hosts erreichen. Siehe [Canvas](./canvas-whitelist.md) und [Links & Bilder](./link-domain-allowlist.md).

## Chat und Modellantworten

- **`Prompt configuration missing`** — Prompts werden bei entsprechender Konfiguration aus Langfuse geladen; andernfalls nutzt der Core-Service die eingecheckten Fallback-Dateien unter `mucgpt-core-service/app/agent/prompt_pool/` (siehe [Prompt-Konfiguration](./prompts.md#prompt-konfiguration)). Eine fehlende Datei wurde entfernt oder umbenannt: Stellen Sie sie wieder her oder konfigurieren Sie einen Langfuse-Prompt mit diesem Namen und bauen Sie das Core-Service-Image neu.
- **Eine Antwort bricht mitten im Stream ab** — der Modell-Provider oder das Gateway hat die Generierung möglicherweise wegen einer Inhaltsrichtlinie beendet (`content_filter` / `content_policy_violation`). Analysieren Sie den Trace mit `app/scripts/analyze_langfuse_trace.py` (siehe [Einen einzelnen Lauf analysieren](./observability.md#einen-einzelnen-lauf-analysieren)); die Anwendung meldet den Fehler, aber die Provider-Richtlinie selbst kann MUCGPT nicht aufheben.

## Authentifizierung und Zugriff

- **`401` bei jeder Anfrage** — das Gateway hat kein gültiges Access-Token weitergegeben, oder das Token ist nicht lesbar. Prüfen Sie die Gateway-Konfiguration und ob der Client den `Authorization`-Header sendet.
- **`403` mit "kein Zugang"** — das Token ist gültig, enthält aber keine der konfigurierten Rollen. Prüfen Sie `sso.role` / `sso.admin_role` in beiden Diensten und ob der Identity Provider sie ausgibt (siehe [SSO & Rollen](./sso.md)).
- **Admin-Funktionen fehlen** — `sso.admin_role` ist nicht gesetzt oder fehlt im Token; Admin-Endpunkte erfordern sie (`403 Administrator role required`).
- **Leerer Abteilungsbaum in der Assistant-Oberfläche** — prüfen Sie `search_base`, `search_filter` und `required_attributes` gegen Ihr Verzeichnis-Schema, die Ignorierregeln (`ignored_ou_*`) und die TLS-Einstellungen (`use_ssl`, `verify_ssl`, `ca_cert_file`). Siehe [LDAP](./ldap.md).

## Datenbank und Migrationen

- **Laufzeit-Datenbankfehler nach einem Upgrade** — der Core-Service erstellt oder aktualisiert sein Schema nicht beim Start. Stoppen Sie Writer, führen Sie den passenden `mucgpt-core-migrations`-Job vollständig aus und rollen Sie erst dann das Core-Image aus. Ein Image vor seinem Migrationsjob oder ein veraltetes Migrationsimage verursacht Laufzeitfehler. Siehe [Reihenfolge der Datenbankmigrationen](./docker-stack.md#reihenfolge-der-datenbankmigrationen) und das [Rollout-Verfahren für die Konversationspersistenz](../development/conversation-persistence.md#schema-migration-and-rollout).
- **Überlappende Migrationsjobs scheitern nach 30 Sekunden** — Jobs serialisieren sich über einen PostgreSQL-Advisory-Lock. Setzen Sie `MIGRATION_LOCK_TIMEOUT=0`, um auf den aktiven Job zu warten, statt zu scheitern.

## MCP und Werkzeuge

- **Neue oder umbenannte MCP-Werkzeuge erscheinen nicht** — Werkzeuge werden pro Nutzer für `mcp.cache_ttl` zwischengespeichert (Standard: 12 h). Warten Sie auf den Ablauf oder aktualisieren Sie die Werkzeugliste des aktuellen Nutzers über den authentifizierten Endpunkt `GET /api/backend/v1/tools?force_reload=true`. `mcp.force_reload: true` deaktiviert dagegen bei jedem Werkzeug-Ladevorgang des Agenten das Lesen aus dem Cache; Änderungen an dieser Einstellung erfordern einen Neustart des Core-Service. Siehe [MCP](./mcp.md#quellen).
- **Ein Werkzeug gibt einen Budget-Fehler zurück** — das Budget pro Nutzeranfrage ist erschöpft. Erhöhen Sie `run_limit` der Quelle oder des Werkzeugs über `overrides` (siehe [Budgets für Toolaufrufe](./mcp.md#budgets-fur-toolaufrufe)).
- **Ein Werkzeugaufruf verlangt unerwartet eine Freigabe** — `require_approval` ist an der Quelle oder in einem Werkzeug-Override aktiv; die Bestätigung zeigt die konfigurierte `data_classification` (siehe [Freigabe und Datenklassifizierung](./mcp.md#freigabe-und-datenklassifizierung)).

## Dokumente, Canvas und Links

- **Ein Dokument lässt sich nicht an einen Chat anhängen** — `POST /v1/documents` liefert `202`, und das Dokument bleibt `pending_review`, bis die besitzende Person es geprüft und bestätigt hat; nur bestätigte Dokumente sind auswählbar. Die Bibliothek behält es mit ausstehender Prüfung, die dort fortgesetzt werden kann (siehe [Dokumente](./documents.md#dokumentprufung-und-guardrails-fur-sensible-inhalte)).
- **Upload oder Prüfung liefert HTTP 503** — der Scanner ist fehlgeschlagen, und eine ungeprüfte Fassung kann nicht veröffentlicht werden. Versuchen Sie es erneut; dauerhafte Fehler deuten meist auf eine Fehlkonfiguration des Core-Service oder eine unlesbare Datei hin.
- **Der Agent kann angehängte Dokumente nicht lesen** — der Parser muss aktiviert sein (`parser_backend: "xberg"`, `xberg_url`), und das Modell benötigt die Dateisystem-Werkzeuge (`read_file`, `grep`, …) unter `deep_agent.enabled_builtin_tools` (siehe [Dokumente](./documents.md#virtuelles-dateisystem-fur-ausgewahlte-dokumente)).

## Transkription im Browser

- **Keine Mikrofon-Schaltfläche** — der Server meldet `transcription_enabled` als false, wenn die Transkription deaktiviert ist, `transcription_model` fehlt oder dessen ID der Frontend-Registry unbekannt ist.
- **Das Mikrofon ist ausgegraut** — das Modell wartet auf den Download (das Panel bietet ihn an) oder ist ein reines WebGPU-Modell auf Hardware ohne WebGPU. Siehe [Modelle im Browser](./transcription.md).
