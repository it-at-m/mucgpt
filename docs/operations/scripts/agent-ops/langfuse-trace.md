---
title: Langfuse trace analysis
description: Run the diagnostic script that prints the chronological timeline of a single Langfuse trace.
---

# Langfuse trace analysis

The core service includes a diagnostic script for investigating a single trace:
`app/scripts/analyze_langfuse_trace.py`. It prints a chronological observation
timeline, including model, finish reason, tool calls, and an explicit
`CONTENT_FILTERED` marker when the provider stops a generation with
`content_filter` or `content_policy_violation`.

It is read-only: the script only queries the Langfuse API and prints a report.
It does not change MUCGPT data or the trace.

## Run the script

Run it from `mucgpt-core-service/`:

```bash
uv run python app/scripts/analyze_langfuse_trace.py <trace-id>
```

The script uses the legacy Langfuse v3 trace API by default. For Langfuse v4,
select the supported Observations API v2 explicitly:

```bash
uv run python app/scripts/analyze_langfuse_trace.py <trace-id> --api-version v4
```

The v4 path retrieves observations for the trace in a bounded seven-day window
and follows cursor pagination. Set `--from-start-time` and `--to-start-time`
with timezone-aware ISO-8601 timestamps when the trace is outside that window.

## Credentials

Credentials are read from `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, and
`LANGFUSE_HOST`. When those variables are not already in the shell, the script
loads `stack/.env` by default. Use `--env-file <path>` to select a different
dotenv file.

See [Tracing & observability](../../observability.md) for what tracing records
and how to enable it.

## Inspecting content

The default report excludes observation inputs and outputs, which can contain
user data. Inspect bounded content only in an approved environment:

```bash
uv run python app/scripts/analyze_langfuse_trace.py <trace-id> --show-content
```

Use `--max-content-chars <n>` to change the default 500-character content
limit. The v3 option is retained for self-hosted v3 compatibility; v4
deployments must use `--api-version v4`.

## When to use it

- An answer stopped mid-stream and you need to confirm whether the provider
  terminated it with a content-policy stop (see
  [Troubleshooting](../../troubleshooting.md#chat-and-model-responses)).
- A run shows repeated model/tool cycles and you need the complete timeline.
- A tool call looks partial or failed and you need the model’s finish reason.
