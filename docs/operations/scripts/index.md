---
title: Helper scripts
description: Operational helper scripts for diagnosing, evaluating, and operating MUCGPT.
---

# Helper scripts

This section collects scripts that help operators inspect and operate a running
MUCGPT deployment. Most of them are stored in the service repositories and run
with `uv` from the matching service directory.

## Agent ops

Agent ops covers scripts that let a person — or an agent acting on that
person’s behalf — inspect and diagnose the system without changing its
configuration. Start here when an assistant answer, a compliance decision, or
another runtime behaviour needs to be understood.

| Script                                                       | Purpose                                                                                                      | Changes data |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ | ------------ |
| [`analyze_langfuse_trace.py`](./agent-ops/langfuse-trace.md) | Print the chronological timeline of one Langfuse trace, including model generations, tool calls, and errors. | No           |

More scripts will be added here as MUCGPT gains more agent-operable
administrative capabilities.

## Safety notes

- Read a script’s purpose and environment requirements before running it
  against a production deployment.
- Diagnostic scripts can print request content. Run them with content hidden
  unless you are in an approved environment and explicitly need to inspect it.
- Any script that writes to a database, a trace store, or an LLM provider is
  called out as changing data in the table above.
