---
title: Browser chat migration
description: The temporary import path for chats that previously lived only in the browser (IndexedDB).
---

# Browser chat migration

Before chats were persisted server-side, conversations lived only in the
browser (IndexedDB). This temporary flow imports those chats into the account
the next time the user opens MUCGPT.

The whole feature is temporary. The backend module `app/chat_migration/` and
the frontend folder `src/service/chatMigration/` are to be removed together
with the lines marked `TODO: remove after the browser chat migration` once the
migration window is over.

## Flow

- The frontend discovers browser-only chats and posts them one by one to
  `POST /v1/conversations/import`.
- The request carries a conversation id and its message history. The import is
  idempotent: repeating it for an already imported chat returns `skipped`.
- Chats whose answers all failed stay in the browser and are not migrated.
- The import writes both the LangGraph checkpoint (through the same
  `FencedPostgresSaver`) and the `chats` ownership row, so the conversation
  behaves like a persisted chat afterwards.
- A small internal LangGraph graph is used only to write state through the
  checkpointer during import; it never runs an agent.

## Concurrency and safety

The flow shares the conversation run lock with live chat turns so an import
cannot race a running chat. It also bounds concurrent imports across all core
instances using a small number of Redis-backed leases:

- `chat_migration_max_concurrent_imports` controls the number of slots.
- `chat_migration_slot_ttl_seconds` controls the lease duration; long imports
  renew the lease.
- A busy conversation returns `423` with a retry delay, exhausted capacity
  returns `429`, and a lost lease returns `503`.

An import that runs into another user’s conversation id or a deleted
conversation raises a conflict and leaves the chat local. Activity timestamps
from the browser are clamped to the current time so a clock running ahead
cannot pin an imported chat to the top forever.

## Key code

- `app/chat_migration/router.py` — HTTP route, conversation lock, import slots.
- `app/chat_migration/service.py` — idempotent import into checkpoint and
  `chats` table.
- `app/chat_migration/models.py` — request and result schemas.
- Frontend `src/service/chatMigration/` — discovers local chats, invokes the
  import, and retries transient failures.

The persistence guarantees this flow relies on are described in
[Conversation persistence](./conversation-persistence.md).
