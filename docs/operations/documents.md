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
- `xberg_timeout`: Execution timeout in seconds.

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

If a store write is still pending when ingestion times out, the document stays
hidden in a deleting state until the write settles and cleanup can safely remove
its body. Cleanup failures likewise retain the row for retry rather than freeing
the quota slot while a body might remain.

Keep `ingestion_timeout + cleanup_timeout` below the timeout of any proxy or
ingress in front of core, so the client connection does not expire before the
service finishes bounded cleanup. The dedicated PostgreSQL advisory-lock
connection and query each have a fixed 10-second timeout.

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
