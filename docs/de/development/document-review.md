---
title: Dokumentenprüfungs-Ablauf
description: Wie hochgeladene Dokumente geparst, auf sensible Inhalte geprüft, veröffentlicht, wiederhergestellt und dem Agenten bereitgestellt werden.
---

# Dokumentenprüfungs-Ablauf

Hochgeladene Dokumente werden nicht sofort an einen Chat angehängt. Sie
durchlaufen serverseitiges Parsing, eine verpflichtende Prüfung durch die
besitzende Person und optionale Guardrails für sensible Inhalte, bevor sie
`ready` werden. Erst dann kann der Agent den extrahierten Text über den
schreibgeschützten Mount `/documents/` lesen.

## Ablauf

```text
Upload (POST /v1/documents)
  -> Dateiname, Klassifizierungen und angegebene Dateigröße prüfen
  -> konfigurierten Parser auswählen
     -> parser_backend=none: 503 zurückgeben (kein Bibliotheksplatz reserviert)
  -> Upload innerhalb des Byte-Limits lesen und validieren
  -> Advisory Lock für neue Dokument-UUID
  -> Bibliotheksplatz reservieren (processing)
  -> mit dem konfigurierten Backend parsen (Xberg)
  -> Text mit aktivierten Guardrails scannen
  -> extrahierten Text unter privatem Entwurfs-Revisionsschlüssel speichern
  -> 202 pending_review

Prüfung durch die besitzende Person
  -> Klartext bearbeiten und Guardrail-Feststellungen auflösen
  -> Guardrails für die bearbeitete Revision erneut ausführen
  -> genaue Revision bestätigen

Veröffentlichen
  -> Status ready
  -> begrenzter Auszug für den Prompt-Kontext im Katalog gespeichert
  -> Dokument kann an Chat-Runden angehängt werden

Chat-Runde
  -> Anfrage trägt document_ids für ausgewählte ready-Dokumente
  -> Server prüft Eigentum und ready-Status bei jeder Runde erneut
  -> DocumentBackend stellt ausgewählte Texte unter /documents/<uuid>.txt bereit
  -> ContextMiddleware hängt die Liste der angehängten Dokumente an den System-Prompt an
```

Die ursprüngliche Binärdatei wird nie im Dokument-Store gespeichert. Der
extrahierte Text wird zunächst als privater Prüfentwurf gespeichert und erst
nach Prüfung und Bestätigung durch die besitzende Person veröffentlicht. Die
Referenz zum virtuellen Dateisystem in
[Virtuelles Dateisystem](../../development/virtual-file-system.md) beschreibt
Mount, Store-Namespace und Pfadhelfer.

## Zentrale Code-Stellen

- `app/api/routers/document_router.py` — Endpunkte für Upload, Prüfung, Liste
  und Löschung.
- `app/core/document_service.py` — `DocumentIngestionService` (Upload und
  Prüfung), `DocumentLibraryService` (Auflisten und Löschen) sowie
  `DocumentService` (löst die an eine Runde angehängten Dokumente auf).
- `app/guardrails/` — Scans auf sensible Inhalte vor und während der Prüfung.
- `app/core/virtual_file_system_helper.py`, `app/core/document_backend.py`,
  `app/core/document_context.py` — Store-Namespaces, Agent-Mount, Prompt-Block.
- `app/database/document_repo.py` — Katalogzeilen, zehn Bibliotheksplätze pro
  Nutzerin oder Nutzer und Statusübergänge.
- `app/database/document_lock.py` — PostgreSQL-Advisory-Lock pro Dokument für
  Ingestion, Löschung und Wiederherstellung.
- `app/core/document_recovery.py` — periodischer Sweep für veraltete
  `processing`- und `deleting`-Zeilen.
- `migrations/versions/0002_documents_and_store.py` — `documents`-Katalog und
  LangGraph-`store`-Tabellen.

## Invarianten

- **Plätze werden nicht zu früh freigegeben.** Jede Zeile belegt einen von zehn
  Plätzen, auch in `processing`, `pending_review` und `deleting`. Ein Platz wird
  erst freigegeben, nachdem jeder gespeicherte Body gelöscht wurde.
- **Ausstehender Text ist privat.** Er liegt unter einem unveränderlichen
  Entwurfsschlüssel und ist nur über die Prüfendpunkte für die besitzende
  Person erreichbar; er ist nie für den Agenten oder andere Nutzende sichtbar.
- **Die bestätigte Revision ist der Vertrag.** Die besitzende Person bestätigt
  eine bestimmte Revision nach allen Änderungen und Guardrail-Feststellungen.
  Die Veröffentlichung zeichnet diese Revision auf; spätere Änderungen
  erfordern eine neue Prüfung.
- **Jede Runde prüft Anhänge erneut.** Ein an einen Chat angehängtes Dokument
  wird erneut auf Eigentum und `ready`-Status geprüft; es kann nicht aufgrund
  veralteten Client-Zustands angehängt werden.
- **Schreiben und Löschen sind serialisiert.** Die Ingestion hält den
  Dokument-Advisory-Lock und schreibt den Body zusammen mit der Prüfung des
  Katalogstatus in einer Transaktion. Löschung und Wiederherstellung nehmen den
  Lock ebenfalls, sodass sie keine Zeile entfernen können, während ein
  laufender Schreibvorgang die Statusprüfung bereits bestanden hat.
- **Fehler behalten die Zeile bis zur erfolgreichen Bereinigung.** Kann die
  Kompensation nach einem fehlgeschlagenen Upload oder Löschen nicht
  abgeschlossen werden, bleibt die Zeile `processing` oder `deleting` und
  behält ihren Platz; der Recovery-Sweep versucht die Bereinigung später
  erneut.
- **Operationsfristen sind Budgets, keine Antwortgarantien.** Ingestion,
  Löschung, Bereinigung und Parsergrößen werden unter `documents` konfiguriert.
  Proxy-Timeouts müssen über Ingestion plus Bereinigung hinaus Luft lassen.
  Siehe [Dokumente](../operations/documents.md).

## Verwandte Seiten

- [Virtuelles Dateisystem](../../development/virtual-file-system.md) — für Agenten sichtbare
  Pfade und Store-Layout.
- [Dokumente](../operations/documents.md) — Parser-Konfiguration, Fristen,
  Pool-Dimensionierung und Wiederherstellungseinstellungen.
- [Guardrails](../operations/guardrails.md) — Guardrail-Konfiguration und
  Zuordnung zu Dokumenten.
