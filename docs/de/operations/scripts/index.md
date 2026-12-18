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

| Skript                                                       | Zweck                                                                                                                   | Ändert Daten |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- | ------------ |
| [`analyze_langfuse_trace.py`](./agent-ops/langfuse-trace.md) | Die zeitliche Abfolge eines Langfuse-Traces ausgeben, einschließlich Modellgenerierungen, Werkzeugaufrufen und Fehlern. | Nein         |

Weitere Skripte kommen hier hinzu, sobald MUCGPT mehr per Agent bedienbare
Verwaltungsfunktionen erhält.

## Sicherheitshinweise

- Lesen Sie Zweck und Umgebungsanforderungen eines Skripts, bevor Sie es gegen
  eine Produktivbereitstellung ausführen.
- Diagnoseskripte können Anfrageinhalte ausgeben. Lassen Sie Inhalte
  standardmäßig verborgen, solange Sie sich nicht in einer freigegebenen
  Umgebung befinden und die Inhalte ausdrücklich prüfen müssen.
- Skripte, die in eine Datenbank, einen Trace-Speicher oder einen
  LLM-Provider schreiben, sind in der Tabelle oben als datenändernd
  gekennzeichnet.
