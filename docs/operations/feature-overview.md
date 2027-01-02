---
title: Settings overview
---

# Settings overview

Everything an operator can switch on, off or tune, and where the details live. All settings are made in `core.config.yaml` or `assistant.config.yaml` — or via environment variables with the `MUCGPT_CORE_` / `MUCGPT_ASSISTANT_` prefix (see [Configuration basics](./configuration.md)).

## Common tasks

- Add or change a language model → [Language models](./models.md)
- Connect an MCP server → [MCP](./mcp.md)
- Turn on dictation in the browser → [On-device models](./transcription.md)
- Configure confidentiality and personal-data levels → [Data protection levels](./data-protection-policies.md)
- Share assistants with departments → [LDAP](./ldap.md)
- Enable EU AI Act screening and legal review → [AI governance](./ai-governance.md)
- Turn on tracing or check service health → [Tracing & observability](./observability.md)
- Configure the database, cache, branding or support links → [Services & storage](./services.md), [Branding & links](./branding-and-links.md)

The tables list the operator-facing settings only. Internal tuning that has no user-visible effect lives with the feature it belongs to.

## Models & prompts

| Setting                                                   | Service | Default                                       | What it controls                               | Details                                |
| --------------------------------------------------------- | ------- | --------------------------------------------- | ---------------------------------------------- | -------------------------------------- |
| `providers`, `models`                                     | core    | required                                      | LLM endpoints and the models offered in the UI | [Language models](./models.md)         |
| `models[].model_info` (temperature, reasoning, vision, …) | core    | model-dependent                               | per-model behaviour and model picker metadata  | [Language models](./models.md)         |
| `fallback_reasoning_effort`                               | core    | `low`                                         | reasoning effort when a request sets none      | [Language models](./models.md)         |
| `prompts`                                                 | core    | committed fallbacks; Langfuse when configured | system instructions and generation prompts     | [Prompts](./prompts.md)                |
| `transcription_enabled`, `transcription_model`            | core    | `false` / unset                               | on-device speech-to-text dictation             | [On-device models](./transcription.md) |

## Identity & access

| Setting                              | Service         | Default  | What it controls                                   | Details                 |
| ------------------------------------ | --------------- | -------- | -------------------------------------------------- | ----------------------- |
| `sso.role`, `sso.admin_role`, claims | core, assistant | unset    | who may use MUCGPT and who may use the admin API   | [SSO & roles](./sso.md) |
| `ldap.*`                             | assistant       | disabled | department tree used to scope assistant publishing | [LDAP](./ldap.md)       |

## Connectors

| Setting                                | Service | Default                          | What it controls                             | Details         |
| -------------------------------------- | ------- | -------------------------------- | -------------------------------------------- | --------------- |
| `mcp.sources`, `mcp.cache_ttl`         | core    | no sources / 12 h                | external MCP tool servers and tool cache     | [MCP](./mcp.md) |
| `mcp.sources.*.allowed_tools`          | core    | all discovered tools             | permitted MCP tool names per source          | [MCP](./mcp.md) |
| `mcp.sources.*.run_limit`, `overrides` | core    | 10 calls per user turn, per tool | MCP tool call budgets                        | [MCP](./mcp.md) |
| `models[].deep_agent.*`                | core    | per model; `read_file`/`grep` 20 | Deep Agents built-in tools and their budgets | [MCP](./mcp.md) |

## Deployment & services

| Setting                                                                                                        | Service         | Default        | What it controls                                 | Details                                                   |
| -------------------------------------------------------------------------------------------------------------- | --------------- | -------------- | ------------------------------------------------ | --------------------------------------------------------- |
| `db.*`, `redis.*`                                                                                              | core, assistant | stack defaults | database and cache connections                   | [Services & storage](./services.md)                       |
| `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_HOST` (env only)                                       | core            | tracing off    | export execution traces to Langfuse              | [Tracing & observability](./observability.md)             |
| `env_name`, `alternative_logo`                                                                                 | core            | `MUCGPT`, off  | environment label and header logo                | [Branding & links](./branding-and-links.md)               |
| `footer_link_url`, `footer_label`, `faq_url`, `incident_report_url`, `feature_request_url`, `contact_mail_url` | core            | unset          | footer and support links                         | [Branding & links](./branding-and-links.md)               |
| `ad2image_url`, `owner_profile_url_template`, `unauthorized_user_redirect_url`, `release_notes`                | core            | unset / empty  | avatars, owner profiles, redirect, version notes | [Branding & links](./branding-and-links.md)               |
| `announcements`                                                                                                | core            | empty          | info and warning for all users                   | [Branding & links](./branding-and-links.md#announcements) |

## Documents, canvas and links

| Setting                                               | Service | Default                 | What it controls                                  | Details                                      |
| ----------------------------------------------------- | ------- | ----------------------- | ------------------------------------------------- | -------------------------------------------- |
| `parser_backend`, `xberg_url`, `xberg_timeout`        | core    | `none` (off)            | document parsing via the Xberg service            | [Documents](./documents.md)                  |
| `guardrails.sensitive_content.*`                      | core    | enabled                 | sensitive-content scan policy                     | [Guardrails](./guardrails.md)                |
| `documents.guardrails`                                | core    | `[sensitive_content]`   | guardrail IDs attached to documents               | [Guardrails](./guardrails.md)                |
| `canvas_allowed_html_tags`                            | core    | `["u"]`                 | raw HTML tags the canvas may render               | [Canvas](./canvas-whitelist.md)              |
| `canvas_content_max_chars`, `canvas_editor_max_chars` | core    | 262 144 / 524 288 chars | how much canvas content is read, stored, editable | [Canvas](./canvas-whitelist.md)              |
| `allowed_link_domains`                                | core    | `[]`                    | trusted domains for links and images              | [Links & images](./link-domain-allowlist.md) |

## Governance

| Setting                                                    | Service   | Default        | What it controls                          | Details                                                 |
| ---------------------------------------------------------- | --------- | -------------- | ----------------------------------------- | ------------------------------------------------------- |
| `classifications.*`                                        | core      | empty          | confidentiality and personal-data levels  | [Data protection levels](./data-protection-policies.md) |
| `ai_act_compliance_check_enabled`                          | core      | `true`         | EU AI Act screening of assistant prompts  | [AI governance](./ai-governance.md)                     |
| `compliance_require_verification`                          | assistant | `true`         | requires server-side result verification  | [AI governance](./ai-governance.md)                     |
| `compliance_require_legal_review`                          | assistant | `true`         | holds high-risk versions for legal review | [AI governance](./ai-governance.md)                     |
| `compliance_cache_enabled`, `compliance_cache_ttl_seconds` | core      | `true`, 30 min | cache for screening results               | [AI governance](./ai-governance.md)                     |

## On-device features

Some features run in the user's browser. Today that is speech-to-text dictation: microphone audio is processed locally and is not uploaded to MUCGPT; the transcript is sent to the server only if the user submits it as a chat request. See [On-device models](./transcription.md) for the model line-up, hardware requirements and the enable flag.
