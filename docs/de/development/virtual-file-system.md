---
title: Virtuelles Dateisystem
description: "Das virtuelle Dateisystem des Agenten und die Dokumentenbibliothek: Bereitstellung, Speicherung und Grenzen."
---

# Virtuelles Dateisystem und Dokumentenbibliothek

Status: implementiert in `mucgpt-core-service` (Deep Agents 0.7.34 laut `uv.lock`). Diese Seite beschreibt das ausgelieferte Verhalten; der Code ist die maßgebliche Quelle.

## Zusammenfassung

- Der Agent erhält pro Anfrage ein Deep-Agents-`CompositeBackend` (`core/virtual_file_system_helper.py::create_backend`).
- Chat-lokale Dateien (Deep-Agents-Arbeitsdateien, ausgelagerte große Tool-Ergebnisse, Zusammenfassungsarchive) verwenden das Standard-`StateBackend`: Sie liegen im Graph-Zustand und werden durch den Konversations-Checkpointer persistiert. Mit `persist=false` überdauern sie nur den aktuellen Lauf.
- Hochgeladene Dokumente einer Person werden schreibgeschützt unter `/documents/` über `core/document_backend.py::DocumentBackend` bereitgestellt, eine `StoreBackend`-Unterklasse auf `AsyncPostgresStore`.
- Es wird nur der extrahierte Text gespeichert, niemals die ursprüngliche PDF-/DOCX-Binärdatei.
- Höchstens **10 Dokumente pro Person**, durch die Datenbank erzwungen.
- Der Agent kann nur Dokumente lesen, die an die aktuelle Runde angehängt wurden (`document_ids` in der Chat-Anfrage), und dies wird serverseitig bei jeder Runde erneut validiert.
- Der System-Prompt listet die angehängten Dokumente mit Pfad, Länge und einem ersten Auszug auf; den Rest liest der Agent mit `read_file` / `grep`.

## Architektur

```text
Deep Agent + FilesystemMiddleware
    |
    +-- CompositeBackend                       (built per request in init_agent)
          |
          +-- default: StateBackend
          |     scratch files, large tool results, summarization archives
          |         |
          |         +-- graph state -> FencedPostgresSaver (only if persist=true)
          |
          +-- /documents/: DocumentBackend (read-only StoreBackend)
                /<document-uuid>.txt   (only the attached documents)
                    |
                    +-- AsyncPostgresStore  (table "store")
                        namespace: ("user_documents", <authenticated user id>)
```

`CompositeBackend` entfernt das Mount-Präfix, bevor es an das Ziel delegiert; daher hat dasselbe Dokument drei Bezeichner. Alle werden in `virtual_file_system_helper.py` abgeleitet:

| Bezeichner                     | Beispiel                        | Hilfsfunktion              |
| ------------------------------ | ------------------------------- | -------------------------- |
| Für das Modell sichtbarer Pfad | `/documents/<uuid>.txt`         | `get_document_path`        |
| Store-Schlüssel                | `/<uuid>.txt`                   | `get_document_storage_key` |
| Store-Namespace                | `("user_documents", <user id>)` | `get_document_namespace`   |

Der Namespace stammt stets von der authentifizierten Person und niemals vom Client oder Modell. Benutzer-IDs mit Zeichen außerhalb von `[A-Za-z0-9-_.@+:~]` (oder beginnend mit `utf8:`) werden als `utf8:<hex>` gespeichert, damit sie nicht als Glob-Zeichen wirken können. Dateinamen erscheinen nie in Pfaden.

## Komponenten

