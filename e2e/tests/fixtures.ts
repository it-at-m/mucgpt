import { APIResponse, test as base, expect, type Locator, type Page } from "@playwright/test";

const FAKE_LLM_URL = process.env.E2E_FAKE_LLM_URL ?? "http://localhost:9000";

export const COMPOSER_PLACEHOLDER = "Stelle eine Frage oder lade ein Dokument hoch";

/** a completed chat turn can take longer than the fast-fail 10s either under parallel stack load */
export const TURN_TIMEOUT = 30_000;

/**
 * Waits for the active run to end. While a run streams, the composer stays
 * editable (only sending is blocked), so the streaming answer marker is the
 * turn signal: it is mounted from the first streamed content until the run's
 * stream closes. Tests that navigate or reload right after a reply text must
 * wait for this, otherwise the aborted stream deletes the conversation.
 */
export async function waitForTurnComplete(page: Page): Promise<void> {
  await expect(page.getByTestId("answer-streaming")).toHaveCount(0, { timeout: TURN_TIMEOUT });
}

type SendTarget = Page | Locator;

function resolveComposer(target: SendTarget): Locator {
  // Playwright exports Page/Locator only as types, so instanceof is impossible
  // with the public API; structural check: only Page has goto().
  return "goto" in target ? target.getByPlaceholder(COMPOSER_PLACEHOLDER) : target;
}

type MockStep = { text?: string; toolCall?: { name: string; args: object } };
type MockAnswer =
  | string
  | { reply?: string; toolCall?: { name: string; args: object }; toolCalls?: Array<{ name: string; args: object }> };

type StructuredDecision = { decision: "new_title" | "keep_title"; title: string | null };

function toSteps(answer: MockAnswer): MockStep[] {
  if (typeof answer === "string") return [{ text: answer }];
  const steps: MockStep[] = [];
  for (const toolCall of answer.toolCalls ?? []) steps.push({ toolCall });
  if (answer.toolCall) steps.push({ toolCall: answer.toolCall });
  steps.push({ text: answer.reply ?? "" });
  return steps;
}

/**
 * Builds a title that passes the core's validation (max 4 words, 48 chars):
 * the short ID first, then at most the first 2 words of the requested title.
 * The short ID is the identifier tests assert on; trailing title text may be
 * truncated or normalized by the core.
 */
function buildTitle(shortId: string, title: string): StructuredDecision {
  return {
    decision: "new_title",
    title: [shortId, ...title.split(/\s+/).slice(0, 2)].join(" "),
  };
}

/**
 * Mock-LLM client for the fake-llm compose service. Answers are registered
 * per question under a random UUID that gets embedded into the sent chat
 * message, so parallel tests cannot influence each other. Background model
 * calls (compliance checks, drafts) are answered by request shape and need
 * no registration; chat titles are keyed to the chat turn's token via
 * expectChatTurn or expectChatTitle.
 */
export type RecordedMessage = { role: string; content: unknown };
export type RecordedRequest = { messages: RecordedMessage[]; tools: Array<{ function?: { name?: string } }> };

export class FakeLLM {
  readonly #tokens = new Map<string, string>();
  readonly #registeredTokens = new Set<string>();

