---
title: MCP
---

# MCP (optional)

Neben statischen Werkzeugen erlaubt MUCGPT die Konfiguration von MCP-Quellen, deren Werkzeuge abgerufen und aufgerufen werden können.

## Quellen

Konfigurieren Sie MCP in `core.config.yaml` im Abschnitt `mcp`:

```yaml
mcp:
    sources:
        "<source_id>":
            url: "http://mcpdoc-server:8088/sse"
            transport: "sse"
    cache_ttl: 43200 # seconds, default: 12h
```

Oder über eine Umgebungsvariable:

```bash
export MUCGPT_CORE_MCP__SOURCES='{"<source_id>": {"url": "...", "transport": "sse"}}'
export MUCGPT_CORE_MCP__CACHE_TTL=43200
```

- `sources`: Map der MCP-Quellkonfigurationen.
    - `<source_id>`: Eindeutige ID einer MCP-Quelle.
        - `url`: URL des MCP-Endpunkts.
        - `transport`: Transportprotokoll (`"sse"` oder `"streamable_http"`), siehe <https://modelcontextprotocol.io/specification/2025-06-18/basic/transports>
        - `group`: Gruppe, unter der die Werkzeuge der Quelle in der Oberfläche erscheinen (Standard: die Quell-ID). Nutzende wählen Werkzeuggruppen aus, nicht einzelne Werkzeuge.
- `cache_ttl`: Time-to-Live der zwischengespeicherten MCP-Werkzeuge in Sekunden (Standard: 12h).
- `force_reload`: Wenn `true`, umgehen die Werkzeug-Ladevorgänge des Agenten den Cache und erkennen die Werkzeuge jedes Mal neu (Standard: `false`). Diese dauerhafte Einstellung löst kein einmaliges Neuladen aus; Änderungen an der Core-Konfiguration erfordern einen Neustart des Core-Service.

Administratoren können Auswahlen unter **Administration → MCP-Werkzeuge** verwalten. Die Seite ermöglicht die Auswahl entdeckter und durch das Deployment erlaubter Werkzeugnamen je konfigurierter Quelle. Gespeicherte, derzeit nicht entdeckte oder durch das Deployment eingeschränkte Namen bleiben sichtbar und können ausdrücklich entfernt werden. Quellen mit `/` in der ID sind schreibgeschützt, da die aktuelle Policy-Route sie nicht zuverlässig adressieren kann. Das Neuladen auf der Seite lädt das Inventar neu, erzwingt aber keine neue MCP-Erkennung. Die Erkennung kann zwischengespeichert und nutzerspezifisch sein; die angezeigten Werkzeuge sind daher nicht zwingend vollständig.

MCP-Werkzeuge werden pro Nutzer ermittelt und für die konfigurierte `cache_ttl` in Redis/Valkey zwischengespeichert. Um die Werkzeugliste sofort für den aktuellen Nutzer zu aktualisieren, rufen Sie den authentifizierten Gateway-Endpunkt `GET /api/backend/v1/tools?force_reload=true` auf (direkte Core-Service-URL: `/api/v1/tools?force_reload=true`). Dadurch wird der Cache dieses Nutzers umgangen und aktualisiert. Der Query-Parameter `force_reload` des Endpunkts ist standardmäßig `false` und unabhängig von der Einstellung `mcp.force_reload`, die die Werkzeug-Ladevorgänge des Agenten steuert. Andernfalls werden serverseitige Änderungen nach Ablauf des Caches sichtbar.

Eine fehlende administrative Richtlinie bedeutet, dass keine zusätzliche administrative Einschränkung gilt; eine ausdrücklich gespeicherte leere Liste verweigert alle Werkzeuge. Admin-Discovery kann nutzerspezifisch und zwischengespeichert sein. Schreibvorgänge ersetzen die vollständige Auswahl für eine Quelle und verwenden „last write wins“; die UI verlangt bei abweichendem zurückgeladenem Stand eine ausdrückliche Entscheidung, bevor ein Entwurf erneut verwendet wird.

