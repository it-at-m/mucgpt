---
title: Einstellungsübersicht
---

# Einstellungsübersicht

Alles, was Betreiber ein-, ausschalten oder justieren können — und wo die Details stehen. Alle Einstellungen erfolgen in `core.config.yaml` oder `assistant.config.yaml`, alternativ über Umgebungsvariablen mit dem Präfix `MUCGPT_CORE_` / `MUCGPT_ASSISTANT_` (siehe [Konfigurationsgrundlagen](./configuration.md)).

## Häufige Aufgaben

- Ein Sprachmodell hinzufügen oder ändern → [Sprachmodelle](./models.md)
- Einen MCP-Server anbinden → [MCP](./mcp.md)
- Diktat im Browser aktivieren → [Modelle im Browser](./transcription.md)
- Stufen für Vertraulichkeit und personenbezogene Daten konfigurieren → [Datenschutzstufen](./data-protection-policies.md)
- Assistenten mit Abteilungen teilen → [LDAP](./ldap.md)
- EU-AI-Act-Prüfung und rechtliche Freigabe aktivieren → [KI-Governance](./ai-governance.md)
- Tracing aktivieren oder die Dienst-Health prüfen → [Tracing & Observability](./observability.md)
- Datenbank, Cache, Branding oder Support-Links konfigurieren → [Dienste & Speicher](./services.md), [Branding & Links](./branding-and-links.md)

Die Tabellen listen nur die betreiberrelevanten Einstellungen. Interne Feinabstimmung ohne sichtbare Auswirkung ist bei der jeweiligen Funktion dokumentiert.

## Modelle & Prompts

| Einstellung                                              | Dienst | Standard                                            | Steuert                                                     | Details                                  |
| -------------------------------------------------------- | ------ | --------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------- |
| `providers`, `models`                                    | core   | erforderlich                                        | LLM-Endpunkte und die in der Oberfläche angebotenen Modelle | [Sprachmodelle](./models.md)             |
| `models[].model_info` (Temperatur, Reasoning, Vision, …) | core   | modellabhängig                                      | Verhalten je Modell und Metadaten in der Modellauswahl      | [Sprachmodelle](./models.md)             |
| `fallback_reasoning_effort`                              | core   | `low`                                               | Reasoning-Aufwand, wenn eine Anfrage keinen setzt           | [Sprachmodelle](./models.md)             |
| `prompts`                                                | core   | eingecheckte Fallbacks; Langfuse falls konfiguriert | Systemanweisungen und Generierungs-Prompts                  | [Prompts](./prompts.md)                  |
| `transcription_enabled`, `transcription_model`           | core   | `false` / nicht gesetzt                             | Diktierfunktion im Browser                                  | [Modelle im Browser](./transcription.md) |

## Identität & Zugriff

| Einstellung                          | Dienst          | Standard      | Steuert                                                  | Details                  |
| ------------------------------------ | --------------- | ------------- | -------------------------------------------------------- | ------------------------ |
| `sso.role`, `sso.admin_role`, Claims | core, assistant | nicht gesetzt | Wer MUCGPT nutzen darf und wer die Admin-API nutzen darf | [SSO & Rollen](./sso.md) |
| `ldap.*`                             | assistant       | deaktiviert   | Abteilungsbaum für die Freigabe von Assistenten          | [LDAP](./ldap.md)        |

## Konnektoren

| Einstellung                            | Dienst | Standard                             | Steuert                                       | Details         |
| -------------------------------------- | ------ | ------------------------------------ | --------------------------------------------- | --------------- |
| `mcp.sources`, `mcp.cache_ttl`         | core   | keine Quellen / 12 h                 | externe MCP-Tool-Server und Tool-Cache        | [MCP](./mcp.md) |
| `mcp.sources.*.run_limit`, `overrides` | core   | 10 Aufrufe pro Nutzeranfrage je Tool | Budgets für MCP-Toolaufrufe                   | [MCP](./mcp.md) |
| `models[].deep_agent.*`                | core   | je Modell; `read_file`/`grep` 20     | integrierte Deep-Agents-Werkzeuge und Budgets | [MCP](./mcp.md) |

## Bereitstellung & Dienste

