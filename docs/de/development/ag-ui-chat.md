---
title: AG-UI-Chat-Vertrag
description: Das Anfrageformat des AG-UI-Chat-Endpunkts, Versionsverhandlung, den forwardedProps.mucgpt-Namensraum, multimodale Eingaben sowie den Übergangs- und Deploy-Ablauf.
---

# AG-UI-Chat-Vertrag (Anfrageseite)

Der Chat-Endpunkt von MUCGPT streamt AG-UI-Ereignisse und akzeptiert – seit
der Einführung des nativen Anfrageformats – **beide** dieser Anfrageformen auf
`POST /api/backend/v1/chat/v2/completions`:

1. **Natives AG-UI `RunAgentInput`** – die Form, die der `HttpAgent` aus
   `@ag-ui/client` nativ erzeugt (messages, `threadId`, `runId`,
   `protocolVersion`, state, context, tools, `forwardedProps`).
2. **Legacy-MUCGPT-Chat-Umschlag** – das `ChatCompletionRequest`-JSON aus der
   Zeit vor AG-UI, das während der Übergangsphase weiterhin akzeptiert wird.

Beide werden auf dasselbe interne Modell normalisiert (`app/api/ag_ui_input.py`),
sodass jede Prüfung auf der Anfrageseite – Modellfähigkeit,
Konversationsbesitz, Bildbindung, Dokumentauswahl – unter beiden Formen
identisch läuft.

## Formunterscheidung

Ein JSON-Body ist genau dann nativ AG-UI, wenn er ein `protocolVersion`-Element
enthält. Die AG-UI-Spezifikation verpflichtet einen Konsumenten, der 1.0
implementiert, die von ihm gesprochene Version an der Run-Eingabe anzugeben;
daher trägt jeder AG-UI-nativ erzeugende Produzent dieses Element, der
Legacy-Umschlag hingegen nie.

## Versionsverhandlung

In-band, gemäß den Verhandlungsregeln der Spezifikation:

- Der Konsument (Frontend) deklariert seine Version in
  `RunAgentInput.protocolVersion`.
- Der Produzent (Core-Service) deklariert seine eigene Version in
  `RUN_STARTED.protocolVersion` – seine eigene, niemals ein Echo der
  Eingabeversion.
- Eine fremde Hauptversionslinie wird mit HTTP 400 abgelehnt, bevor der Run
  startet (es existiert kein Stream). Eine neuere Nebenversion der Linie `1.*`
  wird bedient; nicht erkannte Ergänzungen werden mit einer Warnung entfernt
  (Ergänzungen sind unbedenklich).
- Der angeforderte Run gibt die `runId` der Eingabe in `RUN_STARTED` und
  `RUN_FINISHED` zurück; eine Legacy-Anfrage (die keine `runId` deklariert)
  erhält pro Run eine neue UUID.

## Der Namensraum `forwardedProps.mucgpt`

Alles MUCGPT-Spezifische läuft in `forwardedProps` unter dem Schlüssel `mucgpt`
(anwendungsspezifischer Kanal, der von Vermittlern unverändert durchgereicht
wird). Der Server entfernt unbekannte Elemente dieses Namensraums mit einer
Warnung.

| Element         | Typ                      | Bedeutung                                                                                                                                                                     |
| --------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `model`         | `string?`                | Modell-ID; die Registry-Auflösung erfolgt serverseitig                                                                                                                        |
| `creativity`    | `"low"/"medium"/"high"?` | Wird über die Modellkonfiguration auf eine Temperatur abgebildet                                                                                                              |
| `enabled_tools` | `string[]?`              | Für diesen Run aktivierte Werkzeug-IDs                                                                                                                                        |
| `assistant_id`  | `string?`                | Zu verwendende Assistentenkonfiguration                                                                                                                                       |
| `persist`       | `boolean?`               | `false` führt den Run zustandslos aus (Assistentenvorschauen); Standard ist `true`                                                                                            |
| `data_sources`  | `ChatDataSource[]?`      | Inline-Dokumentinhalt (Titel/Inhalt/Metadaten)                                                                                                                                |
| `canvas`        | `CanvasState?`           | Client-seitiger Canvas-Dokumentzustand                                                                                                                                        |
| `document_ids`  | `string[]?`              | Bibliotheksdokumente zum Anhängen; **weggelassen** bedeutet „keine Dokumentfunktion“, eine **ausdrücklich leere Liste** bedeutet „alle zuvor ausgewählten Dokumente abwählen“ |
| `language`      | `string?`                | Die Oberflächensprache der nutzenden Person; der Agent antwortet standardmäßig in ihr, andernfalls in der Sprache, in der die Person schreibt                                 |

`messages` trägt die Konversation: Der System-Prompt ist die führende
`SystemMessage`, gefolgt von abwechselnden `UserMessage`/`AssistantMessage`-Runden,
jede mit einer stabilen, eindeutigen `id` (vom Schema vorgeschrieben).

