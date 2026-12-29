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
  liftRoleConnections,
  pinIdleConnections,
  restrictRoleConnections,
  test,
  expect
} from "./helpers";

// Runs before the saturation spec: the saturation wave inflates the catalog pool to its cap, and a pinned pool at its cap would turn the refused connection into a checkout timeout instead of a role-limit refusal.
test.describe("core service connection limit", () => {
  test("catalog engine: refused overflow connection surfaces as 429 while every other service keeps working", async ({
    page,
    tableLock
  }) => {
    // Warm the other core pools, so the cross-checks below never need a new
    // connection while the limit is set.
    expect((await page.request.get(DOCUMENTS_URL)).status()).toBe(200);
    expect((await page.request.get(CONVERSATIONS_URL)).status()).toBe(200);

    const lock = await tableLock("documents");
    const pinned: Promise<APIResponse>[] = [];
    await pinIdleConnections(
      CHECKPOINTS_DB,
      { applicationName: "mucgpt-catalog" },
      () => {
        const request = page.request.get(DOCUMENTS_URL, { timeout: 0 });
        pinned.push(request);
        return request;
      }
    );

    // Headroom guard: the catalog engine must sit below its cap (4).
    expect(await countPoolSessions(CHECKPOINTS_DB, "mucgpt-catalog")).toBeLessThan(4);
    const sessions = await countRoleSessions(CHECKPOINTS_DB, APP_ROLE.chats);
    await restrictRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats, refusalConnectionLimit(sessions));

    const overflow = await page.request.get(DOCUMENTS_URL);
    expect(overflow.status()).toBe(429);
    expect(overflow.headers()["retry-after"]).toBe("5");

    expect((await page.request.get(CONVERSATIONS_URL)).status()).toBe(200);
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);

    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats);
    await lock.release();
    const pinnedStatuses = (await Promise.all(pinned)).map(response => response.status());
    expect(pinnedStatuses.every(status => status === 200)).toBe(true);
  });

  test("document store pool: refused overflow connection surfaces as 429 while every other service keeps working", async ({
    page,
    tableLock
  }) => {
    const xsrfToken = (await page.context().cookies()).find(cookie => cookie.name === "XSRF-TOKEN")?.value;
    const pinned: Promise<APIResponse>[] = [];
    const upload = () => {
      // The pinned uploads hold their pool connections on the lock for the
      // rest of the test; the default client timeout would abort them.
      const request = page.request.post(DOCUMENTS_URL, {
        multipart: {
          file: {
            name: "connection-limit.txt",
            mimeType: "text/plain",
            buffer: Buffer.from("MUCGPT connection limit e2e test")
          }
        },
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

    // The library holds ten slots per user; earlier failed runs of this very
    // test leave pending-review documents behind. Purge before uploading so
    // the uploads cannot run into the library-full 409.
    const library = (await page.request.get(DOCUMENTS_URL)).json() as Promise<{ id: string }[]>;
    for (const document of await library) {
      const deleted = await page.request.delete(`${DOCUMENTS_URL}/${document.id}`, {
        headers: xsrfToken ? { "X-XSRF-TOKEN": xsrfToken } : undefined
      });
      expect(deleted.status()).toBe(204);
    }

    const lock = await tableLock("store");
    // Upload body writes pin the pool's idle connections on the store-table
    // lock; the next upload's connection attempt is refused and surfaces as
    // 429.
    await pinIdleConnections(CHECKPOINTS_DB, { applicationName: "mucgpt-document-store" }, upload,
    );

    // Headroom guard: the document store pool must sit below its cap (8).
    expect(await countPoolSessions(CHECKPOINTS_DB, "mucgpt-document-store")).toBeLessThan(8);
    const sessions = await countRoleSessions(CHECKPOINTS_DB, APP_ROLE.store);
    await restrictRoleConnections(CHECKPOINTS_DB, APP_ROLE.store, refusalConnectionLimit(sessions));

    // The overflow upload's connection attempt is refused on its dedicated
    // advisory work-lock connect (ingestion connects outside the pools before
    // its body write), which the busy handler reports as 429.
    const overflow = await upload();
    expect(overflow.status()).toBe(429);
    expect(overflow.headers()["retry-after"]).toBe("5");

    expect((await page.request.get(DOCUMENTS_URL)).status()).toBe(200);
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);

    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.store);
    await lock.release();
    const pinnedResponses = await Promise.all(pinned);
    const pinnedStatuses = pinnedResponses.map(response => response.status());
    // Uploads that were refused while the pool converged answer 429; every
    // upload that held a document store connection completes with 202 after
    // the release - and at least one must have pinned the pool on the lock.
    expect(
      pinnedStatuses,
      `expected 202s and 429s, got ${JSON.stringify(pinnedStatuses)}`
    ).toEqual(pinnedStatuses.map(status => (status === 429 ? 429 : 202)));
    expect(pinnedStatuses).toContain(202);

    // Uploads answer 202 while the document waits for review; delete them so
    // the ten library slots never fill up.
    const documentIds: string[] = [];
    for (const response of pinnedResponses) {
      const body = (await response.json()) as { id?: string };
      if (body.id) documentIds.push(body.id);
    }
    for (const id of documentIds) {
      const deleted = await page.request.delete(`${DOCUMENTS_URL}/${id}`, {
        headers: xsrfToken ? { "X-XSRF-TOKEN": xsrfToken } : undefined
      });
      expect(deleted.status()).toBe(204);
    }
  });
});

test.describe("core service database busy", () => {
  test("surfaces document catalog contention as 429 with Retry-After through the gateway", async ({ page, tableLock }) => {
    const lock = await tableLock("documents");
    // The catalog engine caps at four connections (2 base + 2 overflow): four
    // requests hold them on the lock, the fifth fails the pool checkout.
    const wave = Array.from({ length: 5 }, () => page.request.get(DOCUMENTS_URL));
    const first = await Promise.any(wave);
    expect(first.status()).toBe(429);
    expect(first.headers()["retry-after"]).toBe("5");
    await lock.release();
    // Drain the hung requests so none of them outlives the test.
    const statuses = (await Promise.all(wave)).map(response => response.status());
    expect(statuses.filter(status => status === 200).length).toBe(4);
    expect(statuses.filter(status => status === 429).length).toBe(1);
  });
});
