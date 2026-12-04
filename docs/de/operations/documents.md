---
title: Dokumente
---

# Dokumente

Upload von Dokumenten, Dokumentenparsen, Guardrails für sensible Inhalte sowie
das virtuelle Dateisystem, über das der Agent ausgewählte Dokumente erhält.

## Konfiguration des Dokumentenparsens (YAML)

Der Core-Service kann mit einem optionalen Parser Text und Struktur aus hochgeladenen Dokumenten extrahieren. Konfigurieren Sie den Dokumentenparser in `core.config.yaml`. Standardmäßig ist das Dokumentenparsen deaktiviert (`parser_backend: "none"`).

Derzeit ist Xberg das einzige unterstützte Parser-Backend. Setzen Sie zum Aktivieren das Parser-Backend auf `"xberg"` und konfigurieren Sie URL und Timeout:

```yaml
parser_backend: "xberg" # Default is "none"
xberg_url: "http://xberg-full:8000"
xberg_timeout: 120.0
```

Bedeutung:

- `parser_backend`: Legt den verwendeten Parser fest (`none` zum Deaktivieren oder `xberg`).
- `xberg_url`: Verweist auf Ihren Xberg-Parsing-Dienst.
- `xberg_timeout`: Timeout für die Ausführung in Sekunden.

## Warnungen zu personenbezogenen Daten und Secrets in Dokumenten

Nach der Extraktion scannt der Core-Service jedes hochgeladene Dokument auf wahrscheinliche
personenbezogene Daten (IBAN, Steuer-ID, Sozialversicherungsnummer, Ausweisnummern,
Kreditkartennummern, Geburtsdaten, E-Mail-Adressen, Telefonnummern) und Secrets
(private Schlüssel, Zugriffstoken, JWTs, Verbindungszeichenfolgen, Zuweisungen von
Zugangsdaten). Die Erkennung nutzt Muster plus Prüfsummen; Namen und Adressen werden nicht erkannt.
Der Scanbericht speichert Kategorien und deren Anzahl. Die gefundenen Werte bleiben im Dokument selbst.

Ein markierter Upload liefert HTTP 409 mit dem Code `guardrail_confirmation_required` und `guardrail: "sensitive_content"` zurück und gibt anschließend die Quotenreservierung frei. Die Warnung listet die Kategorien auf. Wenn Sie **Dokument speichern** auswählen, wird die Datei mit ihrem Bestätigungs-Fingerprint erneut übermittelt. Der Service scannt erneut, bevor er den Text speichert und den Bestätigungszeitpunkt festhält. Bibliothek und angehängtes Dokument behalten ein Badge, und die besitzende Person kann das Dokument in einem anderen Chat wiederverwenden, ohne erneut zu bestätigen. Beim Abbrechen bleibt die Datei ungespeichert. Bei einem Fehler des Scanners liefert der Service HTTP 503 zurück; der Versuch kann wiederholt werden. Führen Sie die Core-Datenbankmigrationen aus, bevor Sie Service und Frontend ausrollen.

Konfigurieren Sie den dokumentlokalen Guardrail unter `documents.guardrails.sensitive_content`:

```yaml
documents:
    guardrails:
        sensitive_content:
            enabled: true # scan new uploads
            ignored_email_domains: ["muenchen.de"]
            disabled_categories: [] # e.g. ["phone"]
```

Dokumente, die hochgeladen wurden, bevor der Scan existierte oder während er deaktiviert war, werden nicht markiert.

Die für hochgeladene Dokumente angezeigten Stufen für Vertraulichkeit und personenbezogene Daten werden separat unter [Datenschutzstufen](./data-protection-policies.md) konfiguriert.

## Virtuelles Dateisystem für ausgewählte Dokumente

Nachdem ein Dokument hochgeladen und geparst wurde, wird sein extrahierter Text im
PostgreSQL-basierten Dateispeicher des Core-Services abgelegt. Wählt eine Chat-Anfrage ein oder
mehrere Dokumente aus, erhält der Agent sie über einen schreibgeschützten `/documents/`
Dateisystem-Mount. Der Mount unterstützt weder `ls` noch `glob` zum Auffinden von Pfaden.
Das Modell muss die im Prompt angegebenen Dokumentpfade verwenden; `read_file` und
`grep` funktionieren nur mit diesen angegebenen Pfaden. Der Mount ist auf den
authentifizierten Nutzer und die für diese Anfrage ausgewählten Dokumente beschränkt; er ist kein
allgemeines Dokumentensuche-Werkzeug und kein beschreibbares Dateisystem.

Die Dateisystem-Werkzeuge sind Deep-Agents-Built-ins und müssen für jedes
Modell aktiviert sein, das Anhänge lesen soll. Ergänzen Sie sie in der
`deep_agent.enabled_builtin_tools`-Konfiguration des jeweiligen Modells:

```yaml
models:
    - id: "<model-id>"
      provider: "<provider-key>"
      deep_agent:
          enabled_builtin_tools:
              - write_todos
              - ls
              - read_file
              - glob
              - grep
```

Werden diese Werkzeuge weggelassen, können Dokumente weiterhin hochgeladen werden und ihre Auszüge
können im Prompt erscheinen, aber das Modell kann nicht auf das virtuelle Dateisystem zugreifen.

Siehe auch: Die [Einstellungsübersicht](./feature-overview.md) listet alle Betriebseinstellungen und die zuständige Dokumentationsseite auf.