| Einstellung                                                                                                    | Dienst          | Standard             | Steuert                                                            | Details                                                   |
| -------------------------------------------------------------------------------------------------------------- | --------------- | -------------------- | ------------------------------------------------------------------ | --------------------------------------------------------- |
| `db.*`, `redis.*`                                                                                              | core, assistant | Stack-Standards      | Verbindungen zu Datenbank und Cache                                | [Dienste & Speicher](./services.md)                       |
| `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_HOST` (nur per Env)                                    | core            | Tracing aus          | Export von Ausführungs-Traces an Langfuse                          | [Tracing & Observability](./observability.md)             |
| `env_name`, `alternative_logo`                                                                                 | core            | `MUCGPT`, aus        | Umgebungskennzeichnung und Logo                                    | [Branding & Links](./branding-and-links.md)               |
| `footer_link_url`, `footer_label`, `faq_url`, `incident_report_url`, `feature_request_url`, `contact_mail_url` | core            | nicht gesetzt        | Fußzeilen- und Support-Links                                       | [Branding & Links](./branding-and-links.md)               |
| `ad2image_url`, `owner_profile_url_template`, `unauthorized_user_redirect_url`, `release_notes`                | core            | nicht gesetzt / leer | Avatare, Verantwortlichen-Profile, Weiterleitung, Versionshinweise | [Branding & Links](./branding-and-links.md)               |
| `announcements`                                                                                                | core            | leer                 | Hinweis und Warnung für alle Nutzenden                             | [Branding & Links](./branding-and-links.md#ankundigungen) |

## Dokumente, Canvas und Links

| Einstellung                                           | Dienst | Standard                  | Steuert                                                        | Details                                      |
| ----------------------------------------------------- | ------ | ------------------------- | -------------------------------------------------------------- | -------------------------------------------- |
| `parser_backend`, `xberg_url`, `xberg_timeout`        | core   | `none` (aus)              | Dokumentenparsing über den Xberg-Dienst                        | [Dokumente](./documents.md)                  |
| `guardrails.sensitive_content.*`                      | core   | aktiviert                 | Konfiguration des Scans auf sensible Inhalte                   | [Guardrails](./guardrails.md)                |
| `documents.guardrails`                                | core   | `[sensitive_content]`     | IDs der für Dokumente aktivierten Guardrails                   | [Guardrails](./guardrails.md)                |
| `canvas_allowed_html_tags`                            | core   | `["u"]`                   | rohe HTML-Tags, die die Canvas rendern darf                    | [Canvas](./canvas-whitelist.md)              |
| `canvas_content_max_chars`, `canvas_editor_max_chars` | core   | 262 144 / 524 288 Zeichen | wie viel Canvas-Inhalt gelesen, gespeichert und editierbar ist | [Canvas](./canvas-whitelist.md)              |
| `allowed_link_domains`                                | core   | `[]`                      | vertrauenswürdige Domains für Links und Bilder                 | [Links & Bilder](./link-domain-allowlist.md) |

## Governance

| Einstellung                                                | Dienst    | Standard       | Steuert                                                 | Details                                            |
| ---------------------------------------------------------- | --------- | -------------- | ------------------------------------------------------- | -------------------------------------------------- |
| `classifications.*`                                        | core      | leer           | Stufen für Vertraulichkeit und personenbezogene Daten   | [Datenschutzstufen](./data-protection-policies.md) |
| `ai_act_compliance_check_enabled`                          | core      | `true`         | EU-AI-Act-Prüfung von Assistenten-Prompts               | [KI-Governance](./ai-governance.md)                |
| `compliance_require_verification`                          | assistant | `true`         | verifiziert übermittelte Ergebnisse serverseitig        | [KI-Governance](./ai-governance.md)                |
| `compliance_require_legal_review`                          | assistant | `true`         | hält Hochrisiko-Versionen für die rechtliche Prüfung an | [KI-Governance](./ai-governance.md)                |
| `compliance_cache_enabled`, `compliance_cache_ttl_seconds` | core      | `true`, 30 min | Cache für Prüfergebnisse                                | [KI-Governance](./ai-governance.md)                |

## Funktionen im Browser

Einige Funktionen laufen direkt im Browser. Dazu gehört die Diktierfunktion: Mikrofon-Audiodaten werden lokal verarbeitet und nicht an MUCGPT übertragen. Der erkannte Text wird erst dann an den Server gesendet, wenn Sie ihn als Chat-Nachricht abschicken. Informationen zur Modellauswahl, zu den Hardwareanforderungen und zur Aktivierung finden Sie unter [Modelle im Browser](./transcription.md).
