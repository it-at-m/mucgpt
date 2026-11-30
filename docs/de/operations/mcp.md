---
title: MCP
---

# MCP (optional)

Neben statischen Werkzeugen ermöglicht MUCGPT die Konfiguration von MCP-Quellen, für die MCP-Tools abgerufen und aufgerufen werden können.

Konfigurieren Sie MCP in der `core.config.yaml` im Abschnitt `mcp`:

```yaml
mcp:
    sources:
        "<source_id>":
            url: "http://mcpdoc-server:8088/sse"
            forward_token: true
            transport: "sse"
    cache_ttl: 43200 # seconds, default: 12h
```

Oder über Umgebungsvariablen:

```bash
export MUCGPT_CORE_MCP__SOURCES='{"<source_id>": {"url": "...", "forward_token": true, "transport": "sse"}}'
export MUCGPT_CORE_MCP__CACHE_TTL=43200
```

- `sources`: Map mit den Konfigurationen der MCP-Quellen.
    - `<source_id>`: Eindeutige ID einer MCP-Quelle.
        - `url`: URL des MCP-Endpunkts.
        - `forward_token`: Gibt an, ob das für die Authentifizierung verwendete OAuth-2.0-JWT-Token an den MCP-Endpunkt weitergeleitet werden soll. Aktivieren Sie dies nur für HTTPS-Endpunkte oder vertrauenswürdige interne Netzwerke – über unverschlüsseltes HTTP kann jeder, der die Verbindung mitliest, das Token erfassen.
        - `transport`: Transportprotokoll (`"sse"` oder `"streamable_http"`), siehe <https://modelcontextprotocol.io/specification/2025-06-18/basic/transports>
- `cache_ttl`: Time-to-Live der zwischengespeicherten MCP-Tools in Sekunden (Standard: 12h).

## Budgets für Werkzeugaufrufe

MCP- und lokale Werkzeuge dürfen standardmäßig 10 Aufrufe pro Nutzeranfrage ausführen, einschließlich Fortsetzungen nach Freigaben. Setzen Sie `run_limit` bei einer MCP-Quelle, um diesen Standardwert pro Werkzeug zu ersetzen; Quell-Limits gelten auch für neu entdeckte oder umbenannte Werkzeuge. Ein optionaler `overrides`-Eintrag kann das Quell-Limit für einen exakt ermittelten Werkzeugnamen ersetzen. Explizites `null` bedeutet unbegrenzt:

```yaml
mcp:
    sources:
        knowledge:
            url: "https://mcp.example.org/mcp"
            transport: "streamable_http"
            run_limit: 4
            overrides:
                - name: "read_document"
                  run_limit: 8
                - name: "server_info"
                  run_limit: null
```

Ein weggelassener Override erbt das Quell-Limit; explizites `null` deaktiviert das Limit für dieses Werkzeug. Limits müssen positive Ganzzahlen sein. Das Quell-Budget wird separat auf jedes Werkzeug angewendet, nicht serverweit geteilt. Überschüssige Aufrufe geben einen Werkzeugfehler zurück, damit der Agent mit den verfügbaren Informationen abschließen kann. Die Konfiguration wird sowohl bei MCP-Cache-Treffern als auch bei einer neuen Erkennung angewendet.

Für integrierte Werkzeuge von Deep Agents konfigurieren Sie Limits zusammen mit den aktivierten Werkzeugen in den `deep_agent`-Einstellungen jedes Modells:

```yaml
deep_agent:
    enabled_builtin_tools: ["read_file", "grep"]
    builtin_tool_run_limits:
        read_file: 30
        grep: null
```

Die aktivierten Werkzeuge `read_file` und `grep` erlauben standardmäßig jeweils 20 Aufrufe pro Nutzeranfrage. Teilweise Overrides behalten nicht angegebene Standardwerte bei; explizites `null` deaktiviert ein einzelnes Limit. Andere integrierte Werkzeuge sind unbegrenzt, sofern hier nichts konfiguriert ist.
