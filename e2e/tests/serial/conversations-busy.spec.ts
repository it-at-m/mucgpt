import { test, expect } from "./helpers";
import { createConversation } from "./conversation";

// B3 (fix de089ebcd): busy errors must escape conversation deletion as 429
// (not the router's generic 500, which the gateway would rewrite again) and a
// delete retried after the busy phase must succeed.
//
// erase_conversation runs on the conversation pool (min 4, max 8): the first
// eight deletes check out the pool's eight connections and block on the
// chats lock, and the ninth waits for a pool checkout until it times out and
// surfaces as 429. Releasing the lock lets the blocked deletes commit with
// 204 (the erase is idempotent for an already-deleted conversation), proving
// the retry-after-release contract.

test.describe("conversation deletion database busy", () => {
  test("reports busy deletion as 429 and succeeds after the lock is released", async ({ page, llm, tableLock }) => {
    const conversationId = await createConversation(llm, page);
    const xsrfToken = (await page.context().cookies()).find(cookie => cookie.name === "XSRF-TOKEN")?.value;

    const lock = await tableLock("chats");
    const wave = Array.from({ length: 9 }, () =>
      page.request.delete(`/api/backend/v1/conversations/${conversationId}`, {
        headers: xsrfToken ? { "X-XSRF-TOKEN": xsrfToken } : undefined
      })
    );
    // The first eight deletes block on the lock (pool connections); the
    // ninth fails the pool checkout within the pool timeout.
    const first = await Promise.any(wave);
    expect(first.status()).toBe(429);
    expect(first.headers()["retry-after"]).toBe("5");

    await lock.release();
    const statuses = (await Promise.all(wave)).map(response => response.status()).sort();
    expect(statuses).toEqual([204, 204, 204, 204, 204, 204, 204, 204, 429]);
  });
});
