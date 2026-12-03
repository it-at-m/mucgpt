---
title: Privacy by Design
---

# Privacy by Design

MUCGPT behandelt Datenschutz als Produkteigenschaft, nicht als Nachgedanken.
Inhalte werden entlang zweier unabhängiger Dimensionen beschrieben, die für
Nutzer sichtbar und pro Deployment konfigurierbar sind:

- **Vertraulichkeit** — wie sensibel die Inhalte hinsichtlich ihrer Offenlegung sind.
- **Personenbezug** — ob die Inhalte sich auf eine natürliche Person beziehen.

Deployments definieren die Stufen beider Dimensionen zentral im Core-Service.
Dieselben Stufen sollen überall gelten, wo Inhalte verarbeitet werden:
Dokumente, Chats, MCP-Quellen und Assistenten.

::: info Aktueller Stand
Die Stufen sind konfigurierbar und werden Clients über `GET /config`
bereitgestellt. Die Klassifizierung und Steuerung von Dokumenten, Chats,
MCP-Quellen und Assistenten auf Basis dieser Stufen folgt in weiteren Releases.
:::

## Warum zwei unabhängige Dimensionen

Eine einzelne Sensibilitätsskala kann nicht jeden Fall beschreiben. Ein
öffentlicher statistischer Bericht kann personenbezogene Daten enthalten; eine
interne Notiz kann keine enthalten. Vertraulichkeit und Personenbezug getrennt
zu erfassen, erlaubt es jeder Oberfläche, das tatsächlich Relevante
auszudrücken, und MUCGPT kann die passenden Schutzmaßnahmen anwenden, statt aus
einer einzelnen Zahl zu raten.

## Stufen

Jede Dimension ist eine Liste von Stufen. Eine Stufe ist mehr als eine Zahl:

| Feld          | Erforderlich | Beschreibung                                                                                                                |
| ------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `id`          | ja           | Stabiler Slug in Kleinschreibung, innerhalb der Dimension eindeutig. Wird von gespeicherten Klassifizierungen referenziert. |
| `value`       | ja           | Nicht-negative Ganzzahl als Rang, innerhalb der Dimension eindeutig. Höher bedeutet sensibler. Nie wiederverwenden.         |
| `title`       | ja           | Angezeigter Name. Wird unverändert ausgegeben und **nicht übersetzt**.                                                      |
| `description` | nein         | Ausführlichere Erläuterung, unverändert ausgegeben.                                                                         |
| `info_url`    | nein         | Absoluter `http(s)`-Link zu Hinweisen zur Stufe.                                                                            |
| `icon`        | nein         | Fluent-Icon-Slug (z. B. `lock-closed`, `shield`, `person`). Unbekannte Slugs fallen auf das Standard-Icon zurück.           |
| `color`       | nein         | Semantische Farbe: `neutral` (Standard), `info`, `success`, `warning`, `danger` oder `brand`. Rohe Farbwerte sind ungültig. |
| `supported`   | nein         | Standard `true`. `false` setzt eine Stufe außer Betrieb, ohne sie zu löschen (siehe unten).                                 |

Es gibt **keine eingebauten Stufen**: Eine Dimension ohne konfigurierte Stufen
gilt als "nicht konfiguriert", und es wird nichts angenommen. Jedes Deployment
entscheidet, welche Stufen existieren, was sie bedeuten und wie sie dargestellt
werden.

## Konfiguration

Die Stufen werden in der YAML-Konfiguration des Core-Service hinterlegt. Das
Beispiel verwendet fiktive Beispielwerte.

