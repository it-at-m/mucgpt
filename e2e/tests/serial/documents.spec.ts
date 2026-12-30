import { type APIResponse, type Page } from "@playwright/test";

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

const LOCK_SESSIONS = "mucgpt-document-lock";
// Default of db.document_lock_max_size, which the E2E stack does not override.
const MAX_LOCK_SESSIONS = 3;

async function xsrfHeaders(page: Page): Promise<Record<string, string>> {
  const token = (await page.context().cookies()).find(cookie => cookie.name === "XSRF-TOKEN")?.value;
  return token ? { "X-XSRF-TOKEN": token } : {};
}

async function uploadDocument(page: Page, name: string): Promise<APIResponse> {
  return page.request.post(DOCUMENTS_URL, {
    multipart: { file: { name, mimeType: "text/plain", buffer: Buffer.from(`MUCGPT e2e text of ${name}`) } },
    headers: await xsrfHeaders(page),
    timeout: 45_000
  });
}

async function listDocuments(page: Page): Promise<{ id: string }[]> {
  const response = await page.request.get(DOCUMENTS_URL);
  expect(response.status()).toBe(200);
  return response.json();
}

/** The library holds ten slots per user, so every upload test starts and ends with an empty one. */
async function clearLibrary(page: Page): Promise<void> {
  for (const { id } of await listDocuments(page)) {
    const deleted = await page.request.delete(`${DOCUMENTS_URL}/${id}`, { headers: await xsrfHeaders(page) });
    expect(deleted.status()).toBe(204);
  }
}

/** Refuses every new connection of the core service while its open pool connections keep working. */
async function refuseNewCoreConnections(): Promise<void> {
  await expect.poll(() => countPoolSessions(CHECKPOINTS_DB, LOCK_SESSIONS)).toBe(0);
  const sessions = await countRoleSessions(CHECKPOINTS_DB, APP_ROLE.documents);
  await restrictRoleConnections(CHECKPOINTS_DB, APP_ROLE.documents, refusalConnectionLimit(sessions));
}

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

test.describe("document uploads on a crowded database", () => {
  test.beforeEach(async ({ page }) => {
    await clearLibrary(page);
    // Opens the pooled connections an upload needs, so only its lock session is new.
    expect((await uploadDocument(page, "warm-up.txt")).status()).toBe(202);
    await clearLibrary(page);
  });

  test.afterEach(async ({ page }) => {
    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.documents);
    await clearLibrary(page);
  });

  test("parallel uploads queue for a few lock sessions and all succeed", async ({ page, tableLock }) => {
    const lock = await tableLock("store");
    const uploads = Array.from({ length: 6 }, (_, index) => uploadDocument(page, `queued-${index}.txt`));

    await expect
      .poll(() => countPoolSessions(CHECKPOINTS_DB, LOCK_SESSIONS))
      .toBeGreaterThanOrEqual(MAX_LOCK_SESSIONS);
    // Gives uploads beyond the cap the time to open a session if nothing holds them back.
    await page.waitForTimeout(2_000);
    expect(await countPoolSessions(CHECKPOINTS_DB, LOCK_SESSIONS)).toBe(MAX_LOCK_SESSIONS);

    await lock.release();
    const statuses = (await Promise.all(uploads)).map(response => response.status());
    expect(statuses).toEqual(uploads.map(() => 202));
  });

  test("an upload survives a database that refuses connections for a moment", async ({ page }) => {
    await refuseNewCoreConnections();
    const upload = uploadDocument(page, "short-refusal.txt");

    const outcome = await Promise.race([
      upload.then(response => response.status()),
      page.waitForTimeout(3_000).then(() => "waiting" as const)
    ]);
    expect(outcome).toBe("waiting");

    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.documents);
    expect((await upload).status()).toBe(202);
  });

  test("an upload gives up with 429 while the database stays full and leaves no document behind", async ({ page }) => {
    await refuseNewCoreConnections();

    const refused = await uploadDocument(page, "long-refusal.txt");
    expect(refused.status()).toBe(429);
    expect(refused.headers()["retry-after"]).toBe("5");

    // Everything served from open connections keeps working.
    expect(await listDocuments(page)).toEqual([]);
    expect((await page.request.get(CONVERSATIONS_URL)).status()).toBe(200);
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);

    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.documents);
    expect((await uploadDocument(page, "after-refusal.txt")).status()).toBe(202);
  });
});
