---
title: Guardrails
description: "Configure sensitive-content guardrails and their current document attachment."
---

# Guardrails

Guardrails check content at defined points in MUCGPT. They are configured once
in the central `guardrails` section and activated where they apply by referencing
their IDs. Currently, the document library is the only supported attachment
point, and `sensitive_content` is the available guardrail.

## Sensitive-content guardrail

The `sensitive_content` guardrail scans extracted document text for likely
personal data and secrets. It uses patterns and checksums; it does **not** detect
names or street addresses, and it cannot prove that personal data is absent.
Treat findings as review guidance, not as a complete privacy assessment.

| Categories                                                                                                                              | Category IDs                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Email addresses, phone numbers, IBANs, credit-card numbers, tax IDs, social-security numbers, identity-document numbers, dates of birth | `email`, `phone`, `iban`, `credit_card`, `tax_id`, `social_security_number`, `id_document_number`, `date_of_birth` |
| Private keys, access tokens, JWTs, connection strings, credential assignments, high-entropy secrets                                     | `private_key`, `access_token`, `jwt`, `connection_string`, `credential_assignment`, `high_entropy_secret`          |

The scan report stores finding categories and text offsets, not matched values.
The document text itself remains in the document review flow. Scanning runs after
text extraction and again when a reviewer edits or redacts text. A scan failure
prevents that revision from being published.

Every upload still requires owner review and confirmation before it can be
attached to a chat, including when the scan is disabled or reports no findings.
See [Documents](./documents.md#document-review-and-sensitive-content-guardrails)
for the review workflow.

## Configuration

Define the guardrail at the top level and attach it to documents by ID:

```yaml
guardrails:
    sensitive_content:
        enabled: true
        # Ignore these email domains, including their subdomains.
        ignored_email_domains: ["muenchen.de"]
        # Valid IDs are listed above; for example, omit phone-number findings.
        disabled_categories: []

documents:
    guardrails:
        - sensitive_content
```

`enabled` controls whether this guardrail scans. `ignored_email_domains` only
affects email findings. `disabled_categories` accepts the category IDs in the
table above. By default the `sensitive_content` guardrail is enabled and attached
to documents. To stop document scanning, either set `enabled: false` or remove
the attachment with `documents.guardrails: []`. This does not remove the required
owner review step.

Only one document guardrail can be attached currently. Additional attachment
points and guardrail types are not yet implemented.

### Environment overrides

Nested core settings can be overridden with the standard `MUCGPT_CORE_` prefix:

```bash
MUCGPT_CORE_GUARDRAILS__SENSITIVE_CONTENT__ENABLED=false
MUCGPT_CORE_GUARDRAILS__SENSITIVE_CONTENT__IGNORED_EMAIL_DOMAINS='["muenchen.de"]'
MUCGPT_CORE_DOCUMENTS__GUARDRAILS='[]'
```

See [Configuration](./configuration.md) for source priority and secret handling.

### Migrating existing configuration

Move the `sensitive_content` definition from inside `documents.guardrails` to
the top-level `guardrails` section, then leave only its ID under `documents`:

```yaml
guardrails:
    sensitive_content:
        enabled: true
        ignored_email_domains: ["muenchen.de"]
        disabled_categories: []

documents:
    guardrails: [sensitive_content]
```

Legacy document-local guardrail definitions are rejected at startup with a
migration message. Documents uploaded before scanning was enabled are not
scanned retroactively.
