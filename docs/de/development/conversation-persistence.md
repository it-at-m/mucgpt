---
title: Konversationspersistenz
description: Persistenziert Chats serverseitig, beschreibt das anfragebezogene Verhalten von Anfrage und Transkript sowie die dauerhafte Löschung und das Schema-Rollout.
---

# Konversationspersistenz und Löschung

## Anfrage- und Transkriptverhalten

Der Chat-Endpunkt (`POST /v1/chat/v2/completions`) validiert das Modell, bevor er die Persistenz vorbereitet. Ein unbekanntes Modell liefert HTTP 400; eine nicht initialisierte Modellregistrierung liefert HTTP 500. In keinem der beiden Fälle wird eine Eigentumszeile angelegt oder ein Agent initialisiert.

Mit `persist=true` beansprucht die erste Anfrage eine neue Konversations-ID für die authentifizierte besitzende Person und befüllt den Checkpoint mit dem Client-Verlauf. Sobald ein Checkpoint existiert, wird nur die neueste Benutzernachricht angehängt. Mit `persist=false` wird der vollständige Client-Verlauf verwendet, ohne vorbereitete persistierte Eigentums- bzw. Checkpoint-Daten.

Der System-Prompt gilt pro Anfrage. Der Client sendet den aktuellen Prompt mit jeder Anfrage; der Agent verschiebt ihn aus der Graph-Eingabe in `RequestContext.system_prompt`, sodass er nie den Checkpoint erreicht. `ContextMiddleware` ersetzt die führenden Systemnachrichten bei jedem Modellaufruf durch ihn. Bearbeitete Assistant- oder eigene Prompts wirken daher ab der nächsten Runde auf bestehende Chats, und vor dieser Änderung geschriebene Checkpoints, die noch einen eingefrorenen Prompt enthalten, werden ohne Datenmigration korrigiert. Systemnachrichten weiter unten im Verlauf (von deepagents eingefügt) bleiben erhalten. Ein HITL-Resume enthält keine Graph-Eingabenachrichten, daher entnimmt der Router den Prompt aus der Resume-Anfrage und übergibt ihn separat an den Agenten (nicht über `configurable`: LangGraph kopiert einfache konfigurierbare Werte in die Checkpoint-Metadaten). Nur eine Anfrage ohne jegliche Nachrichten lässt die gespeicherten Nachrichten unverändert.

Der Chat-Endpunkt streamt AG-UI-Events unabhängig vom `stream`-Flag der Anfrage, sobald die Anfrage angenommen wurde. Ablehnungen vor Beginn des Streams sind einfache HTTP-Fehler, keine `RUN_ERROR`-Events: 400 (semantische Ablehnung von Anfrage, Modell, Bild oder Resume-Eingabe), 403 (Konversation gehört jemand anderem), 404 (ausgewähltes Dokument nicht verfügbar), 409 (eine andere Ausführung hält die Konversationssperre), 422 (fehlerhaftes JSON oder schemainvalidierte Anfrage) und 500 (Modellregistrierung nicht initialisiert).

Die Auflistung der Konversationen liefert nur aktive Metadaten der aufrufenden Person. Transkript-Lesevorgänge prüfen das aktive Eigentum, bevor sie über den fenced Saver lesen. Unbekannte, fremde und bereits stillgelegte Zuordnungen scheitern an dieser Eigentumsprüfung mit HTTP 403. Ein leeres Transkript oder eine Löschung zwischen Autorisierung und fenced Lesezugriff liefert HTTP 404. Die Anzeigerekonstruktion erhält Tool-Aktivitäten und verfügbare Nutzungsmetadaten; Kontextzählungen älterer Provider sind keine kumulativen Rundensummen.

## Vorübergehende Einschränkung von Regenerieren und Wiederholen

Persistenzfähige Chats deaktivieren Regenerieren und Wiederholen nach Fehlern, weil das Bearbeiten des Browser-Verlaufs einen Backend-Checkpoint nicht zurücksetzt. Ein fehlgeschlagener Lauf kann seine Frage bereits persistiert haben, bevor der Browser `backendPersisted` setzt. Die Verfügbarkeit richtet sich daher nach dem `persist`-Modus der Anfrage (standardmäßig aktivierte Persistenz) und nicht nach dem Cache-Flag. Handler weisen Ersetzungsaktionen vor lokaler Änderung oder API-Planung zurück, und die Bedienelemente erklären, warum die Aktion nicht verfügbar ist.

Zustandslose Assistant-Vorschauen behalten unterstütztes Regenerieren und Wiederholen. Normale Folgefragen bleiben als neue Runden aktiviert. Lokales Rollback und lokale Fehlerbearbeitung wirken sich nur auf den Browser-Verlauf aus. Zukünftige Unterstützung für Ersetzungen erfordert explizite Backend-Semantik für Ersetzen und Resume, stabile Rundenidentitäten, Autorisierung und koordinierte nebenläufige Änderungen. Eine Deduplizierung von Fragetexten ist ungeeignet, weil wiederholte Fragen legitim sein können.

