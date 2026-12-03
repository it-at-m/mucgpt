---
title: Privacy by Design
---

# Privacy by Design

Datenschutz ist in MUCGPT eine Produkteigenschaft, keine Einstellung, die
nachträglich an den Chat angebaut wird. Ein Deployment definiert einmal, wie
seine Daten geschützt werden; dieselben Regeln gelten dann überall, wo Inhalte
verarbeitet werden — in Chats, Dokumenten, Assistenten, MCP-Integrationen und
den dahinterliegenden Modellen. Nichts muss pro Funktion neu umgesetzt werden.

## Zwei unabhängige Dimensionen

MUCGPT beschreibt Inhalte entlang zweier Dimensionen, die zentral an die eigenen
Datenschutzstandards der Organisation angepasst werden können:

- **Vertraulichkeit** — wie sensibel die Inhalte hinsichtlich ihrer Offenlegung sind.
- **Personenbezug** — ob die Inhalte sich auf eine natürliche Person beziehen.

Sie sind bewusst unabhängig: Ein öffentlicher Bericht kann personenbezogene
Daten enthalten, eine interne Notiz keine. Eine einzelne Sensibilitätsskala kann
beides nicht ausdrücken; die Kombination erlaubt es jeder Oberfläche, das
tatsächlich Relevante zu beschreiben.

## Wo sie wirken

Die Dimensionen sind die gemeinsame Sprache aller Produktteile:

- **Chats** — eine Konversation trägt ihre Datenschutzstufe. Nachrichten,
  Anhänge und Canvas-Inhalte erben sie, damit vertrauliche Inhalte in späteren
  Runden nicht stillschweigend wie öffentliche behandelt werden.
- **Dokumente** — hochgeladene und extrahierte Inhalte werden auf beiden
  Dimensionen beschrieben, bevor sie gespeichert oder weitergegeben werden.
- **Modelle** — Deployments können festlegen, welche Modell-Endpunkte welche
  Stufen verarbeiten dürfen, damit sensible Inhalte kein Modell erreichen, das
  dafür nicht freigegeben ist.
- **MCP-Schnittstellen** — jede MCP-Quelle bzw. jedes Werkzeug deklariert die
  höchste Stufe, die sie erhalten darf. Inhalte darüber benötigen eine
  ausdrückliche Freigabe oder werden nicht gesendet.
- **Assistenten** — ein Assistent definiert den Rahmen, für den er genutzt
  werden darf. Die Wiederverwendung eines geteilten Assistenten erweitert die
  zulässigen Daten nicht stillschweigend.

Da alle diese Stellen dieselben zentral konfigurierten Stufen lesen, driften
Änderungen der organisatorischen Regeln nicht zwischen Funktionen auseinander.

## Zentrale Richtlinien statt lokaler Ausnahmen

Verschiedene Organisationen — und manchmal verschiedene rechtliche Standards
innerhalb einer Organisation — verwenden unterschiedliche Schutzklassen.
MUCGPT schreibt keine davon fest. Deployments konfigurieren ihre eigenen Stufen,
ordnen sie den einzuhaltenden Standards zu, und jede Oberfläche wendet dieselbe
Zuordnung an.

Zentrale Richtlinien regeln auch Veränderungen über die Zeit:

- Stufen können außer Betrieb gesetzt werden, ohne Historie zu löschen:
  bestehende Inhalte bleiben lesbar und behalten ihre ursprüngliche Zuordnung.
- Entfernte oder unbekannte Stufen werden als nicht konfiguriert angezeigt und
  nicht stillschweigend auf eine niedrigere Stufe herabgestuft.
- Titel, Beschreibungen, Icons und Farben können sich ändern, ohne gespeicherte
  Daten zu berühren, weil Stufen über eine stabile Kennung referenziert werden.

## Risiko von Datenabfluss verringern

Das Modell macht Datenflüsse ausdrücklich:

- Inhalte tragen ihre Stufe vom Chat über Werkzeuge bis zum Modell.
- Modelle und MCP-Schnittstellen deklarieren, was sie erhalten dürfen.
- Eine Abweichung erfordert eine ausdrückliche menschliche Entscheidung oder
  wird abgelehnt.
- Fehlende oder außer Betrieb gesetzte Stufen werden nie als "unbedenklich"
  interpretiert.
- Eine zentrale Konfigurationsänderung wirkt überall und vermeidet
  funktionsspezifische Ausnahmen, die leicht übersehen werden.

## Aktueller Stand

Die zentralen Stufen sind heute verfügbar und werden Clients über `GET /config`
bereitgestellt. Die Durchsetzung in Dokumenten, Chats, MCP-Quellen, Modellen und
Assistenten folgt Schritt für Schritt; jede Oberfläche dokumentiert ihr
Verhalten, sobald es verfügbar ist.

Betreiber konfigurieren die Stufen unter [Datenschutzrichtlinien](/de/operations/data-protection-policies).
Der [KI-Governance-Workflow](/de/ai-governance) ergänzt dies um die
Compliance-Prüfung von Assistenten-Prompts.
