---
title: Dokumente
---

# Dokumente

Upload von Dokumenten, Dokumentenparsen, die verpflichtende Prüfung durch die
besitzende Person, Guardrails für sensible Inhalte sowie das virtuelle
Dateisystem, über das der Agent ausgewählte Dokumente erhält.

## Konfiguration des Dokumentenparsens (YAML)

Der Core-Service kann mit einem optionalen Parser Text und Struktur aus hochgeladenen Dokumenten extrahieren. Konfigurieren Sie den Dokumentenparser in `core.config.yaml`. Standardmäßig ist das Dokumentenparsen deaktiviert (`parser_backend: "none"`).

Derzeit ist Xberg das einzige unterstützte Parser-Backend. Setzen Sie zum Aktivieren das Parser-Backend auf `"xberg"` und konfigurieren Sie URL und Timeout:

```yaml
parser_backend: "xberg" # Default is "none"
xberg_url: "http://xberg-full:8000"
xberg_timeout: 120.0
```

Bedeutung:

- `parser_backend`: Legt den verwendeten Parser fest (`none` zum Deaktivieren oder `xberg`).
- `xberg_url`: Verweist auf Ihren Xberg-Parsing-Dienst.
- `xberg_timeout`: HTTP-Inaktivitäts-Timeout für eine Parseranfrage in Sekunden.
- `parse_timeout`: Frist für eine einzelne `/v1/parse`-Anfrage (Standard: 180 Sekunden); ein später eintreffendes Ergebnis wird verworfen. Uploads in der Dokumentenbibliothek werden stattdessen durch `documents.ingestion_timeout` begrenzt. Die Antwort wird in einem Worker-Thread dekodiert, der nicht unterbrochen werden kann. Daher kann die Anfrage auch nach Ablauf der Frist noch laufen; die Antwortgrößenbegrenzung begrenzt den Arbeitsumfang, nicht die Laufzeit. Eine Parserantwort über `documents.parser_response_max_bytes` führt zu HTTP 502.

## Fristen für Dokumentoperationen

Die Einstellungen unter `documents` begrenzen das Einlesen und Löschen von Dokumenten in der Dokumentenbibliothek jeweils mit einer Frist pro Vorgang:

- `ingestion_timeout` umfasst den gesamten Upload: Größenprüfung, Sperrerwerb, Reservierung im Katalog, Parsen und Scannen, Speicherung und Veröffentlichung. Der Standardwert beträgt 300 Sekunden. Bemessen Sie ihn anhand beobachteter Uploadzeiten mit ausreichendem Puffer.
- `deletion_timeout` umfasst Eigentumsprüfungen, Sperrerwerb, Katalogänderungen und das Entfernen aller Dokumentdatensätze aus dem Speicher. Der Standardwert beträgt 90 Sekunden.
- `review_timeout` umfasst jeden Prüfvorgang, der ein Dokument ändert oder dessen Prüfung startet, ab dem Sperrerwerb. So kann ein hängender Vorgang keine der wenigen Sperrverbindungen dauerhaft belegen. Der Standardwert beträgt 90 Sekunden.
- `cleanup_timeout` begrenzt Ausgleichsmaßnahmen nach jedem Fehler, sobald der Upload reserviert wurde. Dazu zählen auch eine abgelaufene Uploadfrist, Parser- oder Speicherfehler und ein Abbruch durch den Aufrufer. Diese Frist kommt zu `ingestion_timeout` hinzu und ist nicht darin enthalten; sie kann daher auch die Antwortzeit verlängern. Der Standardwert beträgt 60 Sekunden.
- `parser_response_max_bytes` begrenzt die von Xberg gelesene Antwortgröße. `xberg_timeout` ist ein HTTP-Inaktivitäts-Timeout. `ingestion_timeout` begrenzt jede Uploadphase, die Antwort kann dennoch länger dauern: etwa durch einen nicht unterbrechbaren Parser-Thread, eine stockende Datenbank beim Abschluss oder das separate Zeitbudget für Ausgleichsmaßnahmen.

