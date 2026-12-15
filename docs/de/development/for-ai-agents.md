---
title: Für KI-Agenten
description: Wie KI-Coding-Agenten die MUCGPT-Dokumentation und die Repository-Konventionen nutzen.
---

# Für KI-Agenten

Diese Seite ist der Einstiegspunkt für KI-Coding-Agenten und für Personen, die
maschinenlesbare Dokumentation pflegen.

## Verbindliche Quellen

- Die `AGENTS.md` im Wurzelverzeichnis ist die verbindliche Übersicht über
  Repository-Layout, Konfigurationsmodell, Service-Architektur, Testbesonderheiten
  und Konventionen. Lesen Sie sie vor Codeänderungen; ihr Inhalt wird nicht in
  separate Dokumentationsseiten kopiert.
- `mucgpt-frontend/AGENTS.md` und `DESIGN.md` sind maßgeblich für
  Frontend-Architektur, Styling, Barrierefreiheit und Design-Tokens.
- `mucgpt-core-service/app/agent/tools/README.md` ist maßgeblich für den Umgang
  mit Werkzeugen.
- Commit-Nachrichten nutzen Gitmoji; Branches heißen `feat/...` und Pull
  Requests zielen auf `main`.

## Dokumentationsübersicht

- `/product/` — Produktfunktionen, Integrationen, Datenschutzkonzepte,
  Governance-Überblick, Architekturüberblick, Roadmap.
- `/operations/` — sicherer Betrieb, Konfiguration, Bereitstellung, Identität,
  Modelle, Konnektoren, Funktionskonfiguration, Governance-Details,
  Hilfsskripte.
- `/development/` — Laufzeit, Verträge, Persistenz, virtuelles Dateisystem,
  Dokumentenablauf, Canvas, Erweiterungsanleitungen, Code-Übersicht.

Übersichtsseiten verlinken auf die maßgebliche Seite, statt Details zu
duplizieren. Wenn Sie Verhalten ändern, aktualisieren Sie zuerst die maßgebliche
Seite und danach alle Zusammenfassungen, die sonst falsch würden.

## Maschinenlesbare Ausgabe

Der Build der Dokumentation erzeugt über `vitepress-plugin-llms` `llms.txt` und
`llms-full.txt` im Website-Output sowie Markdown-Fassungen der Seiten. Jede
Seite sollte Frontmatter mit `title` und einer einzeiligen `description` tragen,
damit die erzeugten Zusammenfassungen nützlich sind. Technische Detailseiten
sollten exakte Quellpfade und Symbolnamen nennen, damit ein Agent direkt in die
Implementierung wechseln kann. Diagramme sollten Textschritte oder Tabellen an
ihrer Seite haben, wo sie Informationen tragen, die nicht im Fließtext stehen.

## Mit der Dokumentation arbeiten

Führen Sie in `docs/` `npm run check:docs` aus — es baut VitePress und prüft
interne Links, Anker, die deutsche/englische Locale-Parität sowie die Pflichtfelder
`title` und `description` im Frontmatter. Neue Seiten
brauchen ein deutsches Gegenstück mit identischer Überschriftenstruktur.
Bearbeiten Sie nicht die generierten Ordner `docs/.vitepress/dist` oder
`docs/.vitepress/cache` und nicht `docs/node_modules`.

Für Codeänderungen führen Sie die relevanten Prüfungen innerhalb des jeweiligen
Service aus:

```bash
# Python service
uv run pytest
uv run ruff check
uv run ty check

# Frontend
npm run lint
npm run test
```

## Wo es weitergeht

- Neu im Code? Beginnen Sie mit der [Code-Übersicht](./code-map.md).
- Werkzeuge, Provider oder Einstellungen erweitern:
  [MUCGPT erweitern](./extending.md).
- Ein bestimmtes Teilsystem verstehen: Siehe die Detailseiten in der
  [Entwicklungsübersicht](./index.md).
