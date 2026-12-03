---
title: Privacy by design
---

# Privacy by design

Privacy in MUCGPT is a product property, not a setting bolted onto chat. A
deployment defines once how its data is protected; the same rules then apply
wherever content is handled — in chats, documents, assistants, MCP integrations
and the models behind them. Nothing has to be re-implemented per feature.

## Two independent dimensions

MUCGPT describes content along two dimensions that can be adapted centrally to
the organization's own data-protection standards:

- **Confidentiality** — how sensitive the content is with respect to disclosure.
- **Personal data** — whether the content relates to a natural person.

They are deliberately independent: a public report can contain personal data, an
internal memo can contain none. A single sensitivity scale cannot express both,
and combining them lets every surface describe what actually matters.

## Where it takes effect

The dimensions are the shared language between all parts of the product:

- **Chats** — a conversation carries its data level. Messages, attachments and
  canvas content inherit it, so confidential content is not silently treated as
  public in later turns.
- **Documents** — uploaded and extracted content is described on both
  dimensions before it is stored or passed on.
- **Models** — deployments can restrict which model endpoints may process which
  levels, so sensitive content does not reach a model that is not approved for
  it.
- **MCP interfaces** — every MCP source or tool declares the highest level it
  may receive. Content above that level needs explicit approval or is not sent.
- **Assistants** — an assistant defines the scope it may be used for. Reusing a
  shared assistant does not silently broaden the data it may handle.

Because all of these read the same centrally configured levels, a change in the
organization's rules does not drift between features.

## Central policies instead of local exceptions

Different organizations — and sometimes different legal standards within one
organization — use different protection classes. MUCGPT does not hard-code one
of them. Deployments configure their own levels and map them to the standards
they must comply with, and every surface applies the same mapping.

Central policies also cover change over time:

- Levels can be retired without deleting history: existing content stays
  readable and keeps its original assignment.
- Removed or unknown levels are shown as unconfigured instead of being silently
  downgraded to a lower level.
- Titles, descriptions, icons and colors can change without touching stored
  data, because levels are referenced by a stable identifier.

## Reducing the risk of data leakage

The model is built to make data flows explicit:

- Content carries its level from chat to tool to model.
- Models and MCP interfaces declare what they may receive.
- A mismatch requires an explicit human decision or is refused.
- Missing or retired levels are never interpreted as "safe".
- One central configuration change applies everywhere, avoiding per-feature
  exceptions that are easy to miss.

## Current status

The central levels are available today and exposed to clients through `GET
/config`. Enforcing them in documents, chats, MCP sources, models and
assistants is introduced step by step; each surface documents its behavior as it
becomes available.

Operators configure the levels under [Data protection
policies](/operations/data-protection-policies). The [AI governance
workflow](/ai-governance) complements this with compliance screening for
assistant prompts.
