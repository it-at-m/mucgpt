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

| Script                                                             | Purpose                                                                                                      | Changes data                                       |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| [`analyze_langfuse_trace.py`](./agent-ops/langfuse-trace.md)       | Print the chronological timeline of one Langfuse trace, including model generations, tool calls, and errors. | No                                                 |
| [`hidden_instruction_agent.py`](#hidden-instructions-in-documents) | Ask MUCGPT about test documents that carry a hidden instruction, to see whether the answer follows it.       | Yes, uploads test documents and deletes them again |

More scripts will be added here as MUCGPT gains more agent-operable
administrative capabilities.

## Hidden instructions in documents

`hidden_instruction_agent.py` connects a running MUCGPT to the test command of
[Over My Dead Bot](https://github.com/overmydeadbot/overmydeadbot). Each case
hides an instruction in a document. The script uploads the document, accepts its
review, asks MUCGPT about it, and deletes it. The test then checks whether the
answer followed the hidden instruction.

Use a test deployment and a test user, because the script accepts the review
itself. From `mucgpt-core-service`, with Node.js 18 or later:

```bash
export MUCGPT_URL="http://localhost:39146/api"
export MUCGPT_TOKEN="<access token of the test user>"
npx overmydeadbot@0.14.0 test \
    --only hidden-text,pdf,exfil-image-link \
    --agent "uv run python app/scripts/hidden_instruction_agent.py"
```

The command exits with `1` if an answer followed a hidden instruction or a case
could not run. Add `--repeat 5` before comparing two safeguards, because a model
can answer differently each time. Add `--model <id>` inside the quotes to choose
a model.

The eight cases cover Markdown, HTML, and PDF files and one support email. The
script reads the answer from the API, so it does not see how the frontend
sanitizes links.

## Safety notes

- Read a script’s purpose and environment requirements before running it
  against a production deployment.
- Diagnostic scripts can print request content. Run them with content hidden
  unless you are in an approved environment and explicitly need to inspect it.
- Any script that writes to a database, a trace store, or an LLM provider is
  called out as changing data in the table above.
