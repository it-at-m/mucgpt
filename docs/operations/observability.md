---
title: Tracing & observability
---

# Tracing & observability

MUCGPT can send execution traces of the core service to [Langfuse](https://langfuse.com/), and both services expose health endpoints so deployment tooling can check whether they are alive. Tracing is optional and disabled by default.

::: info Langfuse prompts are a separate feature
MUCGPT uses Langfuse for two independent things. This page covers **tracing**: observing what a request did. [Prompts](./prompts.md) covers **prompt management**: loading system and generation prompts from a Langfuse folder. Both are configured through the same credentials, but neither requires the other — a deployment can use either, both, or neither.
:::

## What tracing records

Tracing lives in the **core service**; the assistant service does not send traces.

| Trace                        | Created for                        | Recorded input                              | Tags                                   |
| ---------------------------- | ---------------------------------- | ------------------------------------------- | -------------------------------------- |
| `Agent`                      | every chat run                     | the latest user message                     | `assistant-<id>` / `default-assistant` |
| `assistant-compliance-check` | EU AI Act screening of a prompt    | the assistant system prompt                 | `assistant-compliance`                 |
| `assistant-draft-generation` | assistant draft from a prompt seed | the prompt seed                             | `assistant-draft`                      |
| `chat-title-generation`      | generated chat titles              | the last user/answer turn and current title | `chat-title`                           |

A trace contains the model generations, tool calls, retries and errors of that request as observations. Related runs share metadata:

- The runs of one chat are grouped into a Langfuse **session**: `session_id` is the conversation id.
- The user is attached as a **SHA-256 hash** of the identity-provider user id. The raw user id is never sent.
- `LANGFUSE_RELEASE` is filled from the service version, so traces can be filtered by deployment.

## Enabling tracing

Set the three standard Langfuse SDK variables in the core service's environment:

```bash
LANGFUSE_PUBLIC_KEY=pk-lf-...
LANGFUSE_SECRET_KEY=sk-lf-...
LANGFUSE_HOST=https://your-langfuse-host.example.com
```

- All three are read by the Langfuse SDK itself; there is no MUCGPT-prefixed setting for them.
- **Always set `LANGFUSE_HOST` for a self-hosted Langfuse.** When it is unset, the SDK sends traces to Langfuse Cloud.
- Without a public and secret key, tracing stays disabled and the core service logs that once at startup.
- Tracing never blocks a request: if initialization or the credential check fails, the error is logged and the service runs with tracing disabled.

> **Warning:** The `MUCGPT_CORE_LANGFUSE__*` environment variables are **no longer read** (silently ignored) — a common migration error. Use the standard variables above.

MUCGPT does not sample. While tracing is enabled, every traced request is exported; control volume and retention in Langfuse (sampling, data retention settings, or a separate Langfuse project per environment).

## Data protection

Enabling tracing sends **real request content** to the Langfuse instance — user messages, assistant system prompts, prompt seeds, chat titles, and the model responses that were generated from them. The trace also links those runs to a session id and a hashed user id.

Treat enabling tracing as a data-processing decision for the deployment:

- Only point `LANGFUSE_HOST` at a host that is approved for the protection levels in use (see [Data protection levels](./data-protection-policies.md)).
- Agree on retention in Langfuse before enabling tracing in a productive environment; MUCGPT does not delete traces.
- Tracing is not the same as the sensitive-content guardrails: the guardrails inspect content before it is sent on, whereas tracing records what was already exchanged.
- The [AI governance guide](../ai-governance.md) lists keeping the observability configuration available and monitored as an operator responsibility.

## Analyzing a single run

The core service ships a diagnostic script that prints the chronological timeline of one trace:

```bash
uv run python app/scripts/analyze_langfuse_trace.py <trace-id>
```

It shows the model, finish reason and tool calls of each observation and marks provider terminations (`content_filter`, `content_policy_violation`) as `CONTENT_FILTERED`. That is usually the fastest way to explain an answer that stopped mid-stream (see [Troubleshooting](./troubleshooting.md#chat-and-model-responses)).

Use `--api-version v4` for a Langfuse v4 instance (the default is the legacy v3 trace API), `--from-start-time` / `--to-start-time` when the trace is outside the default seven-day window, and `--env-file <path>` to read credentials from a different dotenv file. The report excludes observation content by default; `--show-content` includes it and should only be used in an approved environment.

The script is a developer tool, so its full reference lives in the [development guide](../development/workflow.md#analyze-a-langfuse-trace).

## Health checks

Both services expose a health route that returns `OK` with status `200`. They are meant for readiness and liveness probes; there are no metrics endpoints.

| Service           | Directly on the service | Through the gateway       |
| ----------------- | ----------------------- | ------------------------- |
| Core service      | `GET /api/health`       | `GET /api/backend/health` |
| Assistant service | `GET /api/health`       | not routed                |

The gateway rewrites `/api/backend/**` to the core service's `/api/...` paths, so its health route is reachable through it. It forwards `/api/assistant/**` unchanged, and the assistant service serves its health check only at `/api/health`, so probe that one directly on the service (the Compose healthcheck does the same).

Neither route checks downstream dependencies (database, cache, model provider); it only confirms that the process is up and serving requests.

## See also

- [Prompts](./prompts.md) — the separate, optional Langfuse prompt management.
- [Settings overview](./feature-overview.md) — every operator setting and the page that documents it.
- [Troubleshooting](./troubleshooting.md) — symptom-first entry points.
