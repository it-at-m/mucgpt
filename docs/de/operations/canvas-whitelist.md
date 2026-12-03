---
title: Canvas HTML-Whitelist
---

# Canvas HTML-Whitelist

Das Canvas unterstützt GFM-Markdown plus eine kleine Allowlist roher HTML-Tags, die GFM nicht ausdrücken kann (Standard: `<u>` für Unterstreichung — Nutzer erhalten eine Symbolleistenschaltfläche, Agenten können `<u>text</u>` schreiben):

```yaml
canvas_allowed_html_tags: ["u"] # default; [] disables raw HTML entirely
```

Die Liste wird dem Frontend über `/config` bereitgestellt, in die `canvas_write`/`canvas_edit`-Werkzeugbeschreibungen eingebettet, und der Frontend-Sanitizer ersetzt jedes andere rohe HTML-Tag durch literalen Text. Tags dürfen keine Attribute tragen. Einträge müssen kleingeschriebene, einfache Tag-Namen sein — und müssen Teil des im Release unterstützten Sets sein (`SUPPORTED_CANVAS_HTML_TAGS` in `mucgpt-core-service/app/config/settings.py`, gespiegelt in `CANVAS_SUPPORTED_HTML_TAGS` in `mucgpt-frontend/src/components/Canvas/canvasHtmlWhitelist.ts`): Die Konfiguration darf nur **einschränken**, niemals erweitern — ein Tag, das das Editor-Schema nicht versteht, kann nicht gerendert, serialisiert oder exportiert werden; ein Verweis darauf lässt den Start des Core-Services fehlschlagen. Die Erweiterung der Whitelist erfordert ein Core- und Frontend-Release.

## Bild-Domänen für Exporte

`allowed_link_domains` (siehe `config.yaml.example`) steuert auch Canvas-Bilder: Hosts auf der Liste laden ihre Bilder ohne Einzelfreigabe, und das Export-Backend holt ihre Bilder beim PDF/Word-Export serverseitig. Bilder anderer Hosts lassen sich nur einbetten, wenn der Browser sie selbst herunterladen darf — das erlauben viele Bild-Hosts nicht — und degradieren im Export zu ihrem `alt (url)`-Text (die Oberfläche weist darauf hin). Fügen Sie die Hosts von Bildern, die einen Export zuverlässig überstehen sollen, zu `allowed_link_domains` hinzu.
