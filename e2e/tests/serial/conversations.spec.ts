import { type APIResponse } from "@playwright/test";

import {
  ASSISTANT_LIST_URL,
  CONVERSATIONS_URL,
  DOCUMENTS_URL,
  APP_ROLE,
  CHECKPOINTS_DB,
  countPoolSessions,
  refusalConnectionLimit,
  countRoleSessions,
  createConversation,
  liftRoleConnections,
  pinIdleConnections,
  restrictRoleConnections,
  test,
  expect
} from "./helpers";

// Runs before the deletion-busy spec: that wave inflates the conversation pool to its cap, and a pinned pool at its cap would turn the refused connection into a checkout timeout instead of a role-limit refusal.
test.describe("core service connection limit", () => {
  test("conversation pool: refused overflow connection surfaces as 429 while every other service keeps working", async ({
    page,
    llm,
    tableLock
  }) => {
    const conversationId = await createConversation(llm, page);
    const xsrfToken = (await page.context().cookies()).find(cookie => cookie.name === "XSRF-TOKEN")?.value;
    const pinned: Promise<APIResponse>[] = [];
    const deleteConversation = () => {
      // The pinned requests hold their pool connections on the lock for the
      // rest of the test; the default client timeout would abort them.
      const request = page.request.delete(`${CONVERSATIONS_URL}/${conversationId}`, {
        headers: xsrfToken ? { "X-XSRF-TOKEN": xsrfToken } : undefined,
        timeout: 0
      });
      pinned.push(request);
      return request;
    };

    // Warm the other core pools, so the cross-checks below never need a new
    // connection while the limit is set.
    expect((await page.request.get(DOCUMENTS_URL)).status()).toBe(200);
    expect((await page.request.get(CONVERSATIONS_URL)).status()).toBe(200);

    const lock = await tableLock("chats");
    await pinIdleConnections(CHECKPOINTS_DB, { applicationName: "mucgpt-conversations" }, deleteConversation,
    );

    // Headroom guard: the conversation pool must sit below its cap (8), or
    // the refused connection degrades into a checkout timeout.
    expect(await countPoolSessions(CHECKPOINTS_DB, "mucgpt-conversations")).toBeLessThan(8);
    const sessions = await countRoleSessions(CHECKPOINTS_DB, APP_ROLE.chats);
    await restrictRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats, refusalConnectionLimit(sessions));

    // A wave instead of a single request: if background work releases a pool
    // connection in the window between pinning and the limit, one wave
    // request checks it out and blocks on the lock while the others are
    // refused - Promise.any returns the refusal as soon as it settles.
    const wave = Array.from({ length: 3 }, deleteConversation);
    const first = await Promise.any(wave);
    expect(first.status()).toBe(429);
    expect(first.headers()["retry-after"]).toBe("5");

    // Healthy services: assistant on the other instance, the catalog pool
    // from its idle connections. The conversations listing is NOT
    // cross-checked here: it reads the chats table this test locks.
    expect((await page.request.get(DOCUMENTS_URL)).status()).toBe(200);
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);

    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats);
    await lock.release();
    const pinnedStatuses = (await Promise.all(pinned)).map(response => response.status());
    // The wave requests that were refused answer 429; every request that held
    // a conversation pool connection completes with 204 after the release
    // (the erasure is idempotent for an already-deleted conversation).
    expect(pinnedStatuses.every(status => status === 204 || status === 429)).toBe(true);
    expect(pinnedStatuses.filter(status => status === 204).length).toBeGreaterThanOrEqual(1);
  });

  test("chats engine: refused overflow connection surfaces as 429 while every other service keeps working", async ({
    page,
    tableLock
  }) => {
    // Warm the other core pools, so the cross-checks below never need a new
    // connection while the limit is set.
    expect((await page.request.get(DOCUMENTS_URL)).status()).toBe(200);
    expect((await page.request.get(CONVERSATIONS_URL)).status()).toBe(200);

    const lock = await tableLock("chats");
    const pinned: Promise<APIResponse>[] = [];
    await pinIdleConnections(
      CHECKPOINTS_DB,
      { applicationName: "mucgpt-chats" },
      () => {
        const request = page.request.get(CONVERSATIONS_URL, { timeout: 0 });
        pinned.push(request);
        return request;
      }
    );

    // Headroom guard: the chats engine must sit below its cap (10).
    expect(await countPoolSessions(CHECKPOINTS_DB, "mucgpt-chats")).toBeLessThan(10);
    const sessions = await countRoleSessions(CHECKPOINTS_DB, APP_ROLE.chats);
    await restrictRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats, refusalConnectionLimit(sessions));

    const overflow = await page.request.get(CONVERSATIONS_URL);
    expect(overflow.status()).toBe(429);
    expect(overflow.headers()["retry-after"]).toBe("5");

    expect((await page.request.get(DOCUMENTS_URL)).status()).toBe(200);
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);

    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats);
    await lock.release();
    const pinnedStatuses = (await Promise.all(pinned)).map(response => response.status());
    expect(pinnedStatuses.every(status => status === 200)).toBe(true);
  });
});

test.describe("conversation deletion database busy", () => {
  test("reports busy deletion as 429 and succeeds after the lock is released", async ({ page, llm, tableLock }) => {
    const conversationId = await createConversation(llm, page);
    const xsrfToken = (await page.context().cookies()).find(cookie => cookie.name === "XSRF-TOKEN")?.value;

    const lock = await tableLock("chats");
    // erase_conversation runs on the conversation pool (min 4, max 8): the
    // first eight deletes hold the pool's connections on the chats lock, and
    // the ninth fails the pool checkout within the pool timeout. Releasing
    // the lock lets the blocked deletes commit with 204 (the erasure is
    // idempotent for an already-deleted conversation), proving the
    // retry-after-release contract.
    const wave = Array.from({ length: 9 }, () =>
      page.request.delete(`${CONVERSATIONS_URL}/${conversationId}`, {
        headers: xsrfToken ? { "X-XSRF-TOKEN": xsrfToken } : undefined
      })
    );
    const first = await Promise.any(wave);
    expect(first.status()).toBe(429);
    expect(first.headers()["retry-after"]).toBe("5");

    await lock.release();
    const statuses = (await Promise.all(wave)).map(response => response.status()).sort();
    expect(statuses).toEqual([204, 204, 204, 204, 204, 204, 204, 204, 429]);
  });
});
