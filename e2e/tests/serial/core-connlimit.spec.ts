import { type APIResponse } from "@playwright/test";

import {
  APP_ROLE,
  ASSISTANTS_DB,
  CHECKPOINTS_DB,
  countRoleSessions,
  liftRoleConnections,
  restrictRoleConnections,
  test,
  expect
} from "./helpers";
import { createConversation } from "./conversation";

// C2-C5: the core service's overflow connection attempts hit the role's
// CONNECTION LIMIT (FATAL 53300, see e2e/stack/serial-initdb/). The pool
// geometry is production-like (serial stack override): each test first drains
// every idle base connection of the pool under test by pinning its requests
// on a table lock, so the next request must open a new connection - and that
// open is refused by the role limit.
//
// The two psycopg pools (conversation, document store) retry the refused
// connect in the background and report a pool checkout timeout as 429 +
// Retry-After - the correct busy semantics. The two SQLAlchemy engines
// (chats, catalog) raise the refusal into the request: today it escapes as a
// 500 and the RefArch gateway rewrites it, losing the busy semantics (no 429,
// no Retry-After). The pinned requests prove recovery after the limit is
// lifted and the lock released, without any service restart.
//
// The healthy services keep working throughout: the assistant service runs on
// the other PostgreSQL instance, and the core pools not under test serve from
// their idle base connections, so no request of theirs needs a new connection
// while the core role is limited.

const DOCUMENTS_URL = "/api/backend/v1/documents";
const CONVERSATIONS_URL = "/api/backend/v1/conversations";
const ASSISTANT_LIST_URL = "/api/assistant?limit=5";
const PIN_DELAY_MS = 500;

/** Expectations for the engine paths while the 53300 handling is unfixed. */
async function expectLostBusySignal(response: APIResponse): Promise<void> {
  expect(response.status()).toBeGreaterThanOrEqual(400);
  expect(response.status()).not.toBe(429);
  expect(response.headers()["retry-after"]).toBeUndefined();
}

test.describe("core service connection limit", () => {
  // C2: conversation pool (psycopg, min 4). The delete wave of B3, but with
  // the role limit set: the refused connection attempt is reported as the
  // pool's checkout timeout.
  test("conversation pool: refused overflow connection surfaces as 429 while every other service keeps working", async ({
    page,
    llm,
    tableLock
  }) => {
    const conversationId = await createConversation(llm, page);
    const xsrfToken = (await page.context().cookies()).find(cookie => cookie.name === "XSRF-TOKEN")?.value;
    const deleteConversation = () =>
      page.request.delete(`/api/backend/v1/conversations/${conversationId}`, {
        headers: xsrfToken ? { "X-XSRF-TOKEN": xsrfToken } : undefined
      });

    const lock = await tableLock("chats");
    const pinned = Array.from({ length: 4 }, deleteConversation);
    await page.waitForTimeout(PIN_DELAY_MS);

    const sessions = await countRoleSessions(CHECKPOINTS_DB, APP_ROLE.chats);
    await restrictRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats, sessions);

    const overflow = await deleteConversation();
    expect(overflow.status()).toBe(429);
    expect(overflow.headers()["retry-after"]).toBe("5");

    // Healthy services: assistant on the other instance, core pools with
    // idle base connections.
    expect((await page.request.get(DOCUMENTS_URL)).status()).toBe(200);
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);
    expect((await page.request.get(CONVERSATIONS_URL)).status()).toBe(200);

    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats);
    await lock.release();
    const pinnedStatuses = (await Promise.all(pinned)).map(response => response.status());
    expect(pinnedStatuses).toEqual([204, 204, 204, 204]);
  });

  // C4: chats/canvas engine (SQLAlchemy, pool_size 5).
  test("chats engine: refused overflow connection loses the busy signal while every other service keeps working", async ({
    page,
    tableLock
  }) => {
    const lock = await tableLock("chats");
    const pinned = Array.from({ length: 5 }, () => page.request.get(CONVERSATIONS_URL));
    await page.waitForTimeout(PIN_DELAY_MS);

    const sessions = await countRoleSessions(CHECKPOINTS_DB, APP_ROLE.chats);
    await restrictRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats, sessions);

    const overflow = await page.request.get(CONVERSATIONS_URL);
    await expectLostBusySignal(overflow);

    expect((await page.request.get(DOCUMENTS_URL)).status()).toBe(200);
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);

    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats);
    await lock.release();
    const pinnedStatuses = (await Promise.all(pinned)).map(response => response.status());
    expect(pinnedStatuses).toEqual([200, 200, 200, 200, 200]);
  });

  // C5: document catalog engine (SQLAlchemy, pool_size 2).
  test("catalog engine: refused overflow connection loses the busy signal while every other service keeps working", async ({
    page,
    tableLock
  }) => {
    const lock = await tableLock("documents");
    const pinned = Array.from({ length: 2 }, () => page.request.get(DOCUMENTS_URL));
    await page.waitForTimeout(PIN_DELAY_MS);

    const sessions = await countRoleSessions(CHECKPOINTS_DB, APP_ROLE.chats);
    await restrictRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats, sessions);

    const overflow = await page.request.get(DOCUMENTS_URL);
    await expectLostBusySignal(overflow);

    expect((await page.request.get(CONVERSATIONS_URL)).status()).toBe(200);
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);

    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats);
    await lock.release();
    const pinnedStatuses = (await Promise.all(pinned)).map(response => response.status());
    expect(pinnedStatuses).toEqual([200, 200]);
  });

  // C3: document store pool (psycopg, min 4). Upload body writes pin the
  // pool's idle connections on the store-table lock; the next upload's
  // connection attempt is refused and its pool checkout times out as 429.
  // The limit gets one slot of slack for the refused upload's dedicated
  // (unpooled) advisory work-lock connection, which ingestion opens before
  // its body write.
  test("document store pool: refused overflow connection surfaces as 429 while every other service keeps working", async ({
    page,
    tableLock
  }) => {
    const xsrfToken = (await page.context().cookies()).find(cookie => cookie.name === "XSRF-TOKEN")?.value;
    const upload = () =>
      page.request.post(DOCUMENTS_URL, {
        multipart: {
          file: {
            name: "connection-limit.txt",
            mimeType: "text/plain",
            buffer: Buffer.from("MUCGPT connection limit e2e test")
          }
        },
        headers: xsrfToken ? { "X-XSRF-TOKEN": xsrfToken } : undefined
      });

    expect((await page.request.get(DOCUMENTS_URL)).status()).toBe(200);

    const lock = await tableLock("store");
    const pinned = Array.from({ length: 4 }, upload);
    await page.waitForTimeout(PIN_DELAY_MS);

    const sessions = await countRoleSessions(CHECKPOINTS_DB, APP_ROLE.store);
    await restrictRoleConnections(CHECKPOINTS_DB, APP_ROLE.store, sessions + 1);

    const overflow = await upload();
    expect(overflow.status()).toBe(429);
    expect(overflow.headers()["retry-after"]).toBe("5");

    expect((await page.request.get(DOCUMENTS_URL)).status()).toBe(200);
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);

    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.store);
    await lock.release();
    const pinnedStatuses = (await Promise.all(pinned)).map(response => response.status()).sort();
    expect(pinnedStatuses).toEqual([200, 200, 200, 200]);
  });
});
