---
title: Privacy by design
---

# Privacy by design

MUCGPT is built to handle sensitive data carefully from the start. Your
organization decides which protection levels exist, and MUCGPT applies them
consistently in chats, documents and connected services — so you do not have to
think about it at every step.

## Two questions about content

Every piece of content is described by two separate questions:

- **How confidential is it?** For example, is it public or only for internal use?
- **Does it contain personal data?** For example, names, addresses or case files.

The questions are separate on purpose: a public report can contain personal
data, while an internal memo can contain none. Two answers describe the content
better than one.

## What that means in practice

- **Chats** — a chat keeps its protection level. Confidential content stays
  confidential in later messages, attachments and on the canvas.
- **Documents** — uploaded documents are checked before they are stored or
  passed on.
- **Connected services** — each connected service states which data it may
  receive. Content that is too sensitive is only sent after you confirm, or not
  at all.
- **Assistants** — every assistant has a defined purpose and scope. Sharing an
  assistant does not give it access to more sensitive data.
- **Models** — sensitive content is only sent to language models that your
  organization has approved for it.

## Configurable policy

Your organization defines in a policy how the different protection levels are
handled: for example, which level applies to a chat, a document or an assistant,
and what happens when content crosses a boundary.

::: warning Planned
Configurable policies are still in development. Today the levels are configured
and displayed centrally; enforcement follows step by step.
:::

## Risk-appropriate safeguards

Depending on the risk, MUCGPT applies suitable methods to prevent data leakage,
for example:

- **Human in the loop** — a person explicitly confirms before sensitive content
  goes to a tool, a service or a model.
- **Guardrails** — checks and filters that detect and block or flag sensitive
  content.
- **Approved paths** — higher protection levels may only use models and services
  that are approved for them.

Together, these safeguards ensure that higher protection levels trigger stricter
checks.

## Current status

The levels already exist and can be displayed. Configurable policies and
risk-appropriate safeguards are being rolled out step by step. Administrators
find the configuration under [Data protection
policies](/operations/data-protection-policies).