Das Schreiben eines Dokumentinhalts und die Prüfung seines Katalogstatus laufen in derselben PostgreSQL-Transaktion. Das Beziehen einer Verbindung aus dem Pool einschließlich Verbindungsprüfung ist durch die verbleibende Zeit begrenzt. Nach dem Ausleihen der Verbindung begrenzt der Writer den Schreibvorgang auf den kleineren Wert aus `ingestion_timeout` und dem verbleibenden Zeitbudget. Der Schreib-Task bricht sich dann selbst ab, damit ein Stillstand zwischen Anweisungen nicht über die Frist hinausläuft; zusätzlich gilt für jede Anweisung ein serverseitiges Limit. Bei einem Abbruch wird die Transaktion zurückgerollt und die Katalogzeilensperre freigegeben. Ein vom Server verzögerter Commit-Abschluss ist durch keine dieser beiden Fristen abgedeckt. Kann ein Writer nicht abgebrochen werden, bleibt seine Katalogzeile bis zur Abstimmung bestehen. Löschen und Wiederherstellung werden mit diesem Schreibvorgang serialisiert: Sie können die Zeile nicht entfernen, solange ein Schreibvorgang aktiv ist, der die Prüfung bereits bestanden hat. Ein späterer Schreibvorgang wird abgewiesen, sobald die Zeile nicht mehr den Status `processing` hat. Die Prüfschritte nutzen dieselbe Absicherung: Ein Schreibvorgang aus einer abgelaufenen Anfrage kann Text, der seitdem bearbeitet oder freigegeben wurde, nicht ersetzen. Nach einem Timeout kann die verborgene Zeile den Status `processing` oder `deleting` behalten; beide Zustände belegen bis zum erfolgreichen Aufräumen weiterhin einen Platz.

Halten Sie Proxy- und Ingress-Timeouts deutlich über `ingestion_timeout + cleanup_timeout`, damit die Clientverbindung während des begrenzten Aufräumens möglichst bestehen bleibt. Ein Zeitpuffer verringert lediglich das Risiko: Ein nicht unterbrechbarer Parserlauf oder eine nicht erreichbare Datenbank kann die Antwort über jede konfigurierte Frist hinaus verzögern. Der Service kann nicht garantieren, dass ein Proxy die Verbindung offen hält. Die Fristen verwerfen verspätete Ergebnisse und begrenzen serverseitige Arbeit; sie garantieren keine maximale Antwortzeit. Die dedizierte PostgreSQL-Verbindung für Advisory Locks und ihre Abfrage haben jeweils ein festes Timeout von 10 Sekunden.

## Automatische Wiederherstellung veralteter Dokumentzeilen

Jede Dokumentzeile belegt einen von zehn Plätzen in der Bibliothek, auch wenn sie den Status `processing` oder `deleting` hat. Beim Aufräumen wird ein Platz daher erst freigegeben, wenn der gespeicherte Text entfernt wurde. Ist der Dokumentenspeicher nicht verfügbar, bleibt die Zeile bestehen und Upload oder Löschung schlagen fehl. Ohne Wiederherstellung würde die Person auch nach Verfügbarkeit des Speichers am Limit bleiben.

Der Core-Service sucht regelmäßig nach solchen Zeilen und schließt ihre Verarbeitung ab:

- `recovery_enabled` (Standard: `true`) aktiviert oder deaktiviert den Hintergrundlauf.
- `recovery_interval_seconds` (Standard: 300) legt den Abstand zwischen den Durchläufen fest.
- `recovery_stale_after_seconds` (Standard: 900) bestimmt, wie alt eine Zeile sein muss, bevor sie bearbeitet werden darf. Der Wert sollte über `cleanup_timeout` liegen, damit ein noch ausstehender Speichervorgang nicht mit der Wiederherstellung konkurriert.
- `recovery_batch_size` (Standard: 50) begrenzt, wie viele Zeilen ein Durchlauf untersucht.

