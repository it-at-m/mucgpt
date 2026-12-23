import { expect, type Page } from "@playwright/test";

import { TURN_TIMEOUT, waitForTurnComplete, type FakeLLM } from "../fixtures";

const QUESTION = "Wie viele Einwohner hat München?";
const ANSWER = "München hat etwa 1,5 Millionen Einwohner.";

/**
 * Completes one persisted chat turn and returns its server-side conversation
 * id, read off the AG-UI request. The turn must complete before the caller
 * locks anything the conversation pools need.
 */
export async function createConversation(llm: FakeLLM, page: Page): Promise<string> {
  const conversationIds: string[] = [];
  page.on("request", request => {
    if (request.url().includes("/v1/chat/v2/completions")) {
      try {
        const threadId = (JSON.parse(request.postData() ?? "{}") as { threadId?: string }).threadId;
        if (threadId && /^[0-9a-f-]{36}$/.test(threadId)) conversationIds.push(threadId);
      } catch {
        // the request listener must never break the turn
      }
    }
  });
  await llm.expectChatTurn(QUESTION, { answer: ANSWER });
  await page.goto("/");
  await llm.send(page, QUESTION);
  await expect(page.getByText(ANSWER)).toBeVisible({ timeout: TURN_TIMEOUT });
  await waitForTurnComplete(page);
  const conversationId = conversationIds[0];
  expect(conversationId, "the chat turn must expose the server-side conversation id").toBeDefined();
  return conversationId;
}
