---
title: Privacy by design
---

# Privacy by design

MUCGPT treats privacy as a product property, not as an afterthought. Content is
described along two independent dimensions that are visible to users and
configurable per deployment:

- **Confidentiality** — how sensitive the content is with respect to disclosure.
- **Personal data** — whether the content relates to a natural person.

Deployments define the levels of both dimensions centrally in the core service.
The same levels are intended to apply consistently wherever content is handled:
documents, chats, MCP sources, and assistants.

::: info Current status
The levels are configurable and exposed to clients through `GET /config`.
Using them to classify and gate documents, chats, MCP sources and assistants is
introduced in follow-up releases.
:::

## Why two independent dimensions

A single sensitivity scale cannot describe every case. A public statistical
report can contain personal data; an internal memo can contain none. Combining
confidentiality and personal data separately lets each surface communicate what
actually matters for its content, and lets MUCGPT apply the right safeguards
instead of guessing from one number.

## Levels

Each dimension is a list of levels. A level is more than a number:

| Field         | Required | Description                                                                                                           |
| ------------- | -------- | --------------------------------------------------------------------------------------------------------------------- |
| `id`          | yes      | Stable lowercase slug, unique within the dimension. Used by stored classifications and other configuration.           |
| `value`       | yes      | Non-negative integer rank, unique within the dimension. Higher means more sensitive. Never reuse a value.             |
| `title`       | yes      | Level name shown to users. Rendered verbatim; it is **not** translated.                                               |
| `description` | no       | Longer explanation, shown verbatim.                                                                                   |
| `info_url`    | no       | Absolute `http(s)` link to guidance about the level.                                                                  |
| `icon`        | no       | Fluent icon slug (e.g. `lock-closed`, `shield`, `person`). Unknown slugs fall back to the frontend's default icon.    |
| `color`       | no       | Semantic color role: `neutral` (default), `info`, `success`, `warning`, `danger` or `brand`. Raw colors are rejected. |
| `supported`   | no       | Defaults to `true`. `false` retires a level without deleting it (see below).                                          |

There are **no built-in levels**: a dimension without configured levels is
reported as "not configured", and nothing is inferred. Every deployment decides
which levels exist, what they mean, and how they are presented.

## Configuration

Levels are configured in the core service YAML. The example below uses
fictional sample values.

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

The whole section can also be provided as a JSON object via the environment
variable `MUCGPT_CORE_CLASSIFICATIONS`; nested list entries cannot be overridden
individually.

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

- `id` is the **identity**. Stored classifications and other configuration
  reference a level by `id`. Titles, descriptions, icons, colors and the list
  order can change without affecting stored data.
- `value` is the **rank**. It defines ordering and comparisons such as "this
  tool may receive data up to level X". Values must be unique and must never be
  reused for a different meaning, even after a level is retired.
- Renumbering shifts the rank of persisted classifications. Only do it with a
  data migration if stored values exist.
- Removing a level leaves stored classifications pointing at an `id` no longer
  in the catalog. Clients must render such values as unconfigured instead of
  falling back to another level. Prefer `supported: false` over deletion.

`supported: false` keeps a level readable for existing classifications but
excludes it from new assignments and from processing that requires an
explicitly approved level.

## Assistant service

The assistant service does not consume the levels yet. When it does, the same
configuration shape is intended to be reused; the sharing mechanism (duplicated
configuration, a shared config file, or a core endpoint) will be decided in that
change.
