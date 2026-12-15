---
title: Guardrails
description: "Guardrails für sensible Inhalte und ihre aktuelle Zuordnung zu Dokumenten konfigurieren."
---

# Guardrails

Guardrails prüfen Inhalte an definierten Stellen in MUCGPT. Sie werden einmal
zentral im Abschnitt `guardrails` konfiguriert und dort, wo sie gelten sollen,
über ihre IDs aktiviert. Aktuell unterstützt die Dokumentenbibliothek als
einzige Zuordnungsstelle den verfügbaren Guardrail `sensitive_content`.

## Guardrail für sensible Inhalte

Der Guardrail `sensitive_content` scannt den extrahierten Dokumenttext auf
wahrscheinliche personenbezogene Daten und Secrets. Er verwendet Muster und
Prüfsummen; Namen und Straßenadressen erkennt er **nicht**. Er kann nicht
beweisen, dass keine personenbezogenen Daten enthalten sind. Funde sind daher
Prüfhinweise und keine vollständige Datenschutzbewertung.

| Kategorien                                                                                                                        | Kategorie-IDs                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| E-Mail-Adressen, Telefonnummern, IBANs, Kreditkartennummern, Steuer-IDs, Sozialversicherungsnummern, Ausweisnummern, Geburtsdaten | `email`, `phone`, `iban`, `credit_card`, `tax_id`, `social_security_number`, `id_document_number`, `date_of_birth` |
| Private Schlüssel, Zugriffstoken, JWTs, Verbindungszeichenfolgen, Zuweisungen von Zugangsdaten, Secrets mit hoher Entropie        | `private_key`, `access_token`, `jwt`, `connection_string`, `credential_assignment`, `high_entropy_secret`          |

Der Scanbericht speichert Fundkategorien und Textpositionen, nicht die
gefundenen Werte. Der Dokumenttext selbst bleibt im Prüfablauf des Dokuments.
Der Scan läuft nach der Textextraktion sowie erneut, wenn die prüfende Person
Text bearbeitet oder Funde schwärzt. Bei einem Scanfehler kann diese Fassung
nicht veröffentlicht werden.

Jeder Upload muss von der besitzenden Person geprüft und bestätigt werden,
bevor er an einen Chat angehängt werden kann – auch wenn der Scan deaktiviert
ist oder keine Funde meldet. Den Prüfablauf beschreibt
[Dokumente](./documents.md#dokumentprufung-und-guardrails-fur-sensible-inhalte).

## Konfiguration

Definieren Sie den Guardrail zentral und ordnen Sie ihn Dokumenten über seine ID zu:

```yaml
guardrails:
    sensitive_content:
        enabled: true
        # Diese E-Mail-Domains einschließlich ihrer Subdomains ignorieren.
        ignored_email_domains: ["muenchen.de"]
        # Gültige IDs stehen oben; z. B. Telefonnummern-Funde ausschließen.
        disabled_categories: []

documents:
    guardrails:
        - sensitive_content
```

`enabled` steuert, ob dieser Guardrail scannt. `ignored_email_domains` wirkt
nur auf E-Mail-Funde. `disabled_categories` akzeptiert die oben aufgeführten
Kategorie-IDs. Standardmäßig ist `sensitive_content` aktiviert und Dokumenten
zugeordnet. Um den Dokumentenscan zu deaktivieren, setzen Sie entweder
`enabled: false` oder entfernen Sie die Zuordnung mit
`documents.guardrails: []`. Die verpflichtende Prüfung durch die besitzende
Person entfällt dadurch nicht.

Aktuell kann Dokumenten nur ein Guardrail zugeordnet werden. Weitere
Zuordnungsstellen und Guardrail-Typen sind noch nicht implementiert.

### Umgebungsvariablen

Verschachtelte Core-Einstellungen lassen sich mit dem Präfix `MUCGPT_CORE_`
überschreiben:

```bash
MUCGPT_CORE_GUARDRAILS__SENSITIVE_CONTENT__ENABLED=false
MUCGPT_CORE_GUARDRAILS__SENSITIVE_CONTENT__IGNORED_EMAIL_DOMAINS='["muenchen.de"]'
MUCGPT_CORE_DOCUMENTS__GUARDRAILS='[]'
```

[Konfiguration](./configuration.md) beschreibt die Priorität der Quellen und
den Umgang mit Secrets.

### Bestehende Konfiguration migrieren

Verschieben Sie die Definition `sensitive_content` aus `documents.guardrails`
in den zentralen Abschnitt `guardrails`. Unter `documents` bleibt nur die ID:

```yaml
guardrails:
    sensitive_content:
        enabled: true
        ignored_email_domains: ["muenchen.de"]
        disabled_categories: []

documents:
    guardrails: [sensitive_content]
```

Alte dokumentlokale Guardrail-Definitionen werden beim Start mit einem
Migrationshinweis abgewiesen. Dokumente, die hochgeladen wurden, bevor der Scan
aktiviert war, werden nicht nachträglich gescannt.