Ein Durchlauf übernimmt eine Zeile erst nach Erwerb ihrer dokumentbezogenen Advisory Lock. Eine Zeile mit Status `processing` lässt er außerdem unangetastet, bis `ingestion_timeout` abgelaufen ist, weil Uploads ohne diese Sperre parsen. Ein laufender Upload oder eine laufende Löschung wird dadurch nicht unterbrochen; eine belegte Zeile wird übersprungen und später erneut versucht. Jede Zeile wird innerhalb von `deletion_timeout` bereinigt. So gibt eine stockende Löschung im Speicher die Sperre frei, statt den restlichen Durchlauf zu blockieren. Veraltete Zeilen mit Status `processing` werden zuerst auf `deleting` gesetzt und anschließend wie ein fehlgeschlagener Upload bereinigt. Die Katalogzeilensperre schützt außerdem vor einem Schreibvorgang, der seine Advisory Lock bereits überlebt hat. Die Wiederherstellung löscht nur Schlüssel, die zum jeweiligen Dokument gehören; fehlerhafte oder fremde Schlüssel werden protokolliert und nicht verändert. Plätze werden erst freigegeben, wenn alle bekannten Inhalte erfolgreich gelöscht wurden. Ein anhaltender Speicherfehler lässt die Zeile bestehen; der nächste Versuch erfolgt in einem späteren Durchlauf.

Das Zeitfenster der Durchläufe rotiert: Pro Durchlauf werden höchstens `recovery_batch_size` Zeilen untersucht, aber der Startpunkt verschiebt sich. Die Menge der berechtigten Zeilen wird zu Beginn jedes Durchlaufs festgelegt. So können neu veraltete Zeilen Wiederholungsversuche für ältere, belegte oder fehlerhafte Zeilen nicht dauerhaft verdrängen. Eine Zeile, deren Bereinigung immer wieder fehlschlägt, kann den gesamten Stapel nicht dauerhaft belegen und neuere veraltete Zeilen aushungern.

Ein Durchlauf protokolliert eine Zusammenfassung, wenn er Zeilen untersucht hat. Fehler für einzelne Zeilen enthalten die Dokument-ID und die Ausnahme. Für die Wiederherstellung wird kein Parser benötigt; sie funktioniert daher auch mit `parser_backend: "none"`.

## Größe der PostgreSQL-Pools und Diagnose

Der Core-Service betreibt einen Prozess pro Container und hält die folgenden
PostgreSQL-Ressourcen. Sie werden alle unter `db` konfiguriert. Jeder Pool und
jede Engine hat einen eigenen Größenabschnitt, sodass Lastspitzen pro
Komponente begrenzt werden können:

| Ressource                                | Verbindungen                                                                                    | `application_name`      |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------- |
| Pool für Gesprächsspeicherung            | `db.conversation_pool.min_size` … `max_size` (Fallback `pool_min_size`/`pool_max_size`, 4 … 20) | `mucgpt-conversations`  |
| Dokumentenspeicher-Pool                  | `db.document_pool.min_size` … `max_size` (Fallback `pool_min_size`/`pool_max_size`, 4 … 20)     | `mucgpt-document-store` |
| Chats-/Canvas-Engine (SQLAlchemy)        | `db.chats_engine.pool_size` + `max_overflow` (5 + 5)                                            | `mucgpt-chats`          |
| Dokumentkatalog-Engine (SQLAlchemy)      | `db.catalog_engine.pool_size` + `max_overflow` (2 + 2)                                          | `mucgpt-catalog`        |
| Verbindungen für Dokument-Advisory-Locks | höchstens `db.document_lock_max_size` (3), bei Bedarf geöffnet                                  | `mucgpt-document-lock`  |

Jeder psycopg-Pool kann `min_size`, `max_size`, `max_idle` (Sekunden, nach
denen eine ungenutzte Verbindung jenseits von `min_size` geschlossen wird) und
`max_waiting` (wie viele Anfragen auf eine Verbindung warten dürfen)
überschreiben; nicht gesetzte Schlüssel fallen auf die gemeinsamen
`db.pool_*`-Einstellungen zurück. Die beiden SQLAlchemy-Engines nehmen
`pool_size` (nach der Nutzung offengehaltene Verbindungen) und `max_overflow`
(zusätzliche Bedarfsverbindungen, die nach der Nutzung geschlossen werden).

Diese Einstellungen begrenzen, wie lange ein Dokumentvorgang auf eine PostgreSQL-Verbindung wartet:

