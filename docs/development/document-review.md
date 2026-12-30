---
title: Document review pipeline
description: How uploaded documents are parsed, reviewed for sensitive content, published, recovered, and exposed to the agent.
---

# Document review pipeline

Uploaded documents are not attached to a chat immediately. They pass through
server-side parsing, a mandatory owner review, and optional sensitive-content
guardrails before they become `ready`. Only then can the agent read the
extracted text through the read-only `/documents/` mount.

## Flow

```text
Upload (POST /v1/documents)
  -> validate filename, classifications, and declared size
  -> select configured parser
     -> parser_backend=none: return 503 (no library slot reserved)
  -> validate/read upload under byte limit
  -> advisory lock for new document UUID
  -> reserve library slot (processing)
  -> parse with configured backend (Xberg)
  -> scan text with enabled guardrails
  -> store extracted text under a private draft revision key
  -> 202 pending_review

Owner review
  -> edit plain text and resolve guardrail findings
  -> rerun guardrails for the edited revision
  -> confirm exact revision

Publish
  -> status ready
  -> bounded excerpt stored in catalog for prompt context
  -> document becomes attachable to chat turns

Chat turn
  -> request carries document_ids for selected ready documents
  -> server revalidates ownership and readiness on every turn
  -> DocumentBackend exposes selected texts at /documents/<uuid>.txt
  -> ContextMiddleware appends the attached-document list to the system prompt
```

The original binary is never stored in the document store. Extracted text is
first persisted as a private review draft and becomes published text only after
the owner reviews and confirms it. The virtual filesystem reference in
[Virtual file system](./virtual-file-system.md) describes the mount, store
namespace, and path helpers.

## Key code

- `app/api/routers/document_router.py` — upload, review, list, and delete
  endpoints.
- `app/core/document_service.py` — `DocumentIngestionService` (upload and
  review), `DocumentLibraryService` (listing and deletion), and
  `DocumentService` (resolves the documents attached to a turn).
- `app/guardrails/` — sensitive-content scanning used before and during review.
- `app/core/virtual_file_system_helper.py`, `app/core/document_backend.py`,
  `app/core/document_context.py` — store namespaces, agent mount, prompt block.
- `app/database/document_repo.py` — catalog rows, ten library slots per user,
  and status transitions.
- `app/database/document_lock.py` — per-document PostgreSQL advisory lock used
  by ingestion, deletion, and recovery.
- `app/core/document_recovery.py` — periodic sweep for stale `processing` and
  `deleting` rows.
- `migrations/versions/0002_documents_and_store.py` — `documents` catalog and
  LangGraph `store` tables.

## Invariants to preserve

- **Slots are not freed early.** Every row occupies one of ten slots, including
  `processing`, `pending_review`, and `deleting`. A slot is released only after
  every stored body has been deleted.
- **Pending text is private.** It is stored under an immutable draft key and is
  reachable only through owner-only review endpoints; it is never visible to the
  agent or other users.
- **The confirmed revision is the contract.** The owner confirms a specific
  revision after any edits and guardrail findings. Publication records that
  revision; later edits require a new review.
- **Every turn revalidates attachments.** A document attached to a chat is
  checked again for ownership and `ready` state; it cannot be attached based on
  stale client state.
- **Writes and deletion serialize.** Ingestion holds the document advisory lock
  and commits the body write together with its catalog-state check. Deletion
  and recovery also take the lock, so they cannot remove a row while an
  in-flight write has already passed the state check.
- **A late review write changes nothing.** Every review step also checks the
  catalog row in the transaction that writes the text. If a request timed out
  and the owner has edited or released the document since, its write is rejected.
- **Failures keep the row until cleanup succeeds.** If compensation after a
  failed upload or delete cannot complete, the row remains `processing` or
  `deleting` and keeps its slot; the recovery sweep retries cleanup later.
- **Operation deadlines are budgets, not response guarantees.** Ingestion,
  deletion, cleanup, and parser response sizes are configured under
  `documents`. Proxy timeouts must leave headroom above ingestion plus cleanup.
  See [Documents](../operations/documents.md).

## Related pages

- [Virtual file system](./virtual-file-system.md) — agent-visible paths and
  store layout.
- [Documents](../operations/documents.md) — parser configuration, deadlines,
  pool sizing, and recovery settings.
- [Guardrails](../operations/guardrails.md) — guardrail configuration and
  document attachment.