  #tokenFor(question: string): string {
    const token = this.#tokens.get(question);
    if (!token) throw new Error(`no chat turn registered for question: ${question} (call expectReply first)`);
    return token;
  }

  async #register(body: object): Promise<void> {
    const response = await fetch(`${FAKE_LLM_URL}/admin/scenarios`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(response.ok, `fake-llm scenario registration failed: ${response.status}`).toBe(true);
    if ("token" in body && typeof body.token === "string") this.#registeredTokens.add(body.token);
  }

  async expectReply(question: string, answer: MockAnswer): Promise<void> {
    const token = crypto.randomUUID();
    await this.#register({ token, steps: toSteps(answer) });
    this.#tokens.set(question, token);
  }

  /**
   * Registers the chat turn with an atomic token: answer steps and the next
   * generated title land under the same UUID, so a title always applies to
   * exactly the turn that sent its message. Without a `title`, the turn
   * keeps the current chat title (an explicit decision that also prevents
   * the next unregistered title turn from replaying this turn's steps).
   * Returns the turn's short ID for chat-list assertions.
   */
  async expectChatTurn(question: string, turn: { answer: MockAnswer; title?: string | null }): Promise<string | undefined> {
    const token = crypto.randomUUID();
    const shortId = token.slice(0, 8);
    const decision: StructuredDecision = turn.title
      ? buildTitle(shortId, turn.title)
      : { decision: "keep_title", title: null };
    await this.#register({
      token,
      steps: toSteps(turn.answer),
      structured: decision,
    });
    this.#tokens.set(question, token);
    return turn.title ? shortId : undefined;
  }

  async expectChatTitle(question: string, title: string): Promise<string> {
    const token = this.#tokenFor(question);
    await this.#register({ token, structured: buildTitle(token.slice(0, 8), title) });
    return token.slice(0, 8);
  }

  /** Builds the tokenized user message for tests that drive the chat API directly. */
  messageWithToken(question: string): string {
    return `(mock: ${this.#tokenFor(question)}) ${question}`;
  }

  /**
   * Registers the parsed JSON for a tokenless structured-output call keyed
   * by the langchain schema name (e.g. compliance checks from the assistant
   * editor). Any structured call whose schema matches gets these args.
   * Registrations are global to the mock server, so register and use them
   * within a single test.
   */
  async expectStructured(schemaName: string, args: object): Promise<void> {
    await this.#register({ name: schemaName, structured: args });
  }

  /**
   * Prepares a compliance-screened prompt: the returned string embeds a
   * turn token, and the mock answers every structured compliance call whose
   * messages contain that token with the given decision (keyed like chat
   * titles, so parallel tests stay isolated). The test places the returned
   * string into the relevant UI field (e.g. the assistant's system prompt)
   * and triggers the check itself; the helper knows nothing about the flow
   * around it.
   */
  async expectCompliance(description: string, decision: "passed" | "high_risk_detected"): Promise<string> {
    const token = crypto.randomUUID();
    await this.#register({ token, structured: { verdict: decision } });
    return `${description} (mock: ${token})`;
  }

  /**
   * Requests the fake LLM recorded for the registered turn's token (one entry
   * per model call: the received messages and tool definitions), so tests can
   * assert what the model actually saw. Polls briefly in case delivery lags
   * behind the UI turn.
   */
  async requestFor(question: string): Promise<RecordedRequest[]> {
    const token = this.#tokenFor(question);
    const deadline = Date.now() + 5_000;
    for (;;) {
      const response = await fetch(`${FAKE_LLM_URL}/admin/requests/${token}`);
      expect(response.ok, `fake-llm request fetch failed: ${response.status}`).toBe(true);
      const body = (await response.json()) as { requests: RecordedRequest[] };
      if (body.requests.length > 0) return body.requests;
      if (Date.now() > deadline) throw new Error(`no recorded request for token ${token.slice(0, 8)}`);
      await new Promise(resolve => setTimeout(resolve, 250));
    }
  }

  async send(target: SendTarget, question: string): Promise<void> {
    const token = this.#tokenFor(question);
    const composer = resolveComposer(target);
    const page = "goto" in target ? target : target.page();
    // The token goes first: the title prompt truncates the question after
    // 2000 characters and would cut a trailing token off a long question.
    const text = this.messageWithToken(question);
    // The chat input component remounts while a settling page loads its
    // settings; a fill racing that remount is silently lost and Enter would
    // submit an empty composer. Acceptance is the chat request carrying this
    // turn's token: a lost fill or a lost Enter never issues it, and once it
    // is seen the run may only be awaited - never resubmitted, the mock would
    // replay its last step as a second turn. The listener is registered across
    // all attempts, so a submit accepted between two attempts is never
    // mistaken for a lost one. The echo matches on the embedded token instead
    // of the full text: markdown messages (images, links) are serialized
    // across rendered elements, so no single element carries the whole string.
    const echo = page.getByText(`(mock: ${token})`).first();
    const waitForEcho = async (failure: string) => {
      try {
        await echo.waitFor({ state: "visible", timeout: TURN_TIMEOUT });
      } catch (error) {
        throw new Error(`${failure}: ${error instanceof Error ? error.message : error}`);
      }
    };

    let requestSeen = false;
    let seeRequest!: () => void;
    const requestSeenPromise = new Promise<void>(resolve => {
      seeRequest = resolve;
    });
    const requestListener = (request: { url(): string; postData(): string | null }) => {
      if (request.url().includes("/v1/chat/v2/completions") && (request.postData() ?? "").includes(token)) {
        requestSeen = true;
        seeRequest();
      }
    };
    page.on("request", requestListener);

    let lastError: unknown = new Error(`no send attempt succeeded for: ${question}`);
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await composer.fill(text);
          await expect(composer).toHaveValue(text, { timeout: 2_000 });
          await composer.press("Enter");
        } catch (error) {
          // the chat request listener still decides whether the run took the message
          lastError = error;
        }
        // the chat request follows the composer's pre-request awaits, so give a
        // real submit time to surface before treating the attempt as lost
        const accepted = await Promise.race([
          requestSeenPromise.then(() => true),
          new Promise<boolean>(resolve => setTimeout(() => resolve(false), 3_000))
        ]);
        if (accepted || requestSeen) {
          await waitForEcho("chat turn accepted, but its content never appeared");
          return;
        }
        // An accepting Enter clears the composer synchronously, so a composer
        // still holding the text proves no turn started and refilling is safe.
        const value = await composer.inputValue().catch(() => null);
        if (value !== text) {
          // Cleared or gone: either the submit was accepted and its request is
          // still pending behind the pre-request awaits, or the fill was lost.
          // Never refill here, a duplicate would replay the mock's last step.
          await waitForEcho("chat composer was cleared, but no reply appeared");
          return;
        }
      }
    } finally {
      page.off("request", requestListener);
    }
    throw new Error(`chat composer did not accept the message after 3 attempts: ${lastError}`);
  }

  async ask(target: SendTarget, question: string, answer: MockAnswer): Promise<void> {
    await this.expectReply(question, answer);
    await this.send(target, question);
  }

  /** Removes this test's scenario registrations so long mock sessions stay lean. */
  async discardScenarios(): Promise<void> {
    await Promise.all(
      [...this.#registeredTokens].map(token => {
        const response = fetch(`${FAKE_LLM_URL}/admin/scenarios/${token}`, { method: "DELETE" })
          .then(async response => {
            if (!response.ok && response.status !== 404) {
              console.warn(`[chat-cleanup] failed to delete fake-llm scenario ${token.slice(0, 8)}: ${response.status}`);
            }
          })
          .catch(error => {
            console.warn(`[chat-cleanup] failed to delete fake-llm scenario ${token.slice(0, 8)}: ${error instanceof Error ? error.message : error}`);
          });
        return response;
      })
    );
  }
}

