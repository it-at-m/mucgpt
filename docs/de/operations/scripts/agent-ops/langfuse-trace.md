---
title: Langfuse-Trace-Analyse
description: Das Diagnoseskript ausführen, das die zeitliche Abfolge eines einzelnen Langfuse-Traces ausgibt.
---

# Langfuse-Trace-Analyse

Der Core-Service enthält ein Diagnoseskript zur Untersuchung eines einzelnen
Traces: `app/scripts/analyze_langfuse_trace.py`. Es zeigt die zeitliche Abfolge der Observations an, einschließlich Modell, Finish Reason, Werkzeugaufrufen
und einer ausdrücklichen `CONTENT_FILTERED`-Markierung, wenn der Provider eine
Generierung mit `content_filter` oder `content_policy_violation` beendet.

Das Skript ist schreibgeschützt: Es fragt nur die Langfuse-API ab und gibt
einen Bericht aus. Es ändert weder MUCGPT-Daten noch den Trace.

## Skript ausführen

Führen Sie es aus `mucgpt-core-service/` aus:

```bash
uv run python app/scripts/analyze_langfuse_trace.py <trace-id>
```

Standardmäßig nutzt das Skript die alte Langfuse-v3-Trace-API. Wählen Sie für
Langfuse v4 ausdrücklich die unterstützte Observations API v2:

```bash
uv run python app/scripts/analyze_langfuse_trace.py <trace-id> --api-version v4
```

Der v4-Pfad ruft Observations für den Trace in einem begrenzten
Sieben-Tage-Fenster ab und folgt der Cursor-Paginierung. Setzen Sie
`--from-start-time` und `--to-start-time` mit zeitzonenbehafteten
ISO-8601-Zeitstempeln, wenn der Trace außerhalb dieses Fensters liegt.

## Zugangsdaten

Die Zugangsdaten werden aus `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY` und
`LANGFUSE_HOST` gelesen. Wenn diese Variablen nicht bereits in der Shell
gesetzt sind, lädt das Skript standardmäßig `stack/.env`. Mit
`--env-file <path>` wählen Sie eine andere dotenv-Datei.

Was das Tracing aufzeichnet und wie es aktiviert wird, steht unter
[Tracing & Observability](../../observability.md).

## Inhalte prüfen

Der Standardbericht lässt Eingaben und Ausgaben der Observations aus, da diese
Nutzerdaten enthalten können. Prüfen Sie begrenzte Inhalte nur in einer
freigegebenen Umgebung:

```bash
uv run python app/scripts/analyze_langfuse_trace.py <trace-id> --show-content
```

Mit `--max-content-chars <n>` ändern Sie das standardmäßige Inhaltslimit von
500 Zeichen. Die v3-Option bleibt für selbst betriebene v3-Instanzen erhalten;
v4-Bereitstellungen müssen `--api-version v4` verwenden.

## Typische Anwendungsfälle

- Eine Antwort ist mitten im Stream abgebrochen, und Sie müssen bestätigen, ob
  der Provider sie mit einem Stopp durch die Inhaltsrichtlinie beendet hat (siehe
  [Fehlerbehebung](../../troubleshooting.md#chat-und-modellantworten)).
- Ein Lauf zeigt wiederholte Modell-/Werkzeugzyklen, und Sie brauchen die
  vollständige zeitliche Abfolge.
- Ein Werkzeugaufruf wirkt unvollständig oder fehlgeschlagen, und Sie brauchen
  den Finish Reason des Modells.
