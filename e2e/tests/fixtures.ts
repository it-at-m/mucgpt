import { test as base, expect, type Locator, type Page } from "@playwright/test";

const FAKE_LLM_URL = process.env.E2E_FAKE_LLM_URL ?? "http://localhost:9000";

const COMPOSER_PLACEHOLDER = "Stelle eine Frage oder lade ein Dokument hoch";

type SendTarget = Page | Locator;

function resolveComposer(target: SendTarget): Locator {
  // Playwright exports Page/Locator only as types, so instanceof is impossible
  // with the public API; structural check: only Page has goto().
  return "goto" in target ? target.getByPlaceholder(COMPOSER_PLACEHOLDER) : target;
}

type MockStep = { text?: string; toolCall?: { name: string; args: object } };
type MockAnswer = string | { reply?: string; toolCall?: { name: string; args: object } };

function toSteps(answer: MockAnswer): MockStep[] {
  if (typeof answer === "string") return [{ text: answer }];
  const steps: MockStep[] = [];
  if (answer.toolCall) steps.push({ toolCall: answer.toolCall });
  steps.push({ text: answer.reply ?? "" });
  return steps;
}

/**
 * Mock-LLM client for the fake-llm compose service. Answers are registered
 * per question under a random UUID that gets embedded into the sent chat
 * message, so parallel tests cannot influence each other. Background model
 * calls (compliance checks, drafts) are answered by request shape and need
 * no registration; chat titles are keyed to the chat turn's token via
 * expectChatTurn or expectChatTitle.
 */
class FakeLLM {
  readonly #tokens = new Map<string, string>();

  async #register(body: object): Promise<void> {
    const response = await fetch(`${FAKE_LLM_URL}/admin/scenarios`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(response.ok, `fake-llm scenario registration failed: ${response.status}`).toBe(true);
  }

  async expectReply(question: string, answer: MockAnswer): Promise<void> {
    const token = crypto.randomUUID();
    this.#tokens.set(question, token);
    await this.#register({ token, steps: toSteps(answer) });
  }

  /**
   * Registers the chat turn with an atomic token: answer steps and the next
   * generated title land under the same UUID, so a title always applies to
   * exactly the turn that sent its message. Without a `title`, the turn
   * keeps the current chat title (an explicit decision that also prevents
   * the next unregistered title turn from replaying this turn's steps).
   * Returns the unique title for chat-list assertions when one was requested.
   */
  async expectChatTurn(question: string, turn: { answer: MockAnswer; title?: string | null }): Promise<string | undefined> {
    const token = crypto.randomUUID();
    this.#tokens.set(question, token);
    // Short UUID prefix first: even a truncated chat-list entry stays unique.
    const uniqueTitle = turn.title ? `${token.slice(0, 8)} · ${turn.title}` : undefined;
    await this.#register({
      token,
      steps: toSteps(turn.answer),
      structured: uniqueTitle
        ? { decision: "new_title", title: uniqueTitle }
        : { decision: "keep_title", title: null },
    });
    return uniqueTitle;
  }

  async expectChatTitle(question: string, title: string): Promise<string> {
    const token = this.#tokens.get(question);
    if (!token) throw new Error(`no chat turn registered for question: ${question} (call expectReply first)`);
    // Short UUID prefix first: even a truncated chat-list entry stays unique.
    const uniqueTitle = `${token.slice(0, 8)} · ${title}`;
    await this.#register({
      token,
      structured: { decision: "new_title", title: uniqueTitle },
    });
    return uniqueTitle;
  }

  /**
   * Registers the parsed JSON for a tokenless structured-output call keyed
   * by the langchain schema name (e.g. compliance checks from the assistant
   * editor). Any structured call whose schema matches gets these args.
   */
  async expectStructured(schemaName: string, args: object): Promise<void> {
    await this.#register({ name: schemaName, structured: args });
  }

  async send(target: SendTarget, question: string): Promise<void> {
    const token = this.#tokens.get(question);
    if (!token) throw new Error(`no answer registered for question: ${question}`);
    const composer = resolveComposer(target);
    await composer.fill(`${question} (mock: ${token})`);
    await composer.press("Enter");
  }

  async ask(target: SendTarget, question: string, answer: MockAnswer): Promise<void> {
    await this.expectReply(question, answer);
    await this.send(target, question);
  }
}

export const test = base.extend<{ llm: FakeLLM }>({
  llm: async ({}, use) => {
    await use(new FakeLLM());
  },
});

export { expect };
