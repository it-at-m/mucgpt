import { type APIResponse } from "@playwright/test";

import {
  ASSISTANT_LIST_URL,
  CONVERSATIONS_URL,
  DOCUMENTS_URL,
  APP_ROLE,
  ASSISTANTS_DB,
  countPoolSessions,
  refusalConnectionLimit,
  countRoleSessions,
  liftRoleConnections,
  pinIdleConnections,
  restrictRoleConnections,
  test,
  expect
} from "./helpers";

// Runs before the saturation spec: the saturation wave inflates the pool to its cap, and a pinned pool at its cap would turn the refused connection into a checkout timeout instead of a role-limit refusal.
test.describe("assistant service connection limit", () => {
  test("refused overflow connection surfaces as 429 while every other service keeps working", async ({
    page,
    tableLock
  }) => {
    // The pool's geometry is the production default (5 base + 5 overflow,
    // E2E stack override): pinning every idle pool connection on the table
    // lock forces the next request to open a new connection, and that open is
    // refused by the role limit (FATAL 53300, see e2e/stack/serial-initdb/).
    // Warm the assistant pool and the core pools, so the cross-checks below
    // never need a new connection while the limit is set.
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);
    expect((await page.request.get(DOCUMENTS_URL)).status()).toBe(200);
    expect((await page.request.get(CONVERSATIONS_URL)).status()).toBe(200);

    const lock = await tableLock("assistants");
    const pinned: Promise<APIResponse>[] = [];
    await pinIdleConnections(
      ASSISTANTS_DB,
      { role: APP_ROLE.assistants },
      () => {
        // The pinned requests hold their pool connections on the lock for the
        // rest of the test; the default client timeout would abort them.
        const request = page.request.get(ASSISTANT_LIST_URL, { timeout: 0 });
        pinned.push(request);
        return request;
      }
    );

    // Headroom guard: a pool pinned up to its cap would degrade the refused
    // connection into a checkout timeout.
    expect(await countRoleSessions(ASSISTANTS_DB, APP_ROLE.assistants)).toBeLessThan(10);
    const sessions = await countRoleSessions(ASSISTANTS_DB, APP_ROLE.assistants);
    await restrictRoleConnections(ASSISTANTS_DB, APP_ROLE.assistants, refusalConnectionLimit(sessions));

    const overflow = await page.request.get(ASSISTANT_LIST_URL);
    expect(overflow.status()).toBe(429);
    expect(overflow.headers()["retry-after"]).toBe("5");

    // Healthy services: core on the other instance, served from idle pools.
    expect((await page.request.get(DOCUMENTS_URL)).status()).toBe(200);
    expect((await page.request.get(CONVERSATIONS_URL)).status()).toBe(200);

    await liftRoleConnections(ASSISTANTS_DB, APP_ROLE.assistants);
    await lock.release();
    const pinnedStatuses = (await Promise.all(pinned)).map(response => response.status());
    expect(pinnedStatuses.every(status => status === 200)).toBe(true);
  });
});

test.describe("assistant service database busy", () => {
  test("surfaces pool saturation as 429 with Retry-After through the gateway", async ({ page, tableLock }) => {
    const lock = await tableLock("assistants");
    // The E2E stack override caps the pool at ten connections (5 base + 5
    // overflow): ten requests hold them on the lock while the eleventh times
    // out on the checkout within ~0.5s. Promise.any returns the first
    // completed response, so the hung requests never delay the assertion.
    const wave = Array.from({ length: 11 }, () => page.request.get(ASSISTANT_LIST_URL));
    const first = await Promise.any(wave);
    expect(first.status()).toBe(429);
    expect(first.headers()["retry-after"]).toBe("5");
    await lock.release();
    // Drain the hung requests so none of them outlives the test.
    const statuses = (await Promise.all(wave)).map(response => response.status());
    expect(statuses.filter(status => status === 200).length).toBe(10);
    expect(statuses.filter(status => status === 429).length).toBe(1);
  });
});
