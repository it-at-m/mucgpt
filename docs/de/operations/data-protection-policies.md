---
title: Datenschutzstufen
description: "Stufen für Vertraulichkeit und personenbezogene Daten in MUCGPT konfigurieren."
---

# Datenschutzstufen

MUCGPT ermöglicht es Deployments, ihre Datenschutzstufen zentral im
Core-Service zu definieren. Dieselben Stufen werden Clients über `GET /config`
bereitgestellt und bilden die Grundlage für den Umgang mit Dokumenten, Chats,
MCP-Quellen und Assistenten.

Diese Seite dokumentiert die Konfiguration. Das Produktmodell dahinter
beschreibt [Privacy by Design](../product/privacy-by-design.md).

## Konfiguration

Die Stufen werden in der YAML-Konfiguration des Core-Service hinterlegt. Es gibt
**keine eingebauten Stufen**: Eine Dimension ohne konfigurierte Stufen gilt als
"nicht konfiguriert" und wird als leere Liste ausgeliefert; es wird nichts
angenommen. Das Beispiel verwendet fiktive Beispielwerte.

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

Der Abschnitt kann auch über die Umgebungsvariable `MUCGPT_CORE_CLASSIFICATIONS`
(JSON-Objekt) überschrieben werden. Die Schlüssel verschmelzen mit dem
YAML-Abschnitt: `{}` behält alle konfigurierten Stufen, und ein Dimensionsschlüssel
ersetzt nur die `levels`-Liste dieser Dimension. Um beide Dimensionen zu leeren,
beide Listen leer setzen. Einzelne Listeneinträge lassen sich nicht separat
überschreiben.

### Katalog-Snapshots und Änderungen

Beim Start speichert der Core-Service den konfigurierten Katalog als
unveränderlichen Snapshot. Ein Snapshot ist über die **Bedeutung** des Katalogs
identifiziert: welche Stufen existieren, ihre `id`, ihr `value` (Rang) und ihr
`supported`-Flag. Titel, Beschreibungen, `info_url`, Icons, Farben und die
Listenreihenfolge sind Darstellung. Änderungen daran erzeugen keinen Snapshot,
beeinflussen gespeicherte Klassifizierungen nicht und brauchen keine Migration.

Snapshots halten gespeicherte Klassifizierungen interpretierbar: Ein Consumer
merkt sich den Snapshot, gegen den er klassifiziert hat, und löst diesen Katalog
später wieder auf. `/config` liefert den Katalog der laufenden Bereitstellung,
während eines Rollouts können Replicas daher kurzzeitig unterschiedliche Labels
anzeigen.

Es gibt keinen Generationszähler und keinen Aktivierungsschritt. Die Registrierung
ist über Replicas und Neustarts hinweg idempotent, und ein Rollback der
Konfiguration ist ein gewöhnlicher Konfigurations-Rollback, der einen
bestehenden Snapshot wieder auflöst.

Eine neue Stufe hinzuzufügen ist additiv und macht gespeicherte Daten nie
ungültig; der Service protokolliert die hinzugefügten IDs. Das Entfernen einer
Stufe, die Änderung ihres Rangs oder das Außerbetriebsetzen ändert die Bedeutung
gespeicherter Zuordnungen. Diese Fälle werden beim Start protokolliert, und
Consumer müssen solche Zuordnungen als nicht konfiguriert bzw. nicht verfügbar
behandeln, bis die betroffenen Daten erneut klassifiziert sind. `supported: false`
ist dem Löschen vorzuziehen: bestehende Zuordnungen bleiben lesbar und behalten
ihre Bedeutung, und nur neue Zuordnungen werden blockiert. Das Außerbetriebsetzen
erhält jedoch nicht die Anhängbarkeit: Ein Dokument, dessen **endgültige**
Klassifizierung eine außer Betrieb gesetzte Stufe verwendet, wird bis zur
Neuklassifizierung durch die besitzende Person unanhängbar. Prüfen Sie daher vor
dem Außerbetriebsetzen einer Stufe die betroffenen Dokumente. Eine Stufen-ID erst
löschen, wenn keine gespeicherte Zuordnung sie mehr referenziert.

## Eigenschaften einer Stufe

