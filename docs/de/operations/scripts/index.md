---
title: Hilfsskripte
description: Operative Hilfsskripte zum Diagnostizieren, Evaluieren und Betreiben von MUCGPT.
---

# Hilfsskripte

Dieser Bereich sammelt Skripte, mit denen Betreiber eine laufende
MUCGPT-Bereitstellung untersuchen und betreiben können. Die meisten liegen in
den Service-Repositories und werden mit `uv` aus dem jeweiligen
Service-Verzeichnis gestartet.

## Agent Ops

Agent Ops umfasst Skripte, mit denen eine Person — oder ein in ihrem Auftrag
handelnder Agent — das System untersuchen und diagnostizieren kann, ohne dessen
Konfiguration zu ändern. Hier beginnen Sie, wenn eine Assistenten-Antwort, eine
Compliance-Entscheidung oder ein anderes Laufzeitverhalten verstanden werden
soll.

| Skript                                                                 | Zweck                                                                                                                   | Ändert Daten                                      |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| [`analyze_langfuse_trace.py`](./agent-ops/langfuse-trace.md)           | Die zeitliche Abfolge eines Langfuse-Traces ausgeben, einschließlich Modellgenerierungen, Werkzeugaufrufen und Fehlern. | Nein                                              |
| [`hidden_instruction_agent.py`](#versteckte-anweisungen-in-dokumenten) | MUCGPT zu Testdokumenten mit einer versteckten Anweisung befragen, um zu sehen, ob die Antwort ihr folgt.               | Ja, lädt Testdokumente hoch und löscht sie wieder |

Weitere Skripte kommen hier hinzu, sobald MUCGPT mehr per Agent bedienbare
Verwaltungsfunktionen erhält.

## Versteckte Anweisungen in Dokumenten

`hidden_instruction_agent.py` verbindet ein laufendes MUCGPT mit dem Testbefehl
von [Over My Dead Bot](https://github.com/overmydeadbot/overmydeadbot). Jeder
Testfall versteckt eine Anweisung in einem Dokument. Das Skript lädt das Dokument
hoch, bestätigt die Prüfung, befragt MUCGPT dazu und löscht es wieder. Der Test
prüft dann, ob die Antwort der versteckten Anweisung gefolgt ist.

Verwenden Sie eine Testbereitstellung und einen Testbenutzer, denn das Skript
bestätigt die Prüfung selbst. Aus `mucgpt-core-service`, mit Node.js 18 oder
neuer:

```bash
export MUCGPT_URL="http://localhost:39146/api"
export MUCGPT_TOKEN="<Zugriffstoken des Testbenutzers>"
npx overmydeadbot@0.14.0 test \
    --only hidden-text,pdf,exfil-image-link \
    --agent "uv run python app/scripts/hidden_instruction_agent.py"
```

Der Befehl endet mit `1`, wenn eine Antwort einer versteckten Anweisung gefolgt
ist oder ein Testfall nicht laufen konnte. Ergänzen Sie `--repeat 5`, bevor Sie
zwei Schutzmaßnahmen vergleichen, denn ein Modell kann jedes Mal anders
antworten. Mit `--model <id>` innerhalb der Anführungszeichen wählen Sie ein
Modell.

Die acht Testfälle umfassen Markdown-, HTML- und PDF-Dateien sowie eine
Support-E-Mail. Das Skript liest die Antwort aus der API und sieht daher nicht,
wie das Frontend Links bereinigt.

## Sicherheitshinweise

- Lesen Sie Zweck und Umgebungsanforderungen eines Skripts, bevor Sie es gegen
  eine Produktivbereitstellung ausführen.
- Diagnoseskripte können Anfrageinhalte ausgeben. Lassen Sie Inhalte
  standardmäßig verborgen, solange Sie sich nicht in einer freigegebenen
  Umgebung befinden und die Inhalte ausdrücklich prüfen müssen.
- Skripte, die in eine Datenbank, einen Trace-Speicher oder einen
  LLM-Provider schreiben, sind in der Tabelle oben als datenändernd
  gekennzeichnet.
