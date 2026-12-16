---
title: Documents
---

# Documents

Document upload, parsing, the mandatory owner review, sensitive-content
guardrails, and the virtual filesystem the agent receives selected documents
through.

## Document Parsing Configuration (YAML)

The core service supports extracting text and structure from uploaded documents using an optional parser. Configure the document parser in `core.config.yaml`. By default, document parsing is disabled (`parser_backend: "none"`).

Currently, Xberg is the only supported parser backend. To enable it, set the parser backend to `"xberg"` and configure the URL and timeout:

```yaml
parser_backend: "xberg" # Default is "none"
xberg_url: "http://xberg-full:8000"
xberg_timeout: 120.0
xberg_output_format: "markdown"
```

Where:

- `parser_backend`: Defines the parser used (`none` to disable, or `xberg`).
- `xberg_url`: Points to your Xberg parsing service.
- `xberg_timeout`: HTTP inactivity timeout in seconds for one parser request.
- `xberg_output_format`: Format requested from Xberg for each extraction. The
  default is `markdown`; supported values are `plain`, `markdown`, `djot`, `html`,
  `json`, and `doctags`. The request overrides Xberg's server default. Set
  `MUCGPT_CORE_XBERG_OUTPUT_FORMAT` to override the YAML. The selected format is
  recorded per new document, so changing this setting does not reinterpret
  existing documents. Earlier documents have an unknown format. Set it to `plain`
  to keep plain-text extraction for new documents and `/v1/parse` requests.
  Markdown review includes a formatted preview and, for supported documents,
  a formatted editor. Saving a formatted edit serializes Markdown and rescans it
  before review; previous finding decisions are reset and the document is not
  published. The source is unchanged until an edit is saved or transferred to
  source mode. Links, images, raw HTML and content that cannot be safely
  round-tripped are edited in source mode instead. Documents over 250,000
  UTF-16 code units also use source mode to bound browser work. Pending source edits and
  decisions must be undone before opening the formatted editor. Redactions are
  performed in source review. Other formats are shown as source text.
  Sensitive-content scanning operates on that source, not the rendered view;
  markup separating characters can prevent a pattern from being detected.
- `parse_timeout`: Deadline in seconds for one `/v1/parse` request (default
  180); a result that arrives later is rejected. Document-library uploads
  are bounded by `documents.ingestion_timeout` instead. Response decoding runs in
  a worker thread that cannot be interrupted, so the request can return after its
  deadline even though a late result is never accepted; the response cap bounds
  the work, not the elapsed time. A parser response larger than
  `documents.parser_response_max_bytes` is reported as an upstream `502`.

The legacy `/v1/parse` endpoint returns extracted text without the owner review
and classification flow. It is disabled whenever either document classification
catalog is configured; use the document library workflow instead. Multipart
uploads may already have been spooled by the ASGI server before application-level
classification validation, so this gate prevents parser dispatch but is not an
ingress guarantee that unsupported bytes never reach the service host.

## Document operation deadlines

The `documents` settings bound document-library ingestion and deletion with
one deadline per operation:

- `ingestion_timeout` covers the whole upload: size validation, lock acquisition,
  catalog reservation, parsing and scanning, storage, and publication. The
  default is 300 seconds; size it from observed upload times with headroom.
- `deletion_timeout` covers ownership checks, lock acquisition, catalog updates,
  and removal of all document storage keys. The default is 90 seconds.
- `cleanup_timeout` bounds compensation after any failure once the upload is
  reserved, including an expired ingestion deadline, a parser or store error,
  and caller cancellation. It is additional to `ingestion_timeout` rather than
  part of it, so it can also extend the response. The default is 60 seconds.
- `parser_response_max_bytes` caps the response body read from Xberg. The
  `xberg_timeout` setting is an HTTP inactivity timeout. `ingestion_timeout`
  bounds each upload stage, but the response can still take longer: a parser
  decode thread that cannot be interrupted, a database that stalls while
  finalizing, and the separate compensation budget can each extend it.

