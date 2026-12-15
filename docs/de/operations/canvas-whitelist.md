---
title: Canvas
description: "HTML-Whitelist, Inhaltsgrenzen und Bild-Domains für Exporte der Canvas konfigurieren."
---

# Canvas

Die Canvas unterstützt GFM-Markdown plus eine kleine Whitelist roher HTML-Tags und ist durch zwei Inhaltsgrenzen begrenzt.

## HTML-Whitelist

GFM kann einige Formatierungsbedürfnisse nicht ausdrücken, daher erlaubt die Canvas eine kleine Whitelist roher HTML-Tags (Standard: `<u>` für Unterstreichung — Nutzende erhalten eine Toolbar-Schaltfläche, Agenten dürfen `<u>text</u>` schreiben):

```yaml
canvas_allowed_html_tags: ["u"] # default; [] disables raw HTML entirely
```

Die Liste wird dem Frontend über `/config` bereitgestellt, in die Beschreibungen der Werkzeuge `canvas_write`/`canvas_edit` eingebettet, und der Frontend-Sanitizer maskiert jedes andere rohe HTML-Tag zu wörtlichem Text. Tags dürfen keine Attribute tragen. Einträge müssen kleingeschriebene, reine Tag-Namen sein — und Teil der unterstützten Menge der jeweiligen Version (`SUPPORTED_CANVAS_HTML_TAGS` in `mucgpt-core-service/app/config/settings.py`, gespiegelt in `CANVAS_SUPPORTED_HTML_TAGS` in `mucgpt-frontend/src/components/Canvas/canvasHtmlWhitelist.ts`): Die Konfiguration darf die Menge nur **einschränken**, nie erweitern — ein Tag, den das Editor-Schema nicht kennt, kann nicht gerendert, serialisiert oder exportiert werden, daher scheitert der Core-Start bei einem solchen Eintrag. Das Erweitern der Whitelist erfordert ein Core- plus Frontend-Release.

## Inhaltsgrenzen

Zwei Grenzen begrenzen die Canvas, gemessen in Zeichen:

```yaml
canvas_content_max_chars: 262144 # default 256 × 1024 — persisted content and agent interaction
canvas_editor_max_chars: 524288 # default 512 × 1024 — editor input limit
```

- `canvas_content_max_chars`: Obergrenze für Inhalte, die mit der Konversation gespeichert werden, und für die Interaktion mit dem Agenten. `canvas_write` und `canvas_edit` lehnen Änderungen ab, durch die diese Grenze überschritten würde; die Agentenausgabe wird nicht gekürzt. Im Editor eingegebene Inhalte dürfen vorübergehend bis zur Editor-Grenze darüber hinausgehen. Solange die Inhaltsgrenze überschritten ist, bleibt das aktuelle Dokument im Editor sichtbar und exportierbar, wird aber nicht gespeichert; die Canvas-Werkzeuge des Agenten verweigern die Arbeit mit der gekürzten Anfrage.
- `canvas_editor_max_chars`: Eingabegrenze des Editors. Längere Einfügevorgänge werden auf diesen Wert gekürzt.

Die Warnschwelle liegt bei 95 % der Inhaltsgrenze: Darüber warnt der Editor und graut den Überlauf aus. Liest der Agent das ganze Dokument, berücksichtigt er höchstens die ersten 95 % der Inhaltsgrenze. Bitten Sie ihn, eine Stelle in der Nähe des Cursors zu prüfen, kann er auch Text bis zu 1.500 Zeichen davor und danach berücksichtigen — einschließlich des ausgegrauten Bereichs, solange das Dokument innerhalb der Inhaltsgrenze bleibt. Wird diese Grenze überschritten, verweigern die Canvas-Werkzeuge des Agenten die Arbeit mit der unvollständigen Anfrage. Beide Werte müssen positiv sein und werden beim Start validiert.

## Bild-Domänen für Exporte

`allowed_link_domains` (siehe `config.yaml.example`) steuert auch Canvas-Bilder: Hosts auf der Liste laden ihre Bilder ohne Einzelfreigabe, und das Export-Backend holt ihre Bilder beim PDF/Word-Export serverseitig. Bilder anderer Hosts lassen sich nur einbetten, wenn der Browser sie selbst herunterladen darf — das erlauben viele Bild-Hosts nicht — und degradieren im Export zu ihrem `alt (url)`-Text (die Oberfläche weist darauf hin). Fügen Sie die Hosts von Bildern, die einen Export zuverlässig überstehen sollen, zu `allowed_link_domains` hinzu.

Siehe auch: Die [Einstellungsübersicht](./feature-overview.md) listet alle Betriebseinstellungen und die zuständige Dokumentationsseite auf.