const CONVERSATION_ID_URL = /\/v1\/conversations\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?=\/|$)/g;

/**
 * Deletes each conversation this test drove (its own page's requests all carry
 * only its own chats) plus the fake-llm scenarios registered by its turns, so
 * repeated runs start from a flat chat list. Cleanup failures are warnings:
 * a leak dirties the disposable E2E database but must not turn a green test red.
 */
export const test = base.extend<{ llm: FakeLLM; chatCleanup: void }>({
  llm: async ({}, use) => {
    await use(new FakeLLM());
  },
  chatCleanup: [
    async ({ page, llm }, use) => {
      const conversationIds = new Set<string>();
      const captureUrl = (url: string) => {
        for (const match of url.matchAll(CONVERSATION_ID_URL)) conversationIds.add(match[1]);
      };
      const captureBody = (request: { url(): string; postData(): string | null }) => {
        const url = request.url();
        // the AG-UI turn request carries the backend conversation id as
        // threadId: the row is committed before streaming ends, so even a
        // test that dies mid-first-turn leaves its id here for the cleanup
        if (url.includes("/v1/chat/v2/completions")) {
          try {
            const threadId = (JSON.parse(request.postData() ?? "{}") as { threadId?: string }).threadId;
            if (threadId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(threadId)) {
              conversationIds.add(threadId);
            }
          } catch {
            // a capture miss is covered by the URL listeners
          }
        }
        if (url.includes("/generations/chat-title")) {
          try {
            const conversationId = (JSON.parse(request.postData() ?? "{}") as { conversation_id?: string }).conversation_id;
            if (conversationId) conversationIds.add(conversationId);
          } catch {
            // a capture miss is covered by the URL listeners
          }
        }
      };
      const onRequest = (request: { url(): string; postData(): string | null }) => {
        captureUrl(request.url());
        captureBody(request);
      };
      page.on("request", onRequest);
      page.on("requestfailed", onRequest);
      await use();
      page.off("request", onRequest);
      page.off("requestfailed", onRequest);
      // a scenario-cleanup failure must not skip the conversation cleanup
      await llm.discardScenarios().catch(error => {
        console.warn(`[chat-cleanup] scenario cleanup failed: ${error instanceof Error ? error.message : error}`);
      });
      // state-changing gateway requests need the CSRF token from the XSRF-TOKEN
      // cookie (the frontend adds it in fetch-utils); page.request does not
      const xsrfToken = (await page.context().cookies()).find(cookie => cookie.name === "XSRF-TOKEN")?.value;
      for (const conversationId of conversationIds) {
        let deleted = false;
        for (let attempt = 0; attempt < 3 && !deleted; attempt++) {
          let response: APIResponse;
          try {
            response = await page.request.delete(`/api/backend/v1/conversations/${conversationId}`, {
              headers: xsrfToken ? { "X-XSRF-TOKEN": xsrfToken } : undefined
            });
          } catch (error) {
            console.warn(`[chat-cleanup] conversation ${conversationId}: delete error ${error instanceof Error ? error.message : error}`);
            continue;
          }
          if (response.ok() || response.status() === 404) {
            deleted = true;
          } else {
            console.warn(`[chat-cleanup] conversation ${conversationId}: delete ${response.status()}`);
          }
        }
      }
    },
    { auto: true }
  ],
});

export { expect };
