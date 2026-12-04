---
title: Documents
---

# Documents

Document upload, parsing, sensitive-content guardrails, and the virtual
filesystem the agent receives selected documents through.

## Document Parsing Configuration (YAML)

The core service supports extracting text and structure from uploaded documents using an optional parser. Configure the document parser in `core.config.yaml`. By default, document parsing is disabled (`parser_backend: "none"`).

Currently, Xberg is the only supported parser backend. To enable it, set the parser backend to `"xberg"` and configure the URL and timeout:

```yaml
parser_backend: "xberg" # Default is "none"
xberg_url: "http://xberg-full:8000"
xberg_timeout: 120.0
```

Where:

- `parser_backend`: Defines the parser used (`none` to disable, or `xberg`).
- `xberg_url`: Points to your Xberg parsing service.
- `xberg_timeout`: HTTP inactivity timeout in seconds for one parser request.
- `parse_timeout`: Total wall-clock limit in seconds for one `/v1/parse`
  request (default 180). Document-library uploads are bounded by
  `documents.ingestion_timeout` instead. A parser response larger than
  `documents.parser_response_max_bytes` is reported as an upstream `502`.

## Document operation deadlines

The `documents` settings bound document-library ingestion and deletion with
one deadline per operation:

- `ingestion_timeout` covers the whole upload: size validation, lock acquisition,
  catalog reservation, parsing and scanning, storage, and publication. The
  default is 300 seconds; size it from observed upload times with headroom.
- `deletion_timeout` covers ownership checks, lock acquisition, catalog updates,
  and removal of all document storage keys. The default is 90 seconds.
- `cleanup_timeout` bounds compensation after a failed or timed-out upload. It
  is additional to `ingestion_timeout`, so a timed-out upload can take up to
  `ingestion_timeout + cleanup_timeout` to return an error. The default is 60
  seconds.
- `parser_response_max_bytes` caps the response body read from Xberg. The
  `xberg_timeout` setting is an HTTP inactivity timeout; the whole upload is
  bounded by `ingestion_timeout`.

An ingestion body write and its catalog-state check share one PostgreSQL
transaction. Deletion and recovery serialize with that write: they cannot remove
the row while a body write that already passed the check is still in flight, and
a later write is rejected once the row stops being `processing`. After a timeout,
the hidden row may remain `processing` or `deleting`; either state retains its
quota slot until cleanup succeeds.

Keep `ingestion_timeout + cleanup_timeout` below the timeout of any proxy or
ingress in front of core, so the client connection does not expire before the
service finishes bounded cleanup. The dedicated PostgreSQL advisory-lock
connection and query each have a fixed 10-second timeout.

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
on the next sweep. Stale `processing` rows are first moved to `deleting` and then
cleaned like a failed upload. The catalog row lock also fences a write that has
already outlived its request's advisory lock. Recovery deletes only keys that
belong to the row's own document; malformed or foreign keys are logged and left
untouched. Slots are released only after every known body delete succeeded, so a
persistent store failure keeps the row and leaves the next attempt to a later
sweep.

Sweeps log a summary when they examined any row, and per-row failures log the
document ID and the exception. Recovery does not need the parser, so it also
works when `parser_backend: "none"`.

## PostgreSQL connections and pool diagnostics

The core service runs one process per container and keeps three PostgreSQL
resources, all configured under `db`:

| Resource                        | Sessions                                   | `application_name`      |
| ------------------------------- | ------------------------------------------ | ----------------------- |
| Document store pool             | `pool_min_size` … `pool_max_size` (4 … 20) | `mucgpt-document-store` |
| Conversation persistence pool   | `pool_min_size` … `pool_max_size`          | `mucgpt-conversations`  |
| Catalog engine (SQLAlchemy)     | 5 pooled + 10 overflow                     | `mucgpt-catalog`        |
| Document advisory-lock sessions | one per running document operation         | `mucgpt-document-lock`  |

- `pool_max_size` (default 20) and `pool_min_size` (default 4) size both psycopg
  pools. Total capacity is per replica, so with two replicas the pools alone can
  hold 80 sessions. Keep the sum across replicas, including unpooled lock
  sessions, below the server's `max_connections`.
- `pool_timeout` (default 30) is how long an operation waits for a pooled
  connection before it fails. Lower it to fail faster, but not below the time a
  healthy database needs to hand out a connection.
- `connect_timeout` (default 10) bounds one connect attempt so a pool worker
  cannot hang forever and silently shrink the pool.

When an operation cannot obtain a connection from the document store pool within
`pool_timeout`, the core service logs an error with the operation name and the
live pool counters (`pool_size`, `pool_available`, `requests_waiting`,
`requests_errors`, …). That distinguishes a saturated pool from an unreachable
database without inspecting document contents. The counters appear only on the
failure path; use `pg_stat_activity` for a live view, filtered by the
`application_name` values above.

## Personal data and secret warnings for documents

After extraction, the core service scans each uploaded document for likely
personal data (IBAN, Steuer-ID, Sozialversicherungsnummer, ID card numbers,
credit cards, dates of birth, email addresses, phone numbers) and secrets
(private keys, access tokens, JWTs, connection strings, credential
assignments). Detection uses patterns plus checksums; it does not detect names
or addresses. The scan report stores categories and counts. Matched values stay in the document itself.

A flagged upload returns HTTP 409 with code `guardrail_confirmation_required` and `guardrail: "sensitive_content"`, then releases the quota reservation. The warning lists the categories. Selecting **Save document** resubmits the file with its confirmation fingerprint. The service scans again before storing the text and recording the confirmation time. The library and attached document retain a badge, and the owner can reuse the document in another chat without confirming again. Cancelling leaves the file unsaved. A scanner failure returns HTTP 503 and can be retried. Apply core database migrations before rolling out the service and frontend.

Configure the document-local guardrail under `documents.guardrails.sensitive_content`:

```yaml
documents:
    guardrails:
        sensitive_content:
            enabled: true # scan new uploads
            ignored_email_domains: ["muenchen.de"]
            disabled_categories: [] # e.g. ["phone"]
```

Documents uploaded before the scan existed, or while it was disabled, are not
flagged.

## Virtual filesystem for selected documents

After a document is uploaded and parsed, its extracted text is stored in the
core service's PostgreSQL-backed file store. When a chat request selects one or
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