## Browser-Cache und Bereinigung

Die Verlaufssynchronisierung lädt Metadaten herunter und behält reine Browser-Chats sowie Browser-Einstellungen und -Namen. Favoriten bei persistierten Chats werden auf dem Server gespeichert und zwischen Geräten synchronisiert. Favoriten für reine Browser-Chats bleiben lokal, bis der jeweilige Chat migriert ist; die initiale Frontend-Synchronisierung importiert Alt-Favoriten pro Konversation und wiederholt nur Importe, die nicht als erfolgreich vermerkt wurden. Zuvor synchronisierte Chats, die in der maßgeblichen Serverliste fehlen, werden lokal entfernt. Nebenläufige Aufrufer der Synchronisierung teilen sich einen laufenden Vorgang; eine fehlgeschlagene Synchronisierung kann erneut versucht werden.

Das Laden des Transkripts aktualisiert vom Server. Bei HTTP 404 greift es auf einen nicht leeren Cache zurück, bei HTTP 403 nur dann, wenn der Datensatz ausschließlich im Browser liegt. Eine Autorisierungsverweigerung für bekannte Server-Chats, vorübergehende Serverfehler und Netzwerkfehler werden weitergegeben. Ein Fehler beim Laden des Assistant-Transkripts entfernt den angefragten `chatId`-URL-Parameter, beendet das Ladeskelett und zeigt die vorhandene Fehlerbenachrichtigung.

`deleteConversationApi` ist der kanonische DELETE-Client. Erfolgreiche Antworten und HTTP 404 schließen die Löschung ab; andere HTTP-Fehler und Netzwerkfehler werden weitergegeben. Die Bereinigung von vereinheitlichtem Verlauf und Assistenten wartet auf den Abschluss auf dem Server, bevor ein lokaler Chat entfernt wird. Browser-Schlüssel mit Assistant-Präfix werden auf die reine Konversations-UUID reduziert; Konfigurationseinträge rufen den Konversationsendpunkt nicht auf.

Die Bereinigung von Assistenten behält die Konfiguration, bis die gesamte erforderliche Chat-Bereinigung erfolgreich war. Bei Teilfehlern bleiben abgeschlossene Löschungen abgeschlossen und fehlgeschlagene bzw. nicht versuchte Datensätze erneut versuchbar. Eine übergeordnete Löschung oder Abmeldung eines Assistenten meldet einen Fehler, statt vollständigen Erfolg zu melden, wenn die erforderliche Bereinigung fehlschlägt.

## Browser-Chat-Migration (temporär)

Chats, die nur in der IndexedDB eines Browsers existieren, werden einmalig hochgeladen, damit sie auf jedem Gerät verfügbar sind. Der Browser übernimmt das Pushen; es gibt keinen serverseitigen Job, weil nur der Browser über die Daten verfügt.

**Frontend** (`src/service/chatMigration/`): `syncHistory()` ruft `migrateLocalChatsToBackend()` auf, bevor Serverkonversationen aufgelistet werden. Die Auflistung markiert jeden Server-Chat als `backendPersisted`, daher stellt die zuerst laufende Migration sicher, dass ein Chat erst markiert wird, nachdem sein eigener Import erfolgreich war. Für jeden lokalen Chat (normale Chats und Assistant-Chats, ohne Assistant-Konfigurationen) ohne `backendPersisted`:

- Es werden nur abgeschlossene Runden gesendet: Runden mit `response.error` oder einer leeren Antwort werden verworfen. Ein Chat ohne verbleibende Runden (z. B. der Platzhalter einer fehlgeschlagenen ersten Runde) wird nicht gesendet und bleibt lokal.
- Die Konversations-ID ist der lokale Schlüssel ohne das Präfix `CHAT_<assistantId>_` bei Assistant-Chats. Schlüssel, die keine UUIDs sind (Alt-Datensätze), erhalten eine neue UUID und werden in derselben IndexedDB-Transaktion, die sie markiert, lokal mit dem neuen Schlüssel gespeichert.
- Chats werden einzeln nacheinander hochgeladen. Bei Erfolg wird der unveränderte Datensatz mit `backendPersisted: true` zurückgeschrieben; `_last_edited` bleibt erhalten, damit die Reihenfolge gleich bleibt.
- HTTP 403/409/413/422 lassen den Chat lokal und fahren mit dem nächsten fort. Netzwerkfehler, 5xx und abgelaufene Anmeldungen brechen den Lauf ab; er wird beim nächsten App-Start fortgesetzt.
- Lokal wird nichts gelöscht. Der Lauf ist idempotent und benötigt kein „Fertig“-Flag: Er ist abgeschlossen, wenn kein unpersistierter Chat mit Runden mehr übrig ist.

