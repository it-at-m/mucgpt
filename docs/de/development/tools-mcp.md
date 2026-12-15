---
title: Werkzeuge & MCP
description: Werkzeugquellen, Laden pro Nutzerin oder Nutzer sowie Auswahl und Freigabe von Werkzeugen.
---

# Werkzeuge & MCP

Werkzeuge werden pro Anfrage für die aufrufende Person geladen; das Modell sieht nur die in der Anfrage aktivierten.

![Werkzeuge und MCP](../../development/architecture/04-tools-mcp.png)

## Werkzeugquellen

- **Lokale Werkzeuge** (`LocalTool`-Spezifikation): `brainstorm`, `simplify`, `canvas_write`, `canvas_edit`, `canvas_read`.
- **MCP-Werkzeuge** (`McpLoader`): Metadaten pro Person zwischengespeichert (mit einer verteilten Valkey-Sperre), Verbindung pro Anfrage neu aufgebaut; das Token der Person wird nur weitergegeben, wenn die Quelle `forward_token` aktiviert (Standard: aus). MCP-Server sprechen SSE oder streamable HTTP; der Valkey-Cache-Schlüssel ist `mcp_tools_raw_v3:<user>` mit einer TTL von 12 h (60 s bei Fehlern).
- **Deep-Agents-Built-ins**: `write_todos`, `ls`, `read_file`, `write_file`, `edit_file`, `delete`, `glob`, `grep`, `execute`, `task` — pro Modell über das Harness-Profil aktiviert.

## Auswahl und Freigabe

`ToolCollection.get_tools(user)` kombiniert lokale Werkzeuge (falls konfiguriert) und MCP-Werkzeuge; ein nicht persistierter Chat entfernt Werkzeuge, die eine Freigabe erfordern. Die Werkzeugauswahl im Frontend listet lokale und MCP-Metadaten aus `GET /v1/tools`, und die Chat-Anfrage trägt `enabled_tools`. Wenn `enabled_tools` gesetzt ist, zeigt `ContextMiddleware` dem Modell nur die angefragten Werkzeuge, die übrigen Werkzeuge ihrer Gruppen (Nutzerinnen und Nutzer wählen Gruppen als Ganzes aus), die Canvas-Basiswerkzeuge und die aktivierten Built-ins. Der Chat-Router ordnet ein ausgelassenes `enabled_tools` einer leeren Auswahl zu; wird das Feld weggelassen, werden daher nur die Built-ins und die Canvas-Basiswerkzeuge angeboten. Der ungefilterte `None`-Pfad der Middleware wird von Chat-Anfragen nicht durchlaufen. Werkzeuge mit `require_approval` laufen im Modus `interrupt_on`: Der Lauf pausiert, bis die Nutzerin bzw. der Nutzer freigibt.

Die Konfiguration (MCP-Quellen, Werkzeugaufruf-Budgets) ist in [MCP](../operations/mcp.md) beschrieben; das Muster der Werkzeugspezifikation in der [`agent/tools/README.md`](https://github.com/it-at-m/mucgpt/blob/main/mucgpt-core-service/app/agent/tools/README.md) des Repositorys.