Senden Sie den aktuellen System-Prompt mit jeder Anfrage, auch bei persistierten
Konversationen. Er wird pro Anfrage angewendet und nie im Checkpoint gespeichert,
sodass ein geänderter Assistenten- oder eigener Prompt ab der nächsten Runde
wirksam wird.

## Multimodale Eingaben und die Vision-Prüfung

`UserMessage.content` darf multimodale Inhaltsteile enthalten. Der Server
löst sie wie folgt auf:

- `TextPart`s werden in ihrer Reihenfolge aneinandergehängt.
- Ein `ImagePart` mit der Inline-Quelle **`data`** wird in einen
  OpenAI-konformen `image_url`-Data-URL-Block umgewandelt und gelangt zum
  Modell – jedoch nur, wenn `model_info.supports_vision` des Modells auf
  **`true`** konfiguriert ist.

**Bewusste Abweichung von der AG-UI-Spezifikation.** Die Spezifikation besagt,
dass ein Produzent angesichts eines unbrauchbaren Teils (ein Bild für ein Modell
ohne Vision-Unterstützung) _den Run nicht abbrechen darf_ – er soll den Teil
überspringen und fortfahren. MUCGPT lehnt den Run stattdessen fail-closed mit
HTTP 400 ab. Die Ablehnung ist eine datenschutzpolitische Entscheidung, die vor
dem Start des Runs getroffen wird, keine Herabstufung der Fähigkeit, und das
stille Verwerfen von Nutzerinhalten wäre schlechter als die Ablehnung. Hier
ausdrücklich als bewusste Ausnahme dokumentiert.

- `url`-Quellen werden abgelehnt (fail closed): Es gibt noch keinen
  authentifizierten Endpunkt für Bildinhalte (der Bild-Upload wird in #1398
  verfolgt), und das serverseitige Abrufen beliebiger URLs birgt ein SSRF-Risiko.
  Sobald #1398 seinen Inhaltsendpunkt liefert, kann dieser Zweig ohne Änderung
  am Vertrag aktiviert werden.
- `file`-Quellen (Provider-Handles) werden mit einer Warnung übersprungen, wie
  es die Spezifikation für ein Handle vorsieht, das der Produzent nicht auflösen
  kann.
- Andere Medientypen (Audio-/Video-/Dokumentteile) werden mit einem klaren 400
  abgelehnt, bis eine Zuordnung existiert.

## Grundlagen für Interrupt / Resume

Der Endpunkt trägt den AG-UI-Interrupt-Vertrag bereits durchgängig, ruhend,
bis ein Werkzeug `interrupt()` von LangGraph aufruft (Genehmigung pro Werkzeug:
#1093, Websearch-Bestätigung: #1085):

- Ein Run, der in einem Interrupt endet, sendet `STATE_SNAPSHOT`,
  `MESSAGES_SNAPSHOT` und `RUN_FINISHED` mit
  `outcome: { type: "interrupt", interrupts: [...] }` (gebunden über
  `toolCallId`, mit dem `responseSchema`).
- Die `resume[]`-Einträge des nächsten Runs werden auf einen LangGraph-
  `Command(resume=…)` abgebildet, der über die Interrupt-ID zugeordnet wird.

## Übergang und Deploy-Reihenfolge

Core und Frontend werden **unabhängig** deployt; die Release-Reihenfolge für
diese Änderung ist **zuerst Core, dann Frontend**:

- _Altes Frontend → neuer Core_: funktioniert – der Legacy-Umschlag wird
  weiterhin akzeptiert, und das neue `RUN_STARTED.protocolVersion` ist für den
  alten Client additiv.
- _Neues Frontend → alter Core_: funktioniert für den Chat **nicht** (der
  Legacy-Umschlag ist keine ältere AG-UI-Version, daher greift die
  Protokollversions-Obergrenze des Clients nicht). Die native Anfrage wird vom
  alten Parser abgelehnt. Bei durchgängig verdrahtetem `language` verliert ein
  gemischter Zustand zusätzlich die Sprachvorgabe (der alte Core ignoriert
  unbekannte `forwardedProps` – eine sanfte Herabstufung, kein Fehler).

### Den Legacy-Umschlag zurückziehen

Der Legacy-Parserpfad wird in einer späteren harten Umstellung entfernt
(gleiches Vorgehen wie bei der AG-UI-Pflichtumstellung im Frontend, PR #1446):
Löschen Sie den Legacy-Zweig von `_parse_chat_request` und die nur dem Umschlag
dienenden Felder des internen Anfragemodells (`temperature`, `max_tokens`,
`stream`) und behalten Sie die internen Felder, die beiden Formen dienen.
Keine Frontend-Abstimmung ist nötig, sobald kein freigegebenes Frontend mehr
den Umschlag sendet.

## Konfiguration: `supports_vision`

`models[].model_info.supports_vision` (Standard `false`) legt fest, ob das
Modell Bildeingaben verarbeiten kann. Nur dann werden Inline-Bildteile gebunden;
andernfalls lehnt die Vision-Prüfung den Run vor seinem Start ab.
