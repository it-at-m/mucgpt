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

## What you will see

- Labels that show the confidentiality and personal-data level of content.
- A confirmation prompt when content would leave the approved scope.
- No silent downgrade: if a level is missing or no longer offered, MUCGPT says
  so instead of treating the content as harmless.

## Configured once, applies everywhere

Your organization maintains the levels centrally. A change applies to chats,
documents, assistants and connected services at the same time — no per-feature
exceptions. Existing content keeps the level it was given.

## Current status

The levels already exist and can be displayed. The protections above are being
rolled out step by step. Administrators find the configuration under [Data
protection policies](/operations/data-protection-policies).