- `db.pool_timeout` (Standard: 30) legt fest, wie lange ein Vorgang auf eine Poolverbindung wartet, bevor er fehlschlägt. Ein kleinerer Wert führt schneller zum Fehler, sollte aber nicht unter der Zeit liegen, die eine gesunde Datenbank zum Bereitstellen einer Verbindung benötigt.
- `db.document_lock_max_size` (Standard: 3) begrenzt die Verbindungen für Advisory Locks pro Replika. Ein Upload braucht eine solche Verbindung nur beim Speichern des geparsten Textes, nicht beim Parsen. Die Einstellung begrenzt daher nicht, wie viele Uploads gleichzeitig laufen. Weitere Dokumentvorgänge warten bis zu `db.pool_timeout`. Ein fertig geparster Upload wartet bis zu seinem `documents.ingestion_timeout`, damit sein Text nicht vorzeitig verworfen wird.
- `db.connect_timeout` (Standard: 10) begrenzt einen Verbindungsversuch, damit ein Pool-Worker nicht unbegrenzt hängen bleibt und den Pool unbemerkt verkleinert.
- `db.statement_timeout` (Standard: 60) begrenzt einzelne Katalog- oder Gesprächsanweisungen. Dadurch können Sperrwartezeiten oder langsame Abfragen den Pool nicht unbegrenzt belegen. Der Timeout umfasst nicht den Abschluss einer Transaktion: Aufgeschobene Constraints werden beim `COMMIT` außerhalb des Anweisungslimits ausgeführt, und SQLAlchemy wartet auf den Abschluss der Transaktion, selbst wenn die Anfrage abgebrochen wurde. Eine beim Abschluss stockende Datenbank kann die Antwort daher über ihre Frist hinaus verzögern; bei einem getrennten Kommunikationspartner helfen nur Keepalives.
- `pool_max_size` (Standard: 20) und `pool_min_size` (Standard: 4) sind die
  gemeinsamen Fallbacks für beide psycopg-Pools; ein `min_size` über dem
  zugehörigen `max_size` wird beim Laden der Einstellungen abgewiesen. Die
  Gesamtkapazität gilt pro Replikat. Halten Sie die Summe über alle Pools,
  Engines und nicht gepoolten Sperrverbindungen hinweg unter `max_connections`
  des Servers.

Die Dokumentenspeicher- und Gesprächspools verwenden TCP-Keepalives (`keepalives_idle` 60 s, `keepalives_interval` 10 s, `keepalives_count` 6). Verbindungen zu nicht mehr erreichbaren Gegenstellen schlagen dadurch nach etwa zwei Minuten fehl, statt eine Poolverbindung und ihre Transaktion unbegrenzt zu belegen. Ein serverseitiges Anweisungstimeout kann nicht greifen, wenn die Verbindung selbst ausgefallen ist.

Kann ein Pool oder eine Engine innerhalb ihres Timeouts keine Verbindung
ausgeben, antwortet der Core-Service mit `429` und einem `Retry-After`-Header.
Eine Anweisung, die über das Anweisungslimit hinaus auf einer Sperre wartete,
wird ebenso gemeldet. Der Dokumentenspeicher-Pool protokolliert im Fehlerfall
zusätzlich seine Zähler (`pool_size`, `pool_available`, `requests_waiting`,
`requests_errors` usw.). Der Status ist bewusst 4xx: Gateways der RefArch-Familie
schreiben 5xx-Antworten des Backends in ein generisches 400/500 um, was das
Auslastungssignal vor den Clients verbergen würde. So lässt sich ein
ausgelasteter Pool von einer nicht erreichbaren Datenbank unterscheiden, ohne
Dokumentinhalte einzusehen. Die Zähler werden nur im Fehlerfall ausgegeben.
Für eine Live-Ansicht verwenden Sie `pg_stat_activity` und filtern nach den
oben genannten `application_name`-Werten.

## Dokumentprüfung und Guardrails für sensible Inhalte

Nach der Extraktion scannt der Core-Service jedes hochgeladene Dokument auf wahrscheinliche
personenbezogene Daten (IBAN, Steuer-ID, Sozialversicherungsnummer, Ausweisnummern,
Kreditkartennummern, Geburtsdaten, E-Mail-Adressen, Telefonnummern) und Secrets
(private Schlüssel, Zugriffstoken, JWTs, Verbindungszeichenfolgen, Zuweisungen von
Zugangsdaten). Die Erkennung nutzt Muster plus Prüfsummen; Namen und Adressen werden nicht erkannt.
Der Scanbericht speichert Kategorien und deren Anzahl. Die gefundenen Werte bleiben im Dokument selbst.

