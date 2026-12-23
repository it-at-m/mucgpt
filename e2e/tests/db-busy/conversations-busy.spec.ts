import { test, expect } from "./helpers";
import { TURN_TIMEOUT, waitForTurnComplete, type FakeLLM } from "../fixtures";
import type { Page } from "@playwright/test";

// B3 (fix de089ebcd): busy errors must escape conversation deletion as 429
// (not the router's generic 500, which the gateway would rewrite again) and a
// delete retried after the busy phase must succeed.
//
// erase_conversation runs on the conversation pool (min 1, max 2): the first
// delete checks out the pool's only startup connection and blocks on the
// chats lock, the second opens the single overflow connection and blocks
// too, and the third waits for a pool checkout until it times out and
// surfaces as 429. Releasing the lock lets the blocked deletes commit with
// 204, proving the retry-after-release contract.

const QUESTION = "Wie viele Einwohner hat München?";
const ANSWER = "München hat etwa 1,5 Millionen Einwohner.";

async function createConversation(llm: FakeLLM, page: Page): Promise<string> {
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

test.describe("conversation deletion database busy", () => {
  test("reports busy deletion as 429 and succeeds after the lock is released", async ({ page, llm, tableLock }) => {
    const conversationId = await createConversation(llm, page);
    const xsrfToken = (await page.context().cookies()).find(cookie => cookie.name === "XSRF-TOKEN")?.value;

    const lock = await tableLock("chats");
    const wave = Array.from({ length: 3 }, () =>
      page.request.delete(`/api/backend/v1/conversations/${conversationId}`, {
        headers: xsrfToken ? { "X-XSRF-TOKEN": xsrfToken } : undefined
      })
    );
    // The first two deletes block on the lock (pool connection + overflow
    // connection); the third fails the pool checkout within the pool timeout.
    const first = await Promise.any(wave);
    expect(first.status()).toBe(429);
    expect(first.headers()["retry-after"]).toBe("5");

    await lock.release();
    const statuses = (await Promise.all(wave)).map(response => response.status()).sort();
    expect(statuses).toEqual([204, 204, 429]);
  });
});
