---
title: Browser-Chat-Migration
description: Der temporäre Importpfad für Chats, die zuvor nur im Browser (IndexedDB) lagen.
---

# Browser-Chat-Migration

Bevor Chats serverseitig persistiert wurden, lagen Konversationen nur im
Browser (IndexedDB). Dieser temporäre Ablauf importiert diese Chats beim
nächsten Öffnen von MUCGPT in das Benutzerkonto.

Die gesamte Funktion ist temporär. Das Backend-Modul `app/chat_migration/` und
der Frontend-Ordner `src/service/chatMigration/` werden zusammen mit den mit
`TODO: remove after the browser chat migration` markierten Zeilen entfernt,
sobald das Migrationsfenster vorbei ist.

## Ablauf

- Das Frontend erkennt browserlokale Chats und sendet sie einzeln an
  `POST /v1/conversations/import`.
- Die Anfrage enthält eine Konversations-ID und den Nachrichtenverlauf. Der
  Import ist idempotent: Ein erneuter Aufruf für einen bereits importierten Chat
  liefert `skipped`.
- Chats, deren Antworten alle fehlgeschlagen sind, bleiben im Browser und
  werden nicht migriert.
- Der Import schreibt sowohl den LangGraph-Checkpoint (über denselben
  `FencedPostgresSaver`) als auch die `chats`-Eigentumszeile, sodass sich die
  Konversation danach wie ein persistierter Chat verhält.
- Ein kleiner interner LangGraph wird nur verwendet, um Zustand während des
  Imports über den Checkpointer zu schreiben; er führt nie einen Agenten aus.

## Nebenläufigkeit und Sicherheit

Der Ablauf teilt sich die Konversations-Run-Sperre mit laufenden Chat-Runden,
damit ein Import nicht mit einem laufenden Chat konkurriert. Zudem begrenzt er
die gleichzeitigen Importe über alle Core-Instanzen hinweg mit einer kleinen
Anzahl Redis-gestützter Leases:

- `chat_migration_max_concurrent_imports` steuert die Anzahl der Plätze.
- `chat_migration_slot_ttl_seconds` steuert die Lease-Dauer; lange Importe
  erneuern die Lease.
- Eine belegte Konversation liefert `423` mit Wiederholungsverzögerung,
  erschöpfte Kapazität `429` und eine verlorene Lease `503`.

Ein Import, der auf die Konversations-ID einer anderen Person oder eine
gelöschte Konversation trifft, wirft einen Konflikt und lässt den Chat lokal.
Aktivitätszeitstempel aus dem Browser werden auf die aktuelle Zeit begrenzt,
damit eine vorgehende Uhr einen importierten Chat nicht dauerhaft oben
festhält.

## Zentrale Code-Stellen

- `app/chat_migration/router.py` — HTTP-Route, Konversationssperre,
  Importplätze.
- `app/chat_migration/service.py` — idempotenter Import in Checkpoint und
  `chats`-Tabelle.
- `app/chat_migration/models.py` — Anfrage- und Ergebnisschemata.
- Frontend `src/service/chatMigration/` — erkennt lokale Chats, ruft den Import
  auf und wiederholt vorübergehende Fehler.

Die Persistenzgarantien, auf die sich dieser Ablauf stützt, sind in
[Konversationspersistenz](../../development/conversation-persistence.md) beschrieben.