An ingestion body write and its catalog-state check share one PostgreSQL
transaction. Its pool checkout, including its connection health check, is capped
at the remaining time, and after
leasing its connection the writer bounds the write by the smaller of
`ingestion_timeout` and its remaining budget: the write task cancels itself at
that point, so a stall between statements cannot outlive it, and each statement
also carries a server-side limit. Cancelling rolls the transaction
back and releases the catalog row lock. A commit that the server stalls while
finalizing is covered by neither bound, and a writer that cannot be cancelled
keeps its row until reconciliation. Deletion and recovery serialize with that
write: they cannot remove the row while a body write that already passed the
check is still in flight, and a later write is rejected once the row stops being
`processing`. After a timeout,
the hidden row may remain `processing` or `deleting`; either state retains its
quota slot until cleanup succeeds.

Keep proxy and ingress timeouts comfortably above `ingestion_timeout +
cleanup_timeout` so the client connection usually survives bounded cleanup.
Headroom only lowers the risk: a non-interruptible parse or a dead database
connection can delay the response past any configured bound, and the service
cannot guarantee that a proxy keeps the connection open. The deadlines reject
late results and bound server-side work; they are not a promise of a maximum
response time. The dedicated PostgreSQL advisory-lock connection and query each
have a fixed 10-second timeout.

## Automatic recovery of stale document rows

Every document row occupies one of ten library slots, including rows in
`processing` or `deleting`. Cleanup therefore never frees a slot before the
stored text is gone. If the document store is unavailable, the row is retained
and the upload or deletion fails; without recovery that user would stay at the
limit even after the store recovers.

The core service sweeps for such rows and finishes them:

- `recovery_enabled` (default `true`) turns the sweeper on or off.
- `recovery_interval_seconds` (default 300) is the time between sweeps.
- `recovery_stale_after_seconds` (default 900) is how old a row must be before a
  sweep may touch it. Keep it above `cleanup_timeout` so a queued store write is
  not raced by recovery.
- `recovery_batch_size` (default 50) caps how many rows one sweep examines.

A sweep reclaims a row only after acquiring that document's advisory lock, so a
live upload or deletion is never interrupted; a busy row is skipped and retried
on a later pass. Each row is reclaimed under `deletion_timeout`, so a stalled
store delete releases the lock instead of blocking the rest of the sweep. Stale `processing` rows are first moved to `deleting` and then
cleaned like a failed upload. The catalog row lock also fences a write that has
already outlived its request's advisory lock. Recovery deletes only keys that
belong to the row's own document; malformed or foreign keys are logged and left
untouched. Slots are released only after every known body delete succeeded, so a
persistent store failure keeps the row and leaves the next attempt to a later
sweep.

The sweep window rotates: it still examines at most `recovery_batch_size` rows,
but the starting point advances between sweeps. Eligibility is fixed at the
start of each pass, so newly stale rows cannot indefinitely postpone retries of
earlier busy or failing rows. A row whose cleanup keeps failing cannot occupy
the batch forever and starve newer stale rows.

Sweeps log a summary when they examined any row, and per-row failures log the
document ID and the exception. Recovery does not need the parser, so it also
works when `parser_backend: "none"`.

## PostgreSQL pool sizing and diagnostics

The core service runs one process per container and keeps these PostgreSQL
resources, all configured under `db`:

| Resource                             | Sessions                                   | `application_name`      |
| ------------------------------------ | ------------------------------------------ | ----------------------- |
| Document store pool                  | `pool_min_size` … `pool_max_size` (4 … 20) | `mucgpt-document-store` |
| Conversation persistence pool        | `pool_min_size` … `pool_max_size`          | `mucgpt-conversations`  |
| Chats/canvas engine (SQLAlchemy)     | 5 pooled + 10 overflow                     | `mucgpt-chats`          |
| Document catalog engine (SQLAlchemy) | 5 pooled + 10 overflow                     | `mucgpt-catalog`        |
| Document advisory-lock sessions      | one per running document operation         | `mucgpt-document-lock`  |