Jeder Upload muss von der besitzenden Person geprüft und bestätigt werden, bevor er an einen Chat angehängt werden kann – auch wenn der Scan keine Funde meldet. Der extrahierte Text kann in einem Nur-Text-Editor korrigiert werden; die ursprüngliche Datei bleibt unverändert und wird nicht gespeichert. Der Dialog unterscheidet den ursprünglich extrahierten Text von der aktuellen Prüffassung. Beim Speichern einer Änderung prüft der Service Revision, UTF-8-Kodierung und Größenlimit und führt alle aktivierten Dokument-Guardrails erneut aus. Veraltete Änderungen werden abgewiesen; vorherige Fundstellen und Entscheidungen werden ungültig, und die neue Prüfung muss bestätigt werden. Bearbeitungsstatus, bearbeitende Person und Zeitstempel werden gespeichert.

### Dokumentklassifizierung

Das aktuelle Frontend übermittelt noch keine Dokumentklassifizierungen. Wenn
mindestens ein Katalog konfiguriert ist, erfordern Upload und Prüfbestätigung
einen API-Client, der die entsprechenden Klassifizierungs-IDs übermittelt.

Sind Klassifizierungsstufen konfiguriert, muss das Ausgangsdokument vor dem
Upload klassifiziert werden. Unbekannte Stufen und nicht unterstützte
Vertraulichkeitsstufen werden vor dem Aufruf des Parsers abgewiesen. Eine
bekannte, nicht unterstützte Stufe personenbezogener Daten ist als
Ausgangsstufe zulässig: Die Daten können bei der Prüfung bearbeitet oder
entfernt werden. Parser und temporärer Prüfspeicher müssen daher für alle
konfigurierten personenbezogenen Ausgangsstufen freigegeben sein, auch für
nicht unterstützte Stufen.

Für die Veröffentlichung ist in jeder konfigurierten Dimension eine
unterstützte endgültige Stufe erforderlich. Die Vertraulichkeitsstufe darf
nicht herabgesetzt werden; die Stufe personenbezogener Daten darf sich nach
der Prüfung ändern. Die besitzende Person ist dafür verantwortlich, dass die
endgültige Klassifizierung zum geprüften Text passt. Der automatische Scan ist
unvollständig und kann die Entfernung personenbezogener Daten nicht beweisen.

Jedes Dokument speichert die Snapshots der Ausgangs- und der endgültigen
Klassifizierung. Ausgangs-Snapshots werden je Dimension geführt: Eine
Ersatzstufe für die Vertraulichkeit interpretiert eine unveränderte
personenbezogene Bewertung nicht neu, und eine erst nach dem Upload
konfigurierte Dimension wird dem Katalog zugeordnet, der sie bewertet hat. Wurden
beide Dimensionen unter demselben Snapshot erfasst, trägt das Dokument zusätzlich
diesen gemeinsamen Verweis.