Der MSW-Mock antwortet absichtlich mit 409: Der Mock-Modus listet keine Konversationen auf, sodass markierte Chats bei der nächsten Verlaufssynchronisierung lokal entfernt würden.

**Backend** (`app/chat_migration/`): `POST /v1/conversations/import` erwartet `conversation_id`, `title`, optional `assistant_id`, optional `last_edited` und die `turns`. Er läuft unter derselben Konversations-Run-Sperre wie Chat-Runden.

| Fall                                                                            | Ergebnis                                                          |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Neue ID                                                                         | Für den Aufrufer beansprucht, Checkpoint geschrieben → `imported` |
| Im Besitz, Checkpoint existiert                                                 | Nichts geschrieben, Serverzustand gewinnt → `skipped`             |
| Im Besitz, kein Checkpoint (z. B. Wiederholung nach fehlgeschlagenem Schreiben) | Checkpoint geschrieben → `imported`                               |
| Fremde oder stillgelegte ID                                                     | HTTP 409                                                          |
| Chat-Runde läuft gerade                                                         | HTTP 409                                                          |
| Keine Runden, leere Texte, über den Grenzwerten                                 | HTTP 422                                                          |

Das Transkript wird als regulärer Checkpoint über einen minimalen LangGraph-Graphen geschrieben, der mit dem gemeinsamen fenced Checkpointer kompiliert wurde, sodass Rücklesen und spätere Chat-Runden unverändert funktionieren. Er enthält nur Benutzer- und Assistant-Nachrichten: keinen System-Prompt (wird pro Anfrage angewendet), keine Tool-Traces, Nutzungsdaten oder Dokumente. Titel, `updated_at` und eine fehlende `assistant_id` werden in einem Update gesetzt; `updated_at` übernimmt `last_edited`, begrenzt auf die aktuelle Zeit, damit eine vorgehende Client-Uhr einen Chat nicht oben festhalten kann. Besessene IDs werden vor dem Beanspruchen geprüft, sodass `skipped`-Chats ihre Position behalten.

**Entfernung:** Sobald das Migrationsfenster vorbei ist, löschen Sie `app/chat_migration/`, `src/service/chatMigration/` und deren Tests sowie die mit `TODO: remove after the browser chat migration` markierten Zeilen (`backend.py`, `mocks/handlers.ts`, `conversationHistory.ts`, `conversationHistory.test.ts`). Reine Browser-Fallbacks wie das lokale Umbenennen in `unifiedHistoryStorage.ts` können gleichzeitig entfallen. Chats von Personen, die MUCGPT während des Fensters nie geöffnet haben, bleiben browserlokal.

## Dauerhafte Löschungsinvariante

Eine gelöschte Konversations-ID wird dauerhaft stillgelegt, sowohl für ihre frühere besitzende Person als auch für andere Personen. Neue Konversationen müssen frische UUIDs verwenden. Stilllegungszeilen behalten die ursprüngliche Konversations-ID, die besitzende Person, Zeitstempel und `deleted_at`; Titel und Assistant-Zuordnung werden geleert. Sie werden von der aktiven Eigentumsprüfung, Titelaktualisierungen und der Verlaufsauflistung ausgeschlossen.

`FencedPostgresSaver` hält die PostgreSQL-Sperre `FOR SHARE` einer aktiven Eigentumszeile für jeden Checkpoint-Lesevorgang, jede Verlaufsiteration, jeden Checkpoint-Schreibvorgang und jeden Schreibvorgang ausstehender Aufgaben. Der innere Saver verwendet dieselbe Verbindung und Transaktion wie die Sperre. Eine fehlende oder stillgelegte Zeile löst `ConversationDeletedError` aus. Diese Koordination funktioniert über Worker und Service-Instanzen hinweg und stützt sich nicht auf eine prozessinterne oder laufzeitlange Sperre. Streaming-Iteratoren werden explizit geschlossen, mit gegen Abbruch abgesichertem Teardown.

DELETE verwendet `FOR UPDATE` auf der Eigentumszeile, löscht Checkpoints, ausstehende Schreibvorgänge und Blobs und vermerkt anschließend die Stilllegung in derselben Transaktion. Ein laufender fenced Vorgang schließt entweder vor dem Löschen ab oder wird nach der Stilllegung abgelehnt. DELETE liefert HTTP 204 erst nach dem Commit. Wiederholungen der besitzenden Person wiederholen die physische Bereinigung und liefern 204; eine fehlende Zuordnung liefert 404 und eine andere besitzende Person erhält 403. Löschfehler liefern 500 und machen alle Löschungen rückgängig, sodass der Eigentumsschutz und ein wiederholbares DELETE-Ziel erhalten bleiben. Die reine Metadaten-Stilllegungsmethode des Repositorys ersetzt diesen atomaren Löschvorgang nicht.

