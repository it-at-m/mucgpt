---
title: AI governance & compliance
description: How MUCGPT screens assistant prompts for EU AI Act high-risk use cases and routes findings to legal review.
---

# AI governance & compliance

MUCGPT includes an optional governance workflow for screening assistant system
prompts against selected EU AI Act high-risk use cases. It supports review and
accountability when assistants are created or changed.

The screening is advisory. It does not make a legal determination, replace
qualified legal review, or guarantee that an assistant is compliant.

## What the check does

When an assistant is created or its system prompt changes, the configured
screening evaluates the prompt against four categories:

- migration, asylum, and border control;
- access to essential public services;
- employment and workforce decisions;
- education and vocational training.

Each category produces a finding of `passed` or `high_risk_detected`. A failed
model call produces `error`; a submitted `error` result is rejected whether
strict verification is enabled or disabled. Strict mode also blocks saving when
the required result is missing or cannot be verified. The core-service adds a
SHA-256 hash of the exact system prompt to its result. The assistant-service
enforces that binding and requires a new check after wording changes only when
`compliance_require_verification` is enabled. When it is `false` — as in
`mucgpt-assistant-service/config.yaml.example` — neither the hash comparison nor
the recheck is enforced server-side.

## Review and accountability

Assistant versions are immutable. The screening result and lifecycle state are
stored on the version that was checked.

- A version without a high-risk finding can be used according to normal access
  rules.
- A version with a high-risk finding is placed in a review queue for
  administrators or legal reviewers when legal review is enabled. Reviewers
  explicitly approve or deactivate it and record a reason.
- A version whose check failed cannot be saved as verified.
- Administrators can also deactivate an active assistant when misuse or a
  withdrawn approval becomes known.

The workflow should be supplemented with organizational policy, risk
assessment, data protection review, human oversight, and any required legal
controls. The screening evaluates the system prompt only — not future inputs,
outputs, tools, or actual use.

## For operators

Configuration, verification rules, the full process diagrams, the version
lifecycle, and operational responsibilities are documented in the
[AI governance and compliance guide](../operations/ai-governance.md).
