# Features

This page highlights the key capabilities of MUCGPT. Future work is listed in the [Roadmap](./roadmap.md).

MUCGPT is an assistant-first product. Assistants are reusable, workflow-specific chat configurations with their own instructions, behavior, optional tools, and sharing scope. Chat is where work happens; assistants provide structure so recurring work becomes faster and more reliable.

## Chat

![Chat](../chatscreen.png)
The chat provides a clear space to work with the underlying language model on almost any topic.

- Configure a system instruction to guide responses and adjust temperature to balance factual vs. creative output.
- Multi-turn conversations are supported. Your chat history is saved to your account, so you can continue past conversations on any device. Favorites for account-backed conversations are also saved to your account and sync across devices; favorites for browser-only entries stay in the browser.
- Chats that so far only existed in your browser are uploaded to your account automatically the next time you open MUCGPT. Chats whose answers all failed stay in the browser.
- Uploaded documents are reviewed before they can be attached. You can correct parsed text, inspect sensitive-content findings, and confirm the exact version that the agent may read; the original upload is unchanged. Redaction placeholders retain the finding type (for example, `[REDACTED: EMAIL]`) without retaining the original value. A review can be left and resumed later from your document library — the document is not attached until you confirm it.

## Chat with Documents

![Chat with Documents](../chat_documents.png)

Upload documents and choose which ones the assistant may use in a conversation. MUCGPT extracts their text, and the assistant can read and search only the documents selected for that turn. The assistant cannot change the uploaded files.

## Canvas

![Canvas](../canvas.png)

Work side by side with the agent: open a rich-text canvas panel next to any chat and draft documents together.

- Toggle the canvas at any time, mid-conversation; on small screens it opens as an overlay so the chat stays usable.
- The agent can start or edit the canvas while it is closed: the view opens automatically as soon as the agent writes.
- Large documents are supported up to a hard content limit. Beyond the warning threshold the editor greys out overflow: a full agent read omits that tail, but a targeted read around the cursor can still access it while the document is within the hard limit. While the document exceeds the hard limit, it is not saved with the conversation and the agent's canvas tools cannot work on it; oversized pastes are clipped to the editor input limit. The export shows progress feedback and confirms completion.
- Write and format text yourself (headings, lists, tables, underline, undo/redo). The agent can write and edit the canvas directly — the editor locks while the agent works and changes appear live as they are generated, using GFM plus the deployment's whitelisted raw HTML tags (e.g. `<u>` for underline).
- Links and images follow a sanitization policy: links are shown as `description (url)` with the URL part clickable — links on the deployment's allowlisted domains keep their full URL, all other links open without their query string, fragment and userinfo (the URL you see keeps what was written; the confirmation dialog notes when parameters were removed), and non-allowlisted links ask for confirmation before they open (with an option to remember that for the session). Destinations the policy blocks (e.g. `javascript:`) are not clickable and render as plain text. Images from allowlisted domains load automatically; any other image shows a placeholder with its URL — stripped of query string, fragment and userinfo, since that is the URL that will be fetched — and loads only after you have seen and approved it (approvals are saved with the conversation); images that cannot be displayed are replaced by their visible address text, and MUCGPT reports the failure once — directly after the image was approved (or whitelisted and pasted). Exports embed approved images and images on the deployment's allowlisted domains when their fetch succeeds; failing fetches (size limits, timeouts, unsupported formats) degrade the image to its description. Everything else keeps its `description (url)` text form — in PDF and Word with the URL part clickable, in Excel as plain text. The same policy applies to chat answers, canvas, and assistant descriptions.
- Select a passage to quote it into the chat or to ask the agent to revise exactly that text.
- Text typed before your first message is kept as a separate canvas draft: it survives reloads, switching to other chats, closing the browser tab and even a browser restart, and is restored (with the canvas opened) on any new chat. It is dropped as soon as your first message creates a chat for it (and comes back if that first turn fails) or when you empty the canvas before sending; existing chats hide it but keep it for the next new chat. The draft is never synced across devices.
- Review agent changes directly in the document: new text is highlighted green (click to accept) and removed text is shown in red strikethrough (click to reject), each in its original formatting. Each changed phrase, bullet, or block can be accepted or rejected on its own. An agent write into an empty canvas is applied directly without a review. Unreviewed changes are accepted automatically the next time the agent writes (editing a highlighted passage also counts as accepting that change), and every agent change of existing content keeps two versions: the state before and after the change ("Vor Agent-Änderung" / "Nach Agent-Änderung").
- Save versions manually and review an automatic history of agent edits. Each stored version that differs from the current text shows its difference with word-level marks (images render as their "alt (url)" text form). Restoring an older version is non-destructive, shows the same accept/reject review against your previous text, keeps that state as its own version ("Vor Wiederherstellung"), and can be undone like any edit — including restoring an agent's raw output to retry your approvals.
- The canvas is saved with the conversation, so your document survives reloads and device switches.
- Export the document as Markdown, PDF, Word, or Excel (one sheet per table).

