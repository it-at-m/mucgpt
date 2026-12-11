---
title: Link-Domain-Allowlist
---

# Link-Domain-Allowlist

Markdown-Links in Chat und Canvas werden gegen eine Domain-Allowlist sanitisiert (Code-Standard: `[]` — kein Link gilt als allowlisted):

```yaml
allowed_link_domains: ["*.muenchen.de"] # code default: []; an empty list leaves no link unsanitized
```

Einträge sind glob-artige Hostmuster: `*` steht für eine beliebige Zeichenfolge, jedes andere Zeichen ist literal. Der Abgleich ist ein vollständiger Match des URL-Hostnamens — Schema, Port, Userinfo oder Pfad der URL fließen nicht in den Match ein. `*.muenchen.de` deckt alle Subdomains der Deployment-Site ab, nicht aber den Apex-Host `muenchen.de` selbst; wird ein Apex-Eintrag benötigt (etwa für andere Deployments), ist er als eigener Eintrag zu listen (`["*.example.org", "example.org"]`). Ein Eintrag ohne `*` ist ein exakter Hostname (`company.de`). Ein `*` muss von mindestens zwei Punkten gefolgt sein, damit das Muster in einer festen Domain endet: ein Suffix-Wildcard wie `*company.de` erreicht unbeabsichtigte Hosts (`evil-company.de`), `srv*.de` matcht beliebige `srv-anything.de`-Hosts und ein abschließender `*` matcht alles — all das scheitert an der Validierung beim Start, ebenso wie nicht-ASCII-Einträge (für IDN Punycode-`xn--`-A-Labels verwenden) sowie Schema, Port, Userinfo, Pfad oder Whitespace in einem Eintrag. Allowlisted Hosts werden als HTTPS-Endpunkte behandelt, sodass ein klickbarer Link, der einen davon als nackten `http://`-Host nennt, zu `https://` aufgewertet wird. Die Liste wird dem Frontend über `/config` bereitgestellt. Links werden als `Beschreibung (url)` dargestellt, wobei der URL-Teil klickbar ist — allowlisted Hosts behalten ihre vollständige URL; jeder andere Link bleibt klickbar, verliert aber Query-String, Fragment und Userinfo (die Kanäle, über die Konversationsdaten an einen Server übertragen werden könnten). Bilder von allowlisted Hosts laden automatisch; jedes andere Bild zeigt einen Platzhalter mit der sanitisierten URL und wird erst geladen, nachdem der Nutzer ihn bestätigt hat. Die Bestätigungen werden pro Konversation in der `chats`-Tabelle gespeichert (`approved_images`/`rejected_images`-Spalten).

Die Bestätigungslisten werden dort durchgesetzt, wo Bilder gerendert werden: Der Browser entscheidet, welche Bilder im Chat angezeigt werden, und bettet bestätigte Bilder als Data-URIs in die Export-Anfrage ein. Der serverseitige Bildabruf beim PDF/DOCX-Export prüft nur `allowed_link_domains` — niemals die konversationsspezifischen Bestätigungen —, damit der Core-Service nie einen vom Nutzer bestätigten beliebigen Host abruft (das würde den Export-Endpunkt zu einem SSRF-Proxy machen). Beim Export lädt der Core-Service Bilder von allowlisted Domains serverseitig herunter (der Browser kann ihre Bytes nicht lesen, weil sie keine CORS-Header senden): nur HTTPS, Redirects werden erneut gegen die Allowlist validiert, 5 MiB Antwortlimit pro Bild, 10 s Timeout und `image/*`-Content-Types sind erforderlich — der Core-Service benötigt daher ausgehenden HTTPS-Zugriff auf diese Hosts. Export-Links tragen nur `http`/`https`/`mailto`-Schemata; alles andere wird serverseitig vor den Konvertern verworfen.

Siehe auch: Die [Einstellungsübersicht](./feature-overview.md) listet alle Betriebseinstellungen und die zuständige Dokumentationsseite auf.
