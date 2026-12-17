---
title: Canvas
description: Wie Agentenwerkzeuge, Serverpersistenz, Prüfablauf und Versionen für die kollaborative Canvas zusammenwirken.
---

# Canvas

Die Canvas ist ein Rich-Text-Dokument, das an eine Konversation gebunden ist.
Nutzende bearbeiten es im Frontend, und der Agent liest und ändert es über
eigene Werkzeuge. Jede Agentenänderung an bestehendem Inhalt ist prüfbar und
behält Versionen vor und nach der Änderung.

## Agent-Seite

Die Canvas-Werkzeuge sind lokale Werkzeuge in
`mucgpt-core-service/app/agent/tools/canvas.py`:

- `canvas_read` liefert das Dokument oder einen Ausschnitt rund um Cursor bzw.
  markierte Passage. Es meldet außerdem die aktuelle Auswahl. Canvas-Inhalte
  werden in der Werkzeugbeschreibung als nicht vertrauenswürdige Nutzerdaten
  behandelt.
- `canvas_write` ersetzt das gesamte Dokument. Es ist für ausdrückliche
  Komplettumschreibungen gedacht und lehnt Inhalte über der konfigurierten
  Inhaltsgrenze ab.
- `canvas_edit` ersetzt einen exakten `old_text`-Treffer durch `new_text` und
  wird für kleinere Änderungen gegenüber einer Komplettumschreibung bevorzugt.
- Alle Canvas-Chunks werden unter dem einen Stream-Namen `Canvas` gestreamt,
  damit Aktivitätszeitleiste und Frontend-Darstellung einheitlich bleiben. Die
  Werkzeuggruppe heißt in der Werkzeugauswahl `Canvas`.

Der Canvas-Inhalt ist Teil des Graph-Zustands und wird den Werkzeugen über
`InjectedState("canvas")` zugeführt. Die Werkzeugergebnisse gelangen nur über
`canvas_read` in den Modellkontext. Eine Bearbeitung ersetzt frühere
Leseergebnisse nicht; erst der nächste erfolgreiche Aufruf von `canvas_read`
ersetzt die vorherigen Leseergebnisse im Kontext.

## Persistenz

Inhalte der Canvas werden mit der Konversation gespeichert:

- Autosave nutzt `PUT /v1/conversations/{conversation_id}/canvas`.
- Lesen nutzt `GET /v1/conversations/{conversation_id}/canvas`.
- Versionen und Prüfverlauf werden über die Revisionsrouten in
  `app/api/routers/chat_router.py` und `app/database/canvas_repo.py` verwaltet.
- Eine persistierte Chat-Runde trägt den Canvas-Zustand mit; eine abgeschnittene
  Canvas (Editor-Inhalt jenseits der Persistenzgrenze) wird nicht als
  Teil-Dokument gespeichert.
- Canvas-Schreibvorgänge werden zusammen mit den Eigentumsprüfungen der
  Konversation gespeichert; das Löschen einer Konversation entfernt auch ihre
  Canvas-Zeilen kaskadierend.

Die konfigurierten Grenzen und die HTML-Whitelist stehen in
[Canvas-Konfiguration](../operations/canvas-whitelist.md). Der Core validiert
die Allowlist beim Start und stellt sie dem Frontend über `/config` bereit.

## Frontend-Seite

Editor-, Prüf- und Versionsoberfläche liegen in
`mucgpt-frontend/src/components/Canvas/`:

- `CanvasEditor.tsx` — Editor-Oberfläche; sie sperrt während der Arbeit des
  Agenten und rendert Agentenänderungen direkt im Dokument.
- `canvasDiff.ts`, `canvasDiffReview.ts` — berechnen
  und rendern geänderte Passagen mit Annehmen/Ablehnen-Aktionen.
- `CanvasVersionsDrawer.tsx`, `canvasDiffMarkup.ts` — manueller und
  automatischer Versionsverlauf, Diff-Anzeige und nicht-destruktive
  Wiederherstellung.
- `canvasLimits.ts`, `canvasTextLimit.ts` — erzwingen Warn- und harte
  Inhaltsgrenzen.
- `canvasLinkPolicy.ts`, `canvasLinkNeutralization.ts`, `canvasImage.tsx` —
  bereinigen Links, wenden die Domain-Allowlist an und behandeln Bildfreigaben
  sowie Exporte.
- `canvasDraft.ts` — browserlokaler Entwurf für Text, der vor einem Chat
  eingegeben wird.

Agentenänderungen an bestehendem Inhalt werden zur Prüfung angezeigt; nicht
geprüfte Änderungen werden beim nächsten Schreibvorgang des Agenten automatisch
angenommen. Auch beim Absenden einer weiteren Chatnachricht werden alle
ausstehenden Änderungen angenommen – selbst wenn der Agent die Canvas in diesem
Durchlauf nicht ändert. Ein Agentenschreibvorgang in eine leere Canvas wird
direkt übernommen. Jede Agentenänderung an bestehendem Inhalt behält den Zustand
vor und nach der Änderung, und auch manuelle Wiederherstellungen werden als
Versionen gespeichert.

## Durch das Dokument navigieren

Die Canvas ist durch zwei Zeichengrenzen begrenzt (siehe
[Canvas-Konfiguration](../operations/canvas-whitelist.md#inhaltsgrenzen)):

- `canvas_content_max_chars` begrenzt persistierte Inhalte und die
  Agenteninteraktion.
- `canvas_editor_max_chars` begrenzt die Editor-Eingabe und kürzt längere
  Einfügevorgänge.

Oberhalb von 95 % der Inhaltsgrenze warnt der Editor und graut den Überlauf aus.
Ein vollständiges `canvas_read` liefert höchstens die ersten 95 % der
Inhaltsgrenze; ein gezieltes Lesen rund um den Cursor kann in den ausgegrauten
Bereich reichen, solange das Dokument innerhalb der Inhaltsgrenze bleibt.
Überschreitet das Dokument die Grenze, verweigern die Canvas-Werkzeuge die
Arbeit an der Teil-Anfrage und das Dokument wird nicht mit der Konversation
gespeichert.

## Verwandte Seiten

- [AG-UI-Streaming](../../development/ag-ui-streaming.md) — wie Werkzeug- und Canvas-Chunks das
  Frontend erreichen.
- [Virtuelles Dateisystem](../../development/virtual-file-system.md) — die andere für den Agenten
  sichtbare Dateioberfläche (`/documents/`).
- [Canvas-Konfiguration](../operations/canvas-whitelist.md) — HTML-Whitelist,
  Grenzen und Exporte.
