---
title: Branding & Links
---

# Branding & Links

Diese Einstellungen passen die Oberfläche an Ihre Organisation an: Umgebungskennzeichnung, Logo, Support-Links, Benutzeravatare und Release-Hinweise. Alle stehen in der `core.config.yaml` des Core-Service und werden dem Frontend über `GET /config` bereitgestellt.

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
information_security_policy_url: "https://intranet.example.org/security-policy"
service_desk_url: "https://intranet.example.org/service-desk"
terms_of_use_owner: "Compliance-Abteilung"
terms_of_use_contact_mail_url: "mailto:terms@example.org"
```

| Einstellung                       | Wo sie erscheint                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------- |
| `footer_link_url`                 | Link in der Fußzeile der Startseite                                                   |
| `footer_label`                    | Beschriftung dieses Fußzeilen-Links                                                   |
| `faq_url`                         | FAQ-/Hilfe-Eintrag im App-Menü und im Nutzungsbedingungen-Dialog                      |
| `incident_report_url`             | Eintrag zum Melden von Vorfällen im App-Menü                                          |
| `feature_request_url`             | Eintrag für Funktionswünsche im App-Menü                                              |
| `contact_mail_url`                | Kontakt-Link im Nutzungsbedingungen-Dialog und in den Tutorials                       |
| `information_security_policy_url` | Regelwerk Informationssicherheit im Nutzungsbedingungen-Dialog; ohne Wert reiner Text |
| `service_desk_url`                | Servicedesk im Nutzungsbedingungen-Dialog; ohne Wert reiner Text                      |
| `terms_of_use_owner`              | Zuständige Abteilung im Nutzungsbedingungen-Dialog; ohne Wert entfällt der Hinweis    |
| `terms_of_use_contact_mail_url`   | Kontakt-Link dieser Abteilung                                                         |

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