Das Entfernen, Außerbetriebsetzen oder Umrangieren einer Stufe macht die
Dokumente unanhängbar, deren endgültige Klassifizierung sie verwendet: Sie
bleiben gespeichert und sichtbar, und der Service ersetzt die Stufe nie selbst.
Die Bibliotheksliste meldet `attachable` und `classification_issue`
(`unclassified`, `removed`, `retired`, `reranked`), eine Prüfung meldet
`source_confidentiality_usable`; Clients müssen die Katalogregeln daher nicht
selbst nachbilden. Die besitzende Person stellt den Zugriff über eine neue
Prüfung wieder her und
wählt dabei eine unterstützte Vertraulichkeitsstufe. Ist die Stufe im Katalog
noch vorhanden, darf die Ersatzstufe nicht niedriger sein; wurde sie
vollständig entfernt, ist jede unterstützte Stufe zulässig, weil die Ränge
nicht mehr vergleichbar sind. Nach einer Rangänderung genügt es, dieselbe
Stufe unter dem neuen Rang erneut zu bestätigen. Die Ersatzstufe wird zusammen
mit dem aktiven Katalog-Snapshot gespeichert; wird die endgültige
Vertraulichkeitsstufe weggelassen, übernimmt sie die Ausgangsstufe, da beide
übereinstimmen müssen.
Ein ausstehender Upload, dessen Ausgangsstufe nicht mehr verfügbar ist, kann
erst nach Auswahl einer Ersatzstufe veröffentlicht werden – oder muss
abgebrochen werden. Stufen personenbezogener Daten benötigen keine gesonderte
Neuklassifizierung: Die endgültige Stufe darf von der Ausgangsstufe abweichen,
daher lässt sich bei der nächsten Prüfung jede unterstützte Stufe wählen. Wird
eine Dimension deaktiviert und der Text bei der Prüfung geändert – oder ist der
gespeicherte Katalog-Snapshot nicht mehr der aktive –, wird die endgültige
Stufe gelöscht: Eine gespeicherte Stufe bleibt nur erhalten, solange der
Snapshot, der sie interpretiert, noch aktuell ist.

Für jeden aktuellen Fund kann die besitzende Person entscheiden, ihn beizubehalten oder aus dem extrahierten Text zu schwärzen. Nach einer Schwärzung wird erneut gescannt und eine neue Bestätigung verlangt. Erst der geprüfte und bestätigte Text wird für Chats verfügbar. Beim Abbrechen eines neuen Uploads wird das ausstehende Dokument gelöscht; beim Abbrechen einer erneuten Prüfung wird die zuvor veröffentlichte Fassung wiederhergestellt. Bei einem Fehler des Scanners liefert der Service HTTP 503 zurück; die aktuelle Fassung kann nicht veröffentlicht werden. Führen Sie die Core-Datenbankmigrationen aus, bevor Sie Service und Frontend ausrollen.

Konfiguration des Scans und seiner Zuordnung zu Dokumenten finden Sie auf der
eigenen Seite [Guardrails](./guardrails.md#konfiguration).

Dokumente, die hochgeladen wurden, bevor der Scan existierte oder während er deaktiviert war, werden nicht markiert.

Die für hochgeladene Dokumente angezeigten Stufen für Vertraulichkeit und personenbezogene Daten werden separat unter [Datenschutzstufen](./data-protection-policies.md) konfiguriert.

## Virtuelles Dateisystem für ausgewählte Dokumente

Nachdem ein Dokument geprüft und bestätigt wurde, wird sein Text im
PostgreSQL-basierten Dateispeicher des Core-Services veröffentlicht. Wählt eine Chat-Anfrage ein oder
mehrere Dokumente aus, erhält der Agent sie über einen schreibgeschützten `/documents/`
Dateisystem-Mount. Der Mount unterstützt weder `ls` noch `glob` zum Auffinden von Pfaden.
Das Modell muss die im Prompt angegebenen Dokumentpfade verwenden; `read_file` und
`grep` funktionieren nur mit diesen angegebenen Pfaden. Der Mount ist auf den
authentifizierten Nutzer und die für diese Anfrage ausgewählten Dokumente beschränkt; er ist kein
allgemeines Dokumentensuche-Werkzeug und kein beschreibbares Dateisystem.

Die Dateisystem-Werkzeuge sind Deep-Agents-Built-ins und müssen für jedes
Modell aktiviert sein, das Anhänge lesen soll. Ergänzen Sie sie in der
`deep_agent.enabled_builtin_tools`-Konfiguration des jeweiligen Modells:

```yaml
models:
    - id: "<model-id>"
      provider: "<provider-key>"
      deep_agent:
          enabled_builtin_tools:
              - write_todos
              - ls
              - read_file
              - glob
              - grep
```

Werden diese Werkzeuge weggelassen, können Dokumente weiterhin hochgeladen werden und ihre Auszüge
können im Prompt erscheinen, aber das Modell kann nicht auf das virtuelle Dateisystem zugreifen.

Siehe auch: Die [Einstellungsübersicht](./feature-overview.md) listet alle Betriebseinstellungen und die zuständige Dokumentationsseite auf.