Administrative Richtlinien werden bewusst beim Laden der Werkzeuge für eine Anfrage ausgewertet. Änderungen gelten für nachfolgende Anfragen, einschließlich fortgesetzter Agentenläufe, die die aktuelle Richtlinie neu laden. Bereits laufende Anfragen können weiterhin Werkzeuge verwenden, die bei ihrer Initialisierung erlaubt waren; ein sofortiger Widerruf innerhalb einer laufenden Anfrage ist nicht garantiert. Diese bewusste Entscheidung minimiert Implementierungskomplexität und vermeidet einen zusätzlichen Datenbankzugriff für jeden Werkzeugaufruf. Die Funktion ist nicht für einen Notfall-Widerruf bestimmt.

## Authentifizierung

Zugangsdaten werden pro MCP-Quelle konfiguriert:

```yaml
mcp:
    sources:
        knowledge:
            url: "https://mcp.example.org/mcp"
            transport: "streamable_http"
            forward_token: true
            headers:
                X-Client: "mucgpt"
```

- `forward_token`: Gibt an, ob das für die Authentifizierung verwendete OAuth-2.0-JWT-Token an den MCP-Endpunkt weitergeleitet werden soll. Aktivieren Sie dies nur für HTTPS-Endpunkte oder vertrauenswürdige interne Netzwerke — über unverschlüsseltes HTTP kann jeder, der die Verbindung mitliest, das Token erfassen.
- `headers`: Statische Header, die bei jeder Anfrage an diese Quelle gesendet werden. Werte werden als Secrets behandelt; ein `authorization`-Eintrag wird ignoriert — verwenden Sie stattdessen `forward_token`.
- `forward_auth_override`: Ersetzt das weitergeleitete Token durch einen festen Wert. Erfordert `forward_token: true` (Konfigurationen ohne diese Angabe scheitern an der Startvalidierung).

MCP-Zugangsdaten sind als Secret-Typen modelliert, ausgehende Aufrufe materialisieren sie jedoch zur Laufzeit in HTTP-Headern. Der Mechanismus reduziert Lecks in Konfiguration und Logs; er garantiert keine Vertraulichkeit gegenüber Laufzeit-Einblicken (Prozessspeicher, Crash-Dumps, ausführliches HTTP-Logging, TLS-terminierende Proxys). Siehe [Umgang mit MCP-Zugangsdaten](../../development/workflow.md#mcp-credential-handling-security-note).

## Freigabe und Datenklassifizierung

MCP-Werkzeuge können vor der Ausführung eine ausdrückliche Entscheidung der Nutzenden verlangen:

```yaml
mcp:
    sources:
        knowledge:
            url: "https://mcp.example.org/mcp"
            transport: "streamable_http"
            require_approval: true
            data_classification: "internal" # public | internal | confidential
```

- `require_approval` (Standard: `false`): Jeder Aufruf eines Werkzeugs dieser Quelle wartet auf die Freigabe durch die Nutzenden. Die Bestätigung zeigt Werkzeugname, Argumente und die konfigurierte Datenklassifizierung.
- `data_classification` (Standard: `public`): Sensitivitätskennzeichnung in dieser Bestätigung. Sie informiert die Nutzenden; sie blockiert die Ausführung nicht.

Beide Werte und die UI-Gruppe lassen sich pro erkanntem Werkzeug über `overrides` überschreiben:

Jeder Werkzeugname darf in der `overrides`-Liste einer Quelle höchstens einmal
vorkommen. Fassen Sie alle Einstellungen für ein Werkzeug in einem Eintrag
zusammen; derselbe Name kann für eine andere MCP-Quelle verwendet werden.

```yaml
overrides:
    - name: "read_document"
      group: "Dokumente"
      require_approval: false
      data_classification: "public"
```

## Budgets für Toolaufrufe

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

Siehe auch: Die [Einstellungsübersicht](./feature-overview.md) listet alle Betriebseinstellungen und die zuständige Dokumentationsseite auf.