Only the two psycopg pools follow `pool_min_size` and `pool_max_size`. Each
SQLAlchemy engine keeps its own pool at SQLAlchemy's defaults (5 pooled plus 10
overflow connections), so a reduced `pool_max_size` does not lower the catalog
or chats/canvas connection count.

Two settings bound how long a document operation waits for its PostgreSQL
connection:

- `db.pool_timeout` (default 30) is how long an operation waits for a pooled
  connection before it fails. Lower it to fail faster, but not below the time a
  healthy database needs to hand out a connection.
- `db.connect_timeout` (default 10) bounds one connect attempt so a pool worker
  cannot hang forever and silently shrink the pool.
- `db.statement_timeout` (default 60) bounds one catalog or conversation
  statement, so a lock wait or slow query cannot hold the pool forever. It does
  not cover transaction finalization: deferred constraints run at `COMMIT`
  outside the statement limit, and SQLAlchemy waits for the transaction-exit
  task even after the request is cancelled. A server that stalls while
  finalizing therefore delays the response past its deadline; only keepalives
  help when the peer itself has gone away.
- `pool_max_size` (default 20) and `pool_min_size` (default 4) size both psycopg
  pools; a `pool_min_size` above `pool_max_size` is rejected at settings load.
  Total capacity is per replica, so keep the sum across replicas, including
  unpooled lock sessions, below the server's `max_connections`.

The document store and conversation pools enable TCP keepalives
(`keepalives_idle` 60 s, `keepalives_interval` 10 s, `keepalives_count` 6), so a
connection whose peer vanished fails after about two minutes instead of holding
a pooled connection and its transaction indefinitely. A server-side statement
timeout cannot fire when the connection itself is gone.

When an operation cannot obtain a connection from the document store pool within
`pool_timeout`, the core service logs an error with the operation name and the
live pool counters (`pool_size`, `pool_available`, `requests_waiting`,
`requests_errors`, …). That distinguishes a saturated pool from an unreachable
database without inspecting document contents. The counters appear only on the
failure path; use `pg_stat_activity` for a live view, filtered by the
`application_name` values above.

## Document review and sensitive-content guardrails

After extraction, the core service scans each uploaded document for likely
personal data (IBAN, Steuer-ID, Sozialversicherungsnummer, ID card numbers,
credit cards, dates of birth, email addresses, phone numbers) and secrets
(private keys, access tokens, JWTs, connection strings, credential
assignments). Detection uses patterns plus checksums; it does not detect names
or addresses. The scan report stores categories and counts. Matched values stay in the document itself.

Every upload enters an owner-only review before it can be attached to a chat,
including documents with no findings. The owner can inspect the parsed text and
correct extraction or OCR errors in a plain-text editor; the original uploaded
binary is never changed or retained. The review shows the initial parsed text
separately from the current review text. Saving an edit requires the current
revision, validates the same UTF-8 and size limits as extraction, and reruns the
enabled document guardrails. A stale save is rejected, previous finding offsets
and decisions are discarded, and the new scan must be reviewed before
confirmation. The service records whether text was edited and the editor and
timestamp in review metadata.

### Document classification

The current frontend does not yet send document classifications. When either
catalog is configured, uploads and review confirmations require an API client
that supplies the corresponding classification IDs.

When confidentiality and/or personal-data levels are configured in the core
`classifications` catalogs, the uploader must classify the original document
before submitting it. Unknown IDs and unsupported confidentiality levels are
rejected before the parser is called. A known personal-data source level may be
unsupported: its content can be edited or redacted during review before the
owner selects a supported final level. The parser and temporary review store
must therefore be approved for **all configured personal-data source levels**,
including unsupported ones. Do not configure a level if the deployment cannot
safely process and temporarily store documents at that level.

