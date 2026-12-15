---
title: Canvas
description: "Configure the canvas HTML whitelist, content limits, and image domains for exports."
---

# Canvas

The canvas supports GFM markdown plus a small allowlist of raw HTML tags, and it is bounded by two content limits.

## HTML whitelist

GFM cannot express a few formatting needs, so the canvas allows a small allowlist of raw HTML tags (default: `<u>` for underline — users get a toolbar button, agents may write `<u>text</u>`):

```yaml
canvas_allowed_html_tags: ["u"] # default; [] disables raw HTML entirely
```

The list is exposed to the frontend via `/config`, embeds the allowed tags into the `canvas_write`/`canvas_edit` tool descriptions, and the frontend sanitizer escapes every other raw HTML tag to literal text. Tags may not carry attributes. Entries must be lowercase plain tag names — and must be part of the release's supported set (`SUPPORTED_CANVAS_HTML_TAGS` in `mucgpt-core-service/app/config/settings.py`, mirroring `CANVAS_SUPPORTED_HTML_TAGS` in `mucgpt-frontend/src/components/Canvas/canvasHtmlWhitelist.ts`): the config may only **restrict**, never extend — a tag the editor schema does not understand cannot be rendered, serialized, or exported, so referencing one fails core startup. Extending the whitelist requires a core+frontend release.

## Content limits

Two limits bound the canvas, measured in characters:

```yaml
canvas_content_max_chars: 262144 # default 256 × 1024 — persisted content and agent interaction
canvas_editor_max_chars: 524288 # default 512 × 1024 — editor input limit
```

- `canvas_content_max_chars`: cap for content persisted with the conversation and for agent interaction. `canvas_write` and `canvas_edit` reject changes that would exceed it; they do not clip the agent's output. Manually entered content may temporarily exceed it up to the editor limit. While over the cap, the current document remains visible and exportable in the editor but is not saved, and the agent's canvas tools refuse to operate on the truncated request.
- `canvas_editor_max_chars`: editor input limit. Longer pastes are clipped to this value.

The warning threshold is 95 % of the content limit: above it the editor warns and greys out the overflow. A full `canvas_read` returns at most the first 95 % of the content limit, but a targeted `canvas_read` around the cursor can read a window of up to 1,500 characters on either side, including text in the greyed region, as long as the document stays within the content limit. Once the document exceeds that limit, the agent's canvas tools refuse to operate on the partial request. Both values must be positive; configs are validated at startup.

## Image domains for exports

`allowed_link_domains` (see `config.yaml.example`) also governs canvas images: hosts on the list load their images without per-image approval, and the export backend fetches their images server-side during PDF/Word export. Images from other hosts can only be embedded when the browser can download them itself — many image hosts do not allow that — and then degrade to their `alt (url)` text in the export (the UI reports this). Add the hosts of images that should reliably survive an export to `allowed_link_domains`.

See also: [Settings overview](./feature-overview.md) lists every operator setting and the page that documents it.