| Komponente                                        | Zuständigkeit                                                                                                                                                               |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core/virtual_file_system_helper.py`              | `FileStoreManager` (Store-Verbindungspool), Namespace- und Pfad-Hilfsfunktionen, `create_backend`, `create_permissions`, `get_documents_for_agent`, `delete_document_body`. |
| `core/document_backend.py`                        | `DocumentBackend`: schreibgeschützter Agent-Mount, beschränkt auf die angehängten Dokumente.                                                                                |
| `core/document_service.py`                        | `DocumentIngestionService` (Upload), `DocumentLibraryService` (Auflisten/Löschen), `DocumentService` (Auflösen der Auswahl einer Runde).                                    |
| `database/document_repo.py`                       | `documents`-Katalog: Platzreservierung, Statusübergänge.                                                                                                                    |
| `database/document_catalog.py`                    | `DocumentCatalogManager`: SQLAlchemy-Sessions für den Katalog.                                                                                                              |
| `database/document_lock.py`                       | PostgreSQL-Advisory-Lock pro Dokument für Upload und Löschung.                                                                                                              |
| `core/document_context.py`                        | Rendert den Block `<attached-documents>` für den System-Prompt.                                                                                                             |
| `agent/middleware.py::ContextMiddleware`          | Hängt diesen Block bei jedem Modellaufruf an die Systemnachricht an.                                                                                                        |
| `api/routers/document_router.py`                  | `GET/POST /v1/documents`, `DELETE /v1/documents/{id}`.                                                                                                                      |
| `migrations/versions/0002_documents_and_store.py` | Erstellt die Tabellen `documents` und LangGraph-`store` (Alembic, nicht `store.setup()`).                                                                                   |

`FileStoreManager`, `DocumentCatalogManager` und `PersistanceHelpers` werden unabhängig voneinander in `init_app.py::warmup_app` initialisiert.

## Dokumentenbibliothek

### Katalog und Platzkontingent

Jede `documents`-Zeile hat `id`, `user_id`, `slot`, `filename`, `mime_type`, `original_size`, `text_length`, `preview`, `preview_kind`, `storage_key`, `status` und `created_at`.

- Das Platzkontingent ist ein eindeutiger Index auf `(user_id, slot)` mit `0 <= slot < 10`. `reserve_document` versucht die Plätze der Reihe nach; es gibt kein erst zählen, dann einfügen, sodass gleichzeitige Uploads auf mehreren Instanzen das Limit nicht überschreiten können.
- `status` ist `processing` → `pending_review` → `ready` → `deleting`. Zeilen in jedem Status belegen einen Platz. Ein Platz wird erst freigegeben, nachdem der Body aus dem Store gelöscht wurde.
- Nur `ready`-Zeilen können an Chats angehängt werden.
- Jeder Upload, auch mit sauberem Scan, bleibt ausstehend, bis die besitzende Person die Prüfung bestätigt. Der extrahierte Text wird unter einem privaten, unveränderlichen Entwurfsschlüssel gespeichert; weder die Quell-Binärdatei noch der ausstehende Text wird dem Agenten zugänglich gemacht.

### Upload (`POST /v1/documents`)

`DocumentIngestionService.ingest_document`:

1. Dateinamen (≤ 255 Zeichen) und Upload-Größe validieren (begrenztes Lesen bis `documents.max_upload_bytes`). Der Browser-MIME-Typ wird nur zur Anzeige beibehalten; der Parser entscheidet, ob das Format unterstützt wird.
2. Den Advisory-Lock für eine neue, serverseitig erzeugte UUID nehmen.
3. Einen Platz reservieren (`processing`).
4. Mit dem konfigurierten Parser parsen (Xberg). Leeren Text, NUL-Zeichen und Text über `documents.max_text_bytes` ablehnen.
5. Den extrahierten Text scannen und wörtlich unter einem privaten Prüfschlüssel speichern. `202 pending_review` zurückgeben; ausstehender Text wird nur über Prüfendpunkte ausschließlich für die besitzende Person bereitgestellt.
6. Die besitzende Person kann korrigierten Klartext als aktuelle Revision speichern. Der Dienst erzwingt die Kodierungs- und Größenlimits für extrahierten Text, führt aktivierte Guardrails erneut aus und ersetzt frühere Vorkommen und Entscheidungen für diese Revision.
7. Nachdem Befunde aufgelöst und die exakte Revision von der besitzenden Person bestätigt wurde, diese als `ready` veröffentlichen, einen begrenzten Auszug erzeugen und Metadaten zu Prüfung und Bearbeitung aufzeichnen. Erst dann kann das Dokument für einen Chat ausgewählt werden.

Bei einem Fehler oder Abbruch nach der Reservierung versucht die Ingestion, die Zeile als `deleting` zu markieren, den Body zu löschen, falls ein Schreibversuch erfolgt ist, und die Zeile zu entfernen. Schlägt die Kompensation fehl, wird der Fehler protokolliert und die verbleibende Zeile behält ihren Platz. Sie kann `deleting`, `processing` oder – bei einem mehrdeutigen Ready-Commit-Fehler – `ready` bleiben, wenn auch der anschließende Übergang zu `deleting` fehlschlägt. Es gibt keine automatische Wiederholung. Die besitzende Person kann den verbliebenen Eintrag in der Dokumentenbibliothek erkennen und mit `DELETE /v1/documents/{id}` entfernen, sobald die Dokumentvorgangs-Sperre verfügbar ist.

Statuscodes: 202 Prüfung erforderlich, 400 ungültiger Upload oder Parser-Ablehnung, 409 Limit erreicht, 413 zu groß, 415 nicht unterstütztes Format, 422 kein verwendbarer oder ungültiger Text, 502/504 Parserfehler, 503 kein Parser konfiguriert.

### Auflisten und Löschen

- `GET /v1/documents` liefert Metadaten und Auszüge nur aus dem Katalog; es liest nie Dokument-Bodies. Zeilen in `processing` und `deleting` sind enthalten, weil sie einen Platz belegen.
- `DELETE /v1/documents/{id}` prüft das Eigentum, nimmt den Advisory-Lock (409, wenn belegt), markiert die Zeile als `deleting`, löscht den exakten Store-Schlüssel (idempotent) und entfernt dann die Zeile. Der Vorgang wird nicht unterbrochen, wenn der Client die Verbindung trennt. Eine fehlgeschlagene Bereinigung lässt die Zeile in `deleting` zurück, sodass das Löschen erneut versucht werden kann.

### Grenzwerte (`config.yaml` → `documents:`)

| Einstellung         | Standard            |
| ------------------- | ------------------- |
| `max_upload_bytes`  | 104857600 (100 MiB) |
| `max_text_bytes`    | 5242880 (5 MiB)     |
| `preview_max_chars` | 1000                |

Das Limit von 10 Dokumenten ist fest (`DOCUMENT_LIMIT` und eine Datenbank-Check-Constraint).

## Dokumente in einem Chat

1. Die Chat-Anfrage trägt `document_ids`. `get_documents_for_agent` → `DocumentService.resolve_selected_documents` kanonisiert und dedupliziert die IDs und lädt nur die `ready`-Zeilen der aufrufenden Person. Mehr als 10 IDs oder ungültige UUIDs → 400; ein fehlendes, fremdes oder nicht bereites Dokument → 404. Dies geschieht vor jeder Konversationspersistenz.
2. `init_agent` baut `create_backend(user_id, selected_ids)` und `create_permissions(selected_ids)`:
    - Dateisystemberechtigungen erlauben `read` auf `/documents`, `/documents/` und den ausgewählten Pfaden und verweigern Lesen und Schreiben auf allem anderen unter `/documents/`. Ohne Auswahl wird der gesamte Mount verweigert.
    - `DocumentBackend` erzwingt dieselbe Regel selbst: `read_file` funktioniert nur auf angehängten Schlüsseln, `grep` durchsucht nur angehängte Schlüssel, `ls` und `glob` auf dem Mount sind deaktiviert, und jeder Schreib-, Bearbeitungs-, Lösch-, Upload- oder Download-Versuch liefert `"permission denied"`.
3. `ContextMiddleware` ergänzt den Prompt `document_instructions` (aus dem PromptPool, mit integriertem Fallback) und einen Block `<attached-documents>` mit Dateiname, Pfad, Textlänge und erstem Auszug bei jedem Modellaufruf in der Systemnachricht. Dieser Block wird nicht in den Checkpoint-Zustand geschrieben, sodass eine geänderte Auswahl ab der nächsten Runde sofort wirkt.
4. Bei persistierten Chats wird die Auswahl (`document_ids` und Dateinamen) in der `chats`-Zeile gespeichert, damit die Benutzeroberfläche sie beim erneuten Öffnen des Chats wiederherstellen kann. Eine leere Liste löscht sie; das Auslassen des Feldes lässt sie unverändert.

## Frontend

- `src/api/documents-client.ts` ruft `/api/backend/v1/documents` auf.
- `pages/documents/Documents.tsx` ist die Bibliotheksseite (Upload, Auflisten, Löschen).
- `components/ChatDocuments/*` stellt das Anhängen-Menü und die Chips im Chat-Eingabefeld bereit und sendet `document_ids` mit jeder Runde.
- `service/parsedDocumentStorage.ts` ist veraltet: Dokumente, die zuvor in den Browser-Local-Storage geparst wurden, werden nur auf der Bibliotheksseite angezeigt, wo sie in die Serverbibliothek verschoben (als `.txt` hochgeladen) oder gelöscht werden können. Es wird nichts Neues dorthin geschrieben.

Das ältere Inline-Anfragefeld `data_sources` wird vom Backend weiterhin akzeptiert (von `ContextMiddleware` als abgesicherte Nachricht eingefügt), die aktuelle Benutzeroberfläche sendet es jedoch nicht mehr.

## Suchverhalten und Grenzen

`ls`, `grep` und `read_file` sind Python-Tools von Deep Agents, keine Shell-Befehle. Für `/documents/` lädt `grep` jedes angehängte Dokument aus dem Store und gleicht in Python ab. Es handelt sich nicht um PostgreSQL-Volltextsuche. Dies spart Modellkontext, nicht Datenbanklesevorgänge oder Speicher. Mit höchstens 10 größenbegrenzten Dokumenten pro Person ist das akzeptabel. Messen Sie, bevor Sie die Grenzwerte erhöhen.

Lange Dokumente werden in Teilen gelesen: `grep` (Ausgabemodus `content`) liefert die passenden Zeilennummern, und `read_file` mit `offset` und `limit` liest die Zeilen um diese herum.

Noch nicht implementiert: Dokumentzusammenfassungen.

## Referenzen

- [Deep-Agents-Backends](https://docs.langchain.com/oss/python/deepagents/backends)
- [Dateisystemberechtigungen](https://docs.langchain.com/oss/python/deepagents/permissions)
- [Dateisystem-Tools und Anpassung](https://docs.langchain.com/oss/python/deepagents/customization)
- [PostgreSQL-Store und Checkpointer](https://docs.langchain.com/oss/python/langgraph/add-memory#use-in-production)