After the owner reviews the exact extracted-text revision, they must confirm a
supported final level for each configured dimension. Source and final IDs are
stored separately with the document. Confidentiality cannot be lowered during
review; the personal-data level may change after redaction and owner review.
Classifications are checked again when publishing and whenever a document is
attached. Each document retains source and final policy-version references, and
the database keeps immutable policy snapshots. Source snapshots are kept per
dimension: a confidentiality replacement does not reinterpret an unchanged
personal-data assessment, and a dimension configured after upload is recorded
under the catalog that assessed it. When both dimensions were recorded under the
same snapshot, the document also carries that shared reference. Cosmetic changes and added
levels do not invalidate documents. Existing documents remain unclassified after
migration and must be reviewed when a relevant catalog is enabled. If a
dimension is disabled and its document text is edited during review, or if the
recorded catalog snapshot is no longer the active one, that final classification
is cleared: a stored level is only kept while the snapshot that interpreted it
is still current, so re-enabling the dimension requires a fresh classification.

Removing, retiring or re-ranking a level blocks the documents whose final
classification uses it: they stay stored and discoverable but cannot be
attached, and the service never substitutes another level. The library listing
reports `attachable` and `classification_issue` (`unclassified`, `removed`,
`retired`, `reranked`) and a review reports `source_confidentiality_usable`, so
clients can explain the state without re-implementing catalog policy. The owner
restores access by starting a new review and selecting a supported replacement
confidentiality level; after a rank change, confirming the same level again
under the new rank is enough. The replacement must not be lower than the recorded
level when the catalog still lists it; when the level was removed entirely,
any supported level is accepted because the ranks are no longer comparable. The
replacement is recorded together with the active catalog snapshot, and omitting
the final confidentiality level in that confirmation selects the replacement
automatically because both values must match. A pending upload whose recorded
source confidentiality level became unavailable cannot be published until the
owner selects a replacement the same way, or cancels the upload. Personal-data
levels need no explicit reclassification request: the final personal-data level
may differ from the source, so any supported level can be chosen at the next
review.

See [Data protection policies](./data-protection-policies.md#catalog-snapshots-and-change-handling)
for how catalog snapshots, level removal and change impact rules work.

Every pending review text is held in the authenticated owner's private
PostgreSQL-backed document store. Cancellation of a new upload deletes the
draft; cancellation of a re-review restores the existing published document.
Failed cleanup retains a tracked catalog row and storage key for retry rather
than silently freeing the quota slot. Pending reviews do not expire
automatically: they remain until the owner cancels or deletes them. Set and
document your deployment's access controls and retention policy for the parser,
database, backups, and operational logs; the application does not provide a
separate remediation TTL. The owner is responsible for ensuring that the final
classification matches the reviewed text; automated scanning is incomplete and
cannot prove that personal data has been removed.

For each current sensitive-content finding, the owner can keep it or redact it
from the extracted text. Redaction also reruns the scan and requires fresh
confirmation. Only the reviewed and confirmed text becomes attachable. Cancelling
a new upload deletes the pending document; cancelling a review of an existing
document restores its previously published version. A scanner failure returns
HTTP 503 and leaves the current revision unavailable for publication. Text edits
do not alter the source file. Apply core database migrations before rolling out
the service and frontend.

Configure the scan and its document attachment on the dedicated
[Guardrails](./guardrails.md#configuration) page.

Documents uploaded before the scan existed, or while it was disabled, are not
flagged.

The confidentiality and personal-data levels shown for uploaded documents are configured separately under [Data protection levels](./data-protection-policies.md).

## Virtual filesystem for selected documents

Once a document is reviewed and confirmed, its text is published to the core
service's PostgreSQL-backed file store. When a chat request selects one or
more documents, the agent receives them through a read-only `/documents/`
filesystem mount. The mount does not support `ls` or `glob` for path discovery.
The model must use the document paths supplied in the prompt; `read_file` and
`grep` work only with those supplied paths. The mount is scoped to the
authenticated user and to the documents selected for that request; it is not a
general document search or a writable filesystem.

The filesystem tools are Deep Agents built-ins and must be enabled for every
model that should read attachments. Add them under that model's
`deep_agent.enabled_builtin_tools` configuration:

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

If these tools are omitted, documents can still be uploaded and their excerpts
can appear in the prompt, but the model cannot access the virtual filesystem.

See also: [Settings overview](./feature-overview.md) lists every operator setting and the page that documents it.
