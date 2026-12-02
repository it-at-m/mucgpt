---
title: Troubleshooting
---

# Troubleshooting

- **Chat requests fail with `Prompt configuration missing`:** prompts are fetched from Langfuse when configured; otherwise the core service uses the committed fallback files in `mucgpt-core-service/app/agent/prompt_pool/` (see [Prompt Configuration](./prompts.md#prompt-configuration)). A missing prompt means the file was removed or renamed: restore it or configure a Langfuse prompt for that name, then rebuild the core-service image.
