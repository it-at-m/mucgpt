---
title: AG-UI-Streaming
description: Wie der Core-Service AG-UI-Ereignisse für eine Chat-Runde an das Frontend streamt.
---

# AG-UI-Chat-Streaming

Ein Endpunkt: `POST /v1/chat/v2/completions` (hinter dem Gateway: `/api/backend/v1/chat/v2/completions`). Angenommene Anfragen liefern einen SSE-Stream aus AG-UI-Ereignissen; Anfragen, die vor Beginn des Streams abgelehnt werden, liefern eine reguläre HTTP-Fehlermeldung (400/403/404/409/422/500) ohne `RUN_ERROR`-Ereignis.

![AG-UI-Chat-Streaming](../../development/architecture/02-agui-streaming.png)

## Ablauf

1. Das Frontend (`page_helpers.makeApiRequest()` und `MucgptAgUiAgent.runAgent()` aus `@ag-ui/client`) sendet die Laufanfrage über das API-Gateway.
2. `chat_router.ag_ui_chat_endpoint` authentifiziert die Nutzerin bzw. den Nutzer, parst die native AG-UI-Anfrage `RunAgentInput` oder den bisherigen MUCGPT-Anfragetext, validiert Nachrichten und Modell, belegt die Valkey-Laufsperre pro Konversation (409, wenn beschäftigt) und bereitet die Persistenz vor: Eigentumsprüfung, und wenn bereits ein Checkpoint existiert, wird nur die neueste Nachricht gesendet.
3. `init_agent()` setzt Modell, Werkzeuge (lokal + MCP), das Datei-Backend und den Checkpointer zusammen.
4. `MUCGPTAgentExecutor.run_agui_with_streaming()` treibt `graph.astream(...)` an und ordnet Aktualisierungen AG-UI-Ereignissen zu; Langfuse-Tracing umschließt den Lauf.
5. Der `EventEncoder` streamt die Ereignisse als `text/event-stream`; der SSE-Parser von `@ag-ui/client` expandiert `*_CHUNK`-Ereignisse in START/CONTENT/END, und die Chat-Oberfläche rendert Antworttext, Werkzeugschritte, Canvas-Änderungen und Token-Nutzung.

## Von `agent_executor.py` gesendete Ereignisse

| Ereignis                               | Bedeutung                                                                                                                                                             |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RUN_STARTED`                          | Lauf beginnt                                                                                                                                                          |
| `TEXT_MESSAGE_CHUNK`                   | Antwort-Token                                                                                                                                                         |
| `TOOL_CALL_CHUNK` / `TOOL_CALL_RESULT` | Werkzeugschritt; die Live-Aktivitätsbezeichnung ist das Argument `status_message` des Werkzeugs                                                                       |
| `CUSTOM` (Canvas)                      | Live-Änderungen an der Canvas                                                                                                                                         |
| `RUN_FINISHED`                         | Token-Nutzung · Ergebnis einer Unterbrechung, wenn ein Werkzeug auf eine Freigabe wartet                                                                              |
| `STATE_SNAPSHOT` · `MESSAGES_SNAPSHOT` | Best-Effort-Snapshots vor einem unterbrochenen `RUN_FINISHED`; Fehler beim Erstellen der Snapshots werden protokolliert, `RUN_FINISHED` kann trotzdem gesendet werden |
| `RUN_ERROR`                            | Im Block zur Graph-Streaming-Verarbeitung des Executors abgefangene Ausnahme                                                                                          |

Der Vertrag auf Anfrageseite (Anfrageformen, Versionsaushandlung, der Namespace `forwardedProps.mucgpt`, das Vision-Gate) ist im [AG-UI-Chat-Vertrag](./ag-ui-chat.md) dokumentiert; das Persistenzverhalten in der [Konversationspersistenz](./conversation-persistence.md).
