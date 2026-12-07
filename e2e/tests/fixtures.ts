import { test as base, expect, type Page } from "@playwright/test";
import { sendChatMessage } from "./helpers";

const FAKE_LLM_URL = process.env.E2E_FAKE_LLM_URL ?? "http://localhost:9000";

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
 * calls (title generation, compliance, drafts) are answered by request
 * shape and need no registration unless a custom answer is wanted.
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

  async expectTitle(title: string): Promise<void> {
    await this.#register({
      structured: { ChatTitleDecision: { args: { decision: "create", title } } },
    });
  }

  async send(page: Page, question: string): Promise<void> {
    const token = this.#tokens.get(question);
    if (!token) throw new Error(`no answer registered for question: ${question}`);
    await sendChatMessage(page, `${question} (mock: ${token})`);
  }

  async ask(page: Page, question: string, answer: MockAnswer): Promise<void> {
    await this.expectReply(question, answer);
    await this.send(page, question);
  }
}

export const test = base.extend<{ llm: FakeLLM }>({
  llm: async ({}, use) => {
    await use(new FakeLLM());
  },
});

export { expect };
