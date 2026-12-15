---
title: Privacy by design
description: "How confidentiality and personal-data protection levels shape MUCGPT."
---

# Privacy by design

MUCGPT is built to handle sensitive data carefully from the start. Your
organization decides which protection levels exist, and MUCGPT shows them
consistently on chats, documents and connected services. Today the levels are
displayed; the protections described below are being introduced step by step.

## Two questions about content

Every piece of content is described by two separate questions:

- **How confidential is it?** For example, is it public or only for internal use?
- **Does it contain personal data?** For example, names, addresses or case files.

The questions are separate on purpose: a public report can contain personal
data, while an internal memo can contain none. Two answers describe the content
better than one.

## What it will mean in practice

The protections below are planned and are not enforced yet.

- **Chats** — a chat will keep its protection level. Confidential content stays
  confidential in later messages, attachments and on the canvas.
- **Documents** — uploaded documents will be checked before they are stored or
  passed on.
- **Connected services** — each connected service will state which data it may
  receive. Content that is too sensitive is only sent after you confirm, or not
  at all.
- **Assistants** — every assistant will have a defined purpose and scope.
  Sharing an assistant does not give it access to more sensitive data.
- **Models** — sensitive content will only be sent to language models that your
  organization has approved for it.

## Configurable policy

::: warning Planned
Configurable policies and risk-appropriate safeguards are still in development.
Today the levels are configured and displayed centrally; enforcement follows
step by step.

Your organization defines in a policy how the different protection levels are
handled: for example, which level applies to a chat, a document or an assistant,
and what happens when content crosses a boundary.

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
:::

## Current status

The levels already exist and can be displayed. Configurable policies and
risk-appropriate safeguards are being rolled out step by step. Administrators
find the configuration under [Data protection
levels](../operations/data-protection-policies.md).
