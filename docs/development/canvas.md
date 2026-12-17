---
title: Canvas
description: How the agent tools, server persistence, review flow, and versions work together for the collaborative canvas.
---

# Canvas

The canvas is a rich-text document attached to a conversation. Users edit it in
the frontend, and the agent reads and changes it through dedicated tools. Every
agent change to existing content is reviewable and keeps before/after versions.

## Agent side

The canvas tools are local tools in
`mucgpt-core-service/app/agent/tools/canvas.py`:

- `canvas_read` returns the document or a window around the cursor or highlighted
  passage. It also reports the current selection. Canvas content is treated as
  untrusted user data in the tool description.
- `canvas_write` replaces the entire document. It is intended for explicit full
  rewrites and rejects content over the configured content limit.
- `canvas_edit` replaces an exact `old_text` match with `new_text`, preferring
  it over a full rewrite for smaller changes.
- All canvas chunks stream under the single stream name `Canvas`, so the
  activity timeline and frontend rendering stay uniform. The tool group is
  exposed in the tool picker as `Canvas`.

The canvas content is part of the graph state and is injected into the tools via
`InjectedState("canvas")`. The tool results enter the model context only through
`canvas_read`. Editing the document does not replace earlier read results; the
next successful `canvas_read` replaces the previous read results in context.

## Persistence

Canvas content is saved with the conversation:

- Autosave uses `PUT /v1/conversations/{conversation_id}/canvas`.
- Reads use `GET /v1/conversations/{conversation_id}/canvas`.
- Versions and review history are handled by the revisions routes in
  `app/api/routers/chat_router.py` and `app/database/canvas_repo.py`.
- A persisted chat turn also carries the canvas state; a truncated canvas
  (editor content beyond the persistence limit) is not persisted as a partial
  document.
- Canvas writes are stored together with the conversation ownership checks;
  deletion of a conversation cascades to its canvas rows.

Configured limits and the HTML whitelist are described in
[Canvas configuration](../operations/canvas-whitelist.md). The core validates
the allowlist at startup and exposes it to the frontend through `/config`.

## Frontend side

The editor, review, and version UI lives in
`mucgpt-frontend/src/components/Canvas/`:

- `CanvasEditor.tsx` — editor surface; locks while the agent is working and
  renders agent changes inline.
- `canvasDiff.ts`, `canvasDiffReview.ts` — compute and
  render changed phrases with accept/reject actions.
- `CanvasVersionsDrawer.tsx`, `canvasDiffMarkup.ts` — manual and automatic
  version history, diff display, and non-destructive restore.
- `canvasLimits.ts`, `canvasTextLimit.ts` — enforce warning and hard content
  limits.
- `canvasLinkPolicy.ts`, `canvasLinkNeutralization.ts`, `canvasImage.tsx` —
  sanitize links, apply the domain allowlist, and handle image approval and
  export.
- `canvasDraft.ts` — browser-local draft for text typed before a chat exists.

Agent changes to existing content are presented for review; unreviewed changes
are accepted automatically on the next agent write. Submitting another chat
message also accepts all pending changes, even if the agent does not write to
the canvas during that run. An agent write into an empty canvas is applied
directly. Every agent change of existing content keeps the state before and
after the change, and manual restores are also stored as versions.

## Seeking through the document

The canvas is bounded by two character limits (see
[Canvas configuration](../operations/canvas-whitelist.md#content-limits)):

- `canvas_content_max_chars` caps persisted content and agent interaction.
- `canvas_editor_max_chars` caps editor input, clipping longer pastes.

Above 95 % of the content limit the editor warns and greys out overflow. A full
`canvas_read` returns at most the first 95 % of the content limit; a targeted
read around the cursor can reach into the greyed region while the document
remains within the content limit. Once the content exceeds the limit, canvas
tools refuse to operate on the partial request and the document is not saved
with the conversation.

## Related pages

- [AG-UI streaming](./ag-ui-streaming.md) — how tool and canvas chunks reach
  the frontend.
- [Virtual file system](./virtual-file-system.md) — the other agent-visible
  file surface (`/documents/`).
- [Canvas export and whitelist configuration](../operations/canvas-whitelist.md).