| Feld          | Erforderlich | Beschreibung                                                                                                                                                                            |
| ------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | ja           | Stabiler Slug in Kleinschreibung, innerhalb der Dimension eindeutig. Wird von gespeicherten Stufenzuordnungen referenziert.                                                             |
| `value`       | ja           | Nicht-negative Ganzzahl als Rang, innerhalb der Dimension eindeutig und höchstens 9007199254740991 (größte JavaScript-sichere Ganzzahl). Höher bedeutet sensibler. Nie wiederverwenden. |
| `title`       | ja           | Angezeigter Name. Wird unverändert ausgegeben und **nicht übersetzt**.                                                                                                                  |
| `description` | nein         | Ausführlichere Erläuterung, unverändert ausgegeben.                                                                                                                                     |
| `info_url`    | nein         | Absoluter `http(s)`-Link zu Hinweisen zur Stufe.                                                                                                                                        |
| `icon`        | nein         | Fluent-Icon-Slug (z. B. `lock-closed`, `shield`, `person`). Unbekannte Slugs fallen auf das Standard-Icon zurück.                                                                       |
| `color`       | nein         | Semantische Farbe: `neutral` (Standard), `info`, `success`, `warning`, `danger` oder `brand`. Rohe Farbwerte sind ungültig.                                                             |
| `supported`   | nein         | Standard `true`. `false` setzt eine Stufe außer Betrieb, ohne sie zu löschen (siehe unten).                                                                                             |

## Validierung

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

- `id` ist die **Identität**. Gespeicherte Stufenzuordnungen und andere
  Konfiguration referenzieren eine Stufe über die `id`. Titel, Beschreibung,
  Icon, Farbe und Listenreihenfolge können sich ändern, ohne gespeicherte Daten
  zu beeinflussen.
- `value` ist der **Rang**. Er bestimmt Sortierung und Vergleiche wie "dieses
  Tool darf Daten bis Stufe X erhalten". Den Rang einer bestehenden Stufen-ID
  nie ändern: für einen anderen Rang eine neue ID anlegen, denn gespeicherte
  Zuordnungen behalten ihre Bedeutung nur bei stabilem Rang. Werte müssen
  eindeutig sein und dürfen nie für eine andere Bedeutung wiederverwendet
  werden, auch nicht nach dem Außerbetriebsetzen einer Stufe.
- Das Entfernen einer Stufe hinterlässt gespeicherte Zuordnungen mit einer `id`,
  die nicht mehr im Katalog steht. Clients müssen solche Werte als "nicht
  konfiguriert" anzeigen und dürfen nicht auf eine andere Stufe zurückfallen.
  `supported: false` ist dem Löschen vorzuziehen.

`supported: false` hält eine Stufe für bestehende Zuordnungen lesbar, schließt
sie aber von neuen endgültigen Zuordnungen und von Verarbeitung aus, die eine
ausdrücklich freigegebene Stufe voraussetzt. Bei Dokumenten darf eine nicht
unterstützte personenbezogene Ausgangsstufe für die Prüfung ausgewählt werden,
damit die besitzende Person die Daten entfernen kann. Parser und temporärer
Prüfspeicher müssen für alle konfigurierten personenbezogenen Ausgangsstufen
freigegeben sein; siehe [Dokumentklassifizierung](./documents.md#dokumentklassifizierung).

Entfernen, Umrangieren oder Außerbetriebsetzen einer Vertraulichkeitsstufe macht
betroffene Dokumente bis zur Neuklassifizierung durch die besitzende Person
unanhängbar. Die Neuklassifizierung erfolgt über eine neue Prüfung mit einer
unterstützten Ersatzstufe; ein administrativer Override existiert nicht, und ein
nicht anhängbares Dokument ist kein Datenverlust. Bereiten Sie solche
Katalogänderungen daher vor und prüfen Sie vorab, welche Dokumente betroffen
sind; siehe [Dokumentklassifizierung](./documents.md#dokumentklassifizierung).

## Assistant-Service

Der Assistant-Service nutzt die Stufen noch nicht. Wenn er sie nutzt, soll
dieselbe Konfigurationsstruktur wiederverwendet werden; der Mechanismus
(duplizierte Konfiguration, gemeinsame Konfigurationsdatei oder ein
Core-Endpunkt) wird in dieser Änderung entschieden.

Siehe auch: Die [Einstellungsübersicht](./feature-overview.md) listet alle Betriebseinstellungen und die zuständige Dokumentationsseite auf.
