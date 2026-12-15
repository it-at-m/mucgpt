---
title: Data protection levels
description: "Configure confidentiality and personal-data protection levels shown across MUCGPT."
---

# Data protection levels

MUCGPT lets deployments define their data-protection levels centrally in the
core service. The same levels are exposed to clients through `GET /config` and
are the basis for handling documents, chats, MCP sources and assistants.

This page documents the configuration. For the product model behind it, see
[Privacy by design](../product/privacy-by-design.md).

## Configuration

Levels are configured in the core service YAML. There are **no built-in
levels**: a dimension without configured levels is "not configured" and is
reported as an empty list; nothing is inferred. The example below uses fictional
sample values.

```yaml
classifications:
    confidentiality:
        levels:
            - id: "public"
              value: 0
              title: "Public"
              description: "Data that is approved for publication."
              info_url: "https://intranet.example.org/data-classification#public"
              icon: "globe"
              color: "neutral"
              supported: true
            - id: "internal"
              value: 1
              title: "Internal"
              description: "Data for internal use only."
              info_url: "https://intranet.example.org/data-classification#internal"
              icon: "shield"
              color: "info"
              supported: true
    personal_data:
        levels:
            - id: "none"
              value: 0
              title: "No personal data"
              description: "Content that does not relate to a natural person."
              info_url: "https://intranet.example.org/privacy#none"
              icon: "person"
              color: "neutral"
              supported: true
            - id: "personal"
              value: 1
              title: "Personal data"
              description: "Content that relates to a natural person."
              info_url: "https://intranet.example.org/privacy#personal-data"
              icon: "person"
              color: "warning"
              supported: true
```

The section can also be overridden via the environment variable
`MUCGPT_CORE_CLASSIFICATIONS` (JSON object). Its keys merge with the YAML
section: `{}` keeps every configured level, and a dimension key replaces only
that dimension's `levels` list. To clear both dimensions, set both lists to
empty. Individual list entries cannot be overridden separately.

### Catalog snapshots and change handling

At startup the core service stores the configured catalog as an immutable
snapshot. A snapshot is identified by the catalog's **meaning**: which levels
exist, their `id`, their `value` (rank) and their `supported` flag. Titles,
descriptions, `info_url`, icons, colors and the list order are presentation.
Changing them does not create a snapshot, never affects stored classifications
and needs no migration.

Snapshots keep stored classifications interpretable: a consumer records the
snapshot it classified against and resolves that catalog later. `/config`
serves the catalog of the running deployment, so a rollout may briefly show
different labels on different replicas.

There is no generation counter and no activation step. Registration is
idempotent across replicas and restarts, and rolling back the configuration is
an ordinary configuration rollback that resolves an existing snapshot again.

Adding a level is additive and never invalidates stored data; the service logs
the added ids. Removing a level, changing its rank or retiring it changes what
stored assignments mean. Those cases are logged at startup, and consumers must
treat such assignments as unconfigured or unavailable until the affected data is
classified again. Documents whose **final** classification uses a removed,
retired or re-ranked level become unavailable for attachment; historical
snapshots stay available and the service never substitutes another level. The
owning user reclassifies such a document by starting a new review and selecting
a supported replacement, which is recorded with the active snapshot; see
[Document classification](./documents.md#document-classification). Until then
the document stays stored but unattachable. Consequently, prepare a catalog
change before rolling it out: check which documents a removal, retirement or
rank change affects, because they need an owner review afterwards. The service
offers no administrative override, and an unattachable document must not be
mistaken for data loss. Prefer `supported: false` over deleting a level:
existing assignments stay readable and keep their meaning, and only new
assignments are blocked. Retirement does not preserve attachment eligibility: a
document whose **final** classification uses a retired level becomes
unattachable until its owner reclassifies it, so check affected documents before
retiring a level. Delete the level id only once no stored assignment references
it.

## Level properties

| Field         | Required | Description                                                                                                                                                                  |
| ------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | yes      | Stable lowercase slug, unique within the dimension. Used by stored level assignments and other configuration.                                                                |
| `value`       | yes      | Non-negative integer rank, unique within the dimension and at most 9007199254740991 (the largest JavaScript-safe integer). Higher means more sensitive. Never reuse a value. |
| `title`       | yes      | Level name shown to users. Rendered verbatim; it is **not** translated.                                                                                                      |
| `description` | no       | Longer explanation, shown verbatim.                                                                                                                                          |
| `info_url`    | no       | Absolute `http(s)` link to guidance about the level.                                                                                                                         |
| `icon`        | no       | Fluent icon slug (e.g. `lock-closed`, `shield`, `person`). Unknown slugs fall back to the frontend's default icon.                                                           |
| `color`       | no       | Semantic color role: `neutral` (default), `info`, `success`, `warning`, `danger` or `brand`. Raw colors are rejected.                                                        |
| `supported`   | no       | Defaults to `true`. `false` retires a level without deleting it (see below).                                                                                                 |

## Validation

Validation fails core startup for:

- duplicate `id` or `value` within a dimension,
- a configured dimension in which no level has `supported: true`,
- a non-slug `id` or `icon`,
- an empty `title`, an over-long title/description, or a non-http(s) `info_url`,
- unknown properties (typos).

## API

`GET /api/backend/v1/config` exposes both dimensions, ordered by `value`:

```json
{
    "classifications": {
        "confidentiality": {
            "levels": [
                {
                    "id": "public",
                    "value": 0,
                    "title": "Public",
                    "description": "Data that is approved for publication.",
                    "info_url": "https://intranet.example.org/data-classification#public",
                    "icon": "globe",
                    "color": "neutral",
                    "supported": true
                }
            ]
        },
        "personal_data": { "levels": [] }
    }
}
```

Clients must treat the field as optional and tolerate empty level lists.

## Identity, ordering and changes over time

- `id` is the **identity**. Stored level assignments and other configuration
  reference a level by `id`. Titles, descriptions, icons, colors and the list
  order can change without affecting stored data.
- `value` is the **rank**. It defines ordering and comparisons such as "this
  tool may receive data up to level X". Never change the rank of an existing
  level ID: create a new ID for a different rank, because stored assignments
  keep their meaning only while the rank stays stable. Values must be unique and
  must never be reused for a different meaning, even after a level is retired.
- Removing a level leaves stored assignments pointing at an `id` no longer in
  the catalog. Clients must render such values as unconfigured instead of
  falling back to another level. Prefer `supported: false` over deletion.

`supported: false` keeps a level readable for existing assignments but excludes
it from new final assignments and from processing that requires an explicitly
approved level. Document uploads are an exception: an unsupported personal-data
source level may be selected so the owner can remove that data during review.
The parser and temporary review storage must be approved for every configured
personal-data source level; see [Document classification](./documents.md#document-classification).

## Assistant service

The assistant service does not consume the levels yet. When it does, the same
configuration shape is intended to be reused; the sharing mechanism (duplicated
configuration, a shared config file, or a core endpoint) will be decided in that
change.

See also: [Settings overview](./feature-overview.md) lists every operator setting and the page that documents it.