## Schema-Migration und Rollout {#schema-migration-and-rollout}

1. Stoppen Sie die Annahme neuer Generierungsanfragen und beenden bzw. drainen Sie **jeden alten Writer**, bevor Sie fence-aware-Instanzen starten. Alte Binärdateien beachten die Zeilensperre (Row Fence) nicht und können Stilllegungszuordnungen löschen; gleichzeitiges Schreiben gemischter Versionen ist unsicher.
2. Führen Sie den Core-Migrations-Job aus. Er initialisiert die Checkpoint- und Chat-Schemata und fügt bestehenden Tabellen idempotent `chats.deleted_at` hinzu. `create_all` allein migriert sie nicht.
3. Während dieser einmaligen Migration werden Checkpoint-IDs ohne Eigentumszuordnungen als stillgelegte Zeilen mit leerer besitzender Person quarantäniert und ihre Checkpoint-, ausstehenden Schreib- und Blob-Datensätze gelöscht. Bestehende zugeordnete Verläufe bleiben ihren ursprünglichen besitzenden Personen zugeordnet und behalten ihre Checkpoint-Identitäten.
4. Eine fehlgeschlagene Migration oder Altlast-Bereinigung verhindert den Abschluss des Migrations-Jobs; beheben Sie das Problem und führen Sie den Job erneut aus, bevor Sie Core-Instanzen starten. Der Laufzeitstart nach der Migration öffnet nur Persistenzressourcen und wiederholt die Altlast-Bereinigung nicht.
5. Starten Sie erst nach erfolgreichem Migrations-Job ausschließlich fence-aware Instanzen. Führen Sie nach der Migration kein Rollback auf eine unfenced Binärdatei durch. Bereinigen Sie keine Stilllegungszeilen, solange Clients dieselben öffentlichen IDs erneut präsentieren können: Ihr Entfernen würde die Wiederinbesitznahme von IDs ermöglichen.

## Validierung

Führen Sie in `mucgpt-core-service` die konfigurierten Router- und Repository-Prüfungen aus:

```bash
uv run pytest tests/integration/test_chat_router.py
uv run pytest tests/unit/test_conversation_repo.py
uv run pytest tests/unit/test_request_system_prompt.py tests/unit/test_tool_approval.py
uv run pytest tests/unit/test_chat_migration.py tests/integration/test_chat_migration_router.py
uv run ruff check app tests
uv run ruff format --check app tests
```

Die opt-in Lifecycle-Suite benötigt einen wegwerfbaren PostgreSQL-Server und eine Person mit `CREATEDB`; sie erstellt und löscht eindeutig benannte Datenbanken. Ohne den opt-in Host wird sie übersprungen. Führen Sie sie gegen den Testserver aus, niemals gegen eine Produktionsdatenbank:

```bash
MUCGPT_LIFECYCLE_POSTGRES_HOST=127.0.0.1 MUCGPT_LIFECYCLE_POSTGRES_PORT=5433 uv run pytest tests/integration/test_conversation_lifecycle_postgres.py
```

Optionale Zugangsdaten verwenden `MUCGPT_LIFECYCLE_POSTGRES_USER` und `MUCGPT_LIFECYCLE_POSTGRES_PASSWORD`. Die Suite deckt pausierte Checkpoint-Writer, unabhängige Saver-Pools, Sperrwartezeiten, Rückabwicklung und Wiederholung beim Löschen, ID-Wiederverwendung, Altmigration, den Chat-Endpunkt, Generierungsfehler sowie Abbruch- und Verbindungstrennungs-Teardown ab. Router-Mocks und SQL-Kompilierungstests allein können die Race-Invariante nicht nachweisen.

In `mucgpt-frontend`:

```bash
npm run lint
npm run type-check
npx vitest run src/service/conversationHistory.test.ts src/service/chatMigration src/api/conversations-client.test.ts src/service/assistantstorage.test.ts src/components/UnifiedHistory/unifiedHistoryStorage.test.ts src/pages/assistant/AssistantStrategy.test.ts src/pages/page_helpers.test.ts src/components/Answer/Answer.test.tsx
```

Tatsächliche Läufe, Umgebungsblocker, Nachweise für Browserszenarien und offene PR-Review-Arbeiten sind im [Aktionsplan für PR #1314](https://github.com/it-at-m/mucgpt/pull/1314) festgehalten. Die Docstring-Bewertung von CodeRabbit misst die Dokumentation im überprüften Diff; sie ist unabhängig von der Testabdeckung und erfordert eine neue Bewertung, nachdem aktualisierter Code veröffentlicht wurde.