## Create Assistants

![Assistant Creator](../assistant_creator.png)
Design assistants that encode recurring instructions, tone, constraints, and model settings. Optionally add starter prompts, follow-up actions, and tools. Private assistants remain yours; you decide when to share more broadly.

## Share Assistants

![Share Assistants](../share_assistants.png)
Share assistants with selected teams or wider audiences. MUCGPT makes ownership, scope, and configuration transparent so colleagues understand what an assistant does before relying on it.

## Extensible Tools

![Tools](../tools.png)
Assistants can use built-in and extendable tools. Examples include:

- Summarization for condensing long texts.
- Brainstorming to structure ideas as mind maps that can be exported and refined.
- Easy Language to translate complex text into simpler language.

These examples are illustrative—the platform is designed to grow with additional tools as organizational needs evolve.

### Tool confirmation (human in the loop)

![Tool confirmation](../tool_approval.png)

Some tools pause and ask for your approval before they run. The confirmation shows the tool, the exact arguments it would use, and the configured data classification. Approve the call or reject it; a rejected call does not run, and continuing with a new message cancels the pending call. See the [approval contract](../development/ag-ui-chat.md#tool-approval-human-in-the-loop) and [MCP configuration](../operations/mcp.md#approval-and-data-classification).

## AI Governance And Compliance Checks

Assistant system prompts can be screened against configured EU AI Act high-risk
use cases before they are saved. When legal review is enabled, high-risk findings
route the immutable assistant version to an administrator/legal review queue.
See the [AI governance and
compliance checks guide](ai-governance.md) for flow diagrams, configuration,
verification rules, and the review lifecycle.

In the admin area, administrators can see each assistant's lifecycle state
(active, pending legal review, or inactive) and screening status, and resolve
flagged assistants in the legal review queue.

## Start Page

![Start Page](../startpage.png)
A focused entry point to discover assistants, jump back into recent work, and access tutorials.

## Model Selection

![Models](../models.png)
Choose from available models and adjust creativity to fit the task. Model choices are transparent to the user.

## Speech-to-Text

Dictate directly into the chat input: a microphone button appears next to the input field once speech-to-text is enabled. Transcribed text is appended to what you have already typed, so typing and dictation can be freely combined.

- **Runs entirely on your device.** Audio is transcribed locally in your browser — no microphone input leaves your device. The resulting transcript is placed in the chat input and can be submitted through the normal chat request.
- **One deployment-wide model.** Your administrator selects the transcription model (including its download size and supported languages); there is no per-user model choice. If the model is not downloaded yet, the microphone stays greyed out and offers to download it. Models download once and are cached in the browser.
- **Language follows the interface language.** German interface → German transcription, with automatic language detection where the model supports it.
- **Voice activity detection.** Recording stops automatically after a pause; segments are transcribed live while you speak.

The example configuration uses **NVIDIA Parakeet Ultra** — 25 languages with automatic detection (incl. Ukrainian), punctuation and capitalization, running on CPU/WASM. Deployments select one model; see the [on-device models guide](../operations/transcription.md#available-models) for the full model line-up.

The feature must be enabled per deployment; if the microphone button is missing, your administrator has not activated it yet.

## Tutorials

![Tutorials](../tutorials.png)
Guided examples and tips to help first-time and experienced users get value quickly.

## Dark Mode and i18n

![Dark Mode & i18n](../darkmode_i18n.png)
Accessible UI with dark mode support and internationalization.

## General Features

Generated text in various formats is displayed correctly. The formats currently supported are:

- Markdown
- PLAIN HTML
- Mermaid diagrams embedded in Markdown code blocks
- Mathematical formulas written in LaTeX, enclosed within `$$ ... $$` delimiters
