---
title: Branding & Links
---

# Branding & Links

Diese Einstellungen passen die Oberfläche an Ihre Organisation an: Umgebungskennzeichnung, Logo, Support-Links, Ankündigungen, Benutzeravatare und Release-Hinweise. Alle stehen in der `core.config.yaml` des Core-Service und werden dem Frontend über `GET /config` bereitgestellt, Ankündigungen über `GET /announcements`.

Jeder Wert ist optional; nicht gesetzte Werte blenden das Element aus (oder belassen den eingebauten Standard).

## Branding

```yaml
env_name: "MUCGPT" # Standard; erscheint als Umgebungs- und App-Kennzeichnung
alternative_logo: false # Standard; nutzt das alternative, im Frontend mitgelieferte Logo
```

- `env_name`: Kennzeichnung im Anwendungstitel und dessen zugänglichem Namen. Nützlich, um Umgebungen zu unterscheiden (zum Beispiel `MUCGPT Test`), wenn mehrere Bereitstellungen im selben Intranet laufen.
- `alternative_logo`: wechselt das Logo im Kopfbereich auf das alternative, im Frontend gebündelte Asset.

## Links und Support

```yaml
footer_link_url: "https://intranet.example.org"
footer_label: "Beispielorganisation" # Fallback-Beschriftung: "DAICE"
faq_url: "https://intranet.example.org/help"
incident_report_url: "https://intranet.example.org/incidents"
feature_request_url: "https://intranet.example.org/feedback"
contact_mail_url: "mailto:support@example.org"
```

| Einstellung           | Wo sie erscheint                                                 |
| --------------------- | ---------------------------------------------------------------- |
| `footer_link_url`     | Link in der Fußzeile der Startseite                              |
| `footer_label`        | Beschriftung dieses Fußzeilen-Links                              |
| `faq_url`             | FAQ-/Hilfe-Eintrag im App-Menü und im Nutzungsbedingungen-Dialog |
| `incident_report_url` | Eintrag zum Melden von Vorfällen im App-Menü                     |
| `feature_request_url` | Eintrag für Funktionswünsche im App-Menü                         |
| `contact_mail_url`    | Kontakt-Link im Nutzungsbedingungen-Dialog und in den Tutorials  |

## Ankündigungen

Informieren Sie alle Nutzenden direkt in der App. Ein Hinweis und eine Warnung können gleichzeitig aktiv sein:

| Art       | Wofür                        | Wo sie erscheint                                                        |
| --------- | ---------------------------- | ----------------------------------------------------------------------- |
| `info`    | Neuigkeiten wie neue Modelle | Über der Begrüßung eines neuen Chats, in laufenden Chats nicht sichtbar |
| `warning` | Wartung, Ausfälle, Störungen | Als Leiste über jeder Seite, auch in laufenden Chats                    |

```yaml
announcements:
    info:
        message: "**GPT-5.6 Terra ist da.** [Mehr erfahren](#/version)"
        ends_at: "2027-01-25T18:00:00+01:00"
    warning:
        message: "**Wartung am Freitag:** MUCGPT ist von 18 bis 20 Uhr nicht erreichbar."
        closable: true
        starts_at: "2027-01-11T08:00:00+01:00"
        ends_at: "2027-01-15T20:00:00+01:00"
```

- `message`: unterstützt Markdown **fett**, _kursiv_ und Links. Andere Formatierungen werden entfernt, Bilder nicht angezeigt. Links mit `#/` am Anfang öffnen eine Seite der App. Der Text erscheint in jeder Oberflächensprache so, wie er hier steht. Meldungen mit mehr als drei Zeilen werden gekürzt und lassen sich aufklappen. Leer lassen, um nichts anzuzeigen.
- `starts_at`, `ends_at`: optionaler Zeitraum mit Zeitzonen-Offset. Darin erscheinen und verschwinden Ankündigungen ohne Neustart.
- `closable` (nur Warnung, Standard `true`): `false` hält die Leiste dauerhaft sichtbar, zum Beispiel während eines Ausfalls.

### Gute Ankündigungen schreiben

- **Kurz halten:** ein bis zwei Sätze, etwa 80 bis 150 Zeichen. Auf dem Handy wird nach rund 100 Zeichen gekürzt.
- **Das Wichtigste fett an den Anfang**, zum Beispiel `**Wartung am Freitag:**`.
- **Links beschriften:** `[Mehr erfahren](https://example.org/news)` schreiben. Eine reine URL ist nicht anklickbar.
- **Details hinter den Link** statt in die Meldung.

### Anzeige und Aktualisierung

Eine geschlossene Ankündigung bleibt in diesem Browser ausgeblendet, bis sich `message` oder `starts_at` ändert. Offene Tabs aktualisieren sich alle fünf Minuten und bei der Rückkehr in den Tab. Änderungen an der Konfiguration selbst erfordern einen Neustart des Core-Service. Ankündigungen kommen aus dem Core-Service, daher muss eine Warnung vor einem Komplettausfall schon vorher aktiv sein.

## Benutzeridentität

```yaml
ad2image_url: "https://ad2image.example.org"
owner_profile_url_template: "https://intranet.example.org/person/{uid}"
```

- `ad2image_url`: Basis-URL eines AD2Image-Dienstes. Die App fragt `<Basis>/avatar?uid=<Benutzer-ID>` für Benutzeravatare ab; ohne Wert werden Initialen angezeigt.
- `owner_profile_url_template`: Profil-Link für Assistenten-Verantwortliche. `{uid}` wird durch die URL-kodierte Benutzer-ID ersetzt; ohne Platzhalter wird die Benutzer-ID an den Wert angehängt (abschließender Schrägstrich wird normalisiert). Verantwortliche ohne Link bleiben reiner Text.

## Zugriff und Release-Metadaten

```yaml
unauthorized_user_redirect_url: "https://intranet.example.org/no-access"
release_notes:
    - version: "1.22.0"
      content: "Neue Canvas-Exportoptionen."
```

- `unauthorized_user_redirect_url`: Ziel, an das Nutzende ohne die erforderliche SSO-Rolle weitergeleitet werden. Leer lassen, um die Standard-Antwort für fehlenden Zugriff zu erhalten (siehe [SSO & Rollen](./sso.md)).
- `release_notes`: Einträge auf der Versionsseite in der konfigurierten Reihenfolge, der erste wird aufgeklappt. `version` und `content` sind pro Eintrag erforderlich; `content` darf Markdown enthalten.

Alle Werte lassen sich über Umgebungsvariablen überschreiben, zum Beispiel `MUCGPT_CORE_ENV_NAME` oder `MUCGPT_CORE_FAQ_URL` (siehe [Konfigurationsgrundlagen](./configuration.md)).