```yaml
classifications:
    confidentiality:
        levels:
            - id: "public"
              value: 0
              title: "Öffentlich"
              description: "Daten, die für die Veröffentlichung freigegeben sind."
              info_url: "https://intranet.example.org/datenklassifikation#oeffentlich"
              icon: "globe"
              color: "neutral"
              supported: true
            - id: "internal"
              value: 1
              title: "Intern"
              description: "Daten für den internen Dienstgebrauch."
              info_url: "https://intranet.example.org/datenklassifikation#intern"
              icon: "shield"
              color: "info"
              supported: true
    personal_data:
        levels:
            - id: "none"
              value: 0
              title: "Keine personenbezogenen Daten"
              description: "Inhalte ohne Bezug zu einer natürlichen Person."
              info_url: "https://intranet.example.org/datenschutz#keine"
              icon: "person"
              color: "neutral"
              supported: true
            - id: "personal"
              value: 1
              title: "Personenbezogene Daten"
              description: "Inhalte mit Bezug zu einer natürlichen Person."
              info_url: "https://intranet.example.org/datenschutz#personenbezogen"
              icon: "person"
              color: "warning"
              supported: true
```

Der gesamte Abschnitt kann auch als JSON-Objekt über die Umgebungsvariable
`MUCGPT_CORE_CLASSIFICATIONS` gesetzt werden; einzelne Listeneinträge lassen
sich darin nicht separat überschreiben.

Die Validierung bricht den Start des Core-Service ab bei:

- doppelter `id` oder `value` innerhalb einer Dimension,
- einer konfigurierten Dimension, in der keine Stufe `supported: true` hat,
- einer `id` oder einem `icon`, die kein Slug sind,
- leerem `title`, überlangem Titel/Beschreibung oder einer `info_url`, die kein http(s)-Link ist,
- unbekannten Eigenschaften (Tippfehler).

## API

`GET /api/backend/v1/config` liefert beide Dimensionen, sortiert nach `value`:

```json
{
    "classifications": {
        "confidentiality": {
            "levels": [
                {
                    "id": "public",
                    "value": 0,
                    "title": "Öffentlich",
                    "description": "Daten, die für die Veröffentlichung freigegeben sind.",
                    "info_url": "https://intranet.example.org/datenklassifikation#oeffentlich",
                    "icon": "globe",
                    "color": "neutral",
                    "supported": true
                }
            ]
        },
        "personal_data": { "levels": [] }
    }
}
```

Clients müssen das Feld als optional behandeln und leere Stufenlisten
tolerieren.

## Identität, Reihenfolge und Änderungen über die Zeit

- `id` ist die **Identität**. Gespeicherte Klassifizierungen und andere
  Konfiguration referenzieren eine Stufe über die `id`. Titel, Beschreibung,
  Icon, Farbe und Listenreihenfolge können sich ändern, ohne gespeicherte Daten
  zu beeinflussen.
- `value` ist der **Rang**. Er bestimmt Sortierung und Vergleiche wie "dieses
  Tool darf Daten bis Stufe X erhalten". Werte müssen eindeutig sein und dürfen
  nie für eine andere Bedeutung wiederverwendet werden, auch nicht nach dem
  Außerbetriebsetzen einer Stufe.
- Eine Neunummerierung verschiebt den Rang gespeicherter Klassifizierungen.
  Nur mit einer Datenmigration durchführen, wenn gespeicherte Werte existieren.
- Das Entfernen einer Stufe hinterlässt gespeicherte Klassifizierungen mit einer
  `id`, die nicht mehr im Katalog steht. Clients müssen solche Werte als "nicht
  konfiguriert" anzeigen und dürfen nicht auf eine andere Stufe zurückfallen.
  `supported: false` ist dem Löschen vorzuziehen.

`supported: false` hält eine Stufe für bestehende Klassifizierungen lesbar,
schließt sie aber von neuen Zuordnungen und von Verarbeitung aus, die eine
ausdrücklich freigegebene Stufe voraussetzt.

## Assistant-Service

Der Assistant-Service nutzt die Stufen noch nicht. Wenn er sie nutzt, soll
dieselbe Konfigurationsstruktur wiederverwendet werden; der Mechanismus
(duplizierte Konfiguration, gemeinsame Konfigurationsdatei oder ein
Core-Endpunkt) wird in dieser Änderung entschieden.
