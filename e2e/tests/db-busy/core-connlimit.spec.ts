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
// CONNECTION LIMIT (FATAL 53300, see e2e/stack/busy-initdb/). Every core pool
// holds one base connection plus exactly one overflow connection (busy stack
// override): one request pins the base connection of the pool under test on a
// table lock, the next must open the overflow connection and is refused by
// PostgreSQL.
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
const PIN_DELAY_MS = 300;

/** Expectations for the engine paths while the 53300 handling is unfixed. */
async function expectLostBusySignal(response: APIResponse): Promise<void> {
  expect(response.status()).toBeGreaterThanOrEqual(400);
  expect(response.status()).not.toBe(429);
  expect(response.headers()["retry-after"]).toBeUndefined();
}

test.describe("core service connection limit", () => {
  // C2: conversation pool (psycopg). The delete wave of B3, but with the role
  // limit set: the second delete's overflow connection is refused and the
  // pool reports its checkout timeout as 429 instead of blocking.
  test("conversation pool: refused overflow connection surfaces as 429 while every other service keeps working", async ({
    page,
    llm,
    tableLock
  }) => {
    const conversationId = await createConversation(llm, page);
    const xsrfToken = (await page.context().cookies()).find(cookie => cookie.name === "XSRF-TOKEN")?.value;

    const lock = await tableLock("chats");
    const pinned = page.request.delete(`/api/backend/v1/conversations/${conversationId}`, {
      headers: xsrfToken ? { "X-XSRF-TOKEN": xsrfToken } : undefined
    });
    await page.waitForTimeout(PIN_DELAY_MS);

    const sessions = await countRoleSessions(CHECKPOINTS_DB, APP_ROLE.chats);
    await restrictRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats, sessions);

    const overflow = await page.request.delete(`/api/backend/v1/conversations/${conversationId}`, {
      headers: xsrfToken ? { "X-XSRF-TOKEN": xsrfToken } : undefined
    });
    expect(overflow.status()).toBe(429);
    expect(overflow.headers()["retry-after"]).toBe("5");

    // Healthy services: assistant on the other instance, core pools with
    // idle base connections.
    expect((await page.request.get(DOCUMENTS_URL)).status()).toBe(200);
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);
    expect((await page.request.get(CONVERSATIONS_URL)).status()).toBe(200);

    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats);
    await lock.release();
    expect((await pinned).status()).toBe(204);
  });

  // C4: chats/canvas engine (SQLAlchemy).
  test("chats engine: refused overflow connection loses the busy signal while every other service keeps working", async ({
    page,
    tableLock
  }) => {
    const lock = await tableLock("chats");
    const pinned = page.request.get(CONVERSATIONS_URL);
    await page.waitForTimeout(PIN_DELAY_MS);

    const sessions = await countRoleSessions(CHECKPOINTS_DB, APP_ROLE.chats);
    await restrictRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats, sessions);

    const overflow = await page.request.get(CONVERSATIONS_URL);
    await expectLostBusySignal(overflow);

    expect((await page.request.get(DOCUMENTS_URL)).status()).toBe(200);
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);

    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats);
    await lock.release();
    expect((await pinned).status()).toBe(200);
  });

  // C5: document catalog engine (SQLAlchemy).
  test("catalog engine: refused overflow connection loses the busy signal while every other service keeps working", async ({
    page,
    tableLock
  }) => {
    const lock = await tableLock("documents");
    const pinned = page.request.get(DOCUMENTS_URL);
    await page.waitForTimeout(PIN_DELAY_MS);

    const sessions = await countRoleSessions(CHECKPOINTS_DB, APP_ROLE.chats);
    await restrictRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats, sessions);

    const overflow = await page.request.get(DOCUMENTS_URL);
    await expectLostBusySignal(overflow);

    expect((await page.request.get(CONVERSATIONS_URL)).status()).toBe(200);
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);

    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats);
    await lock.release();
    expect((await pinned).status()).toBe(200);
  });

  // C3: document store pool (psycopg). An upload's body write pins the pool's
  // base connection on the store-table lock; the second upload's overflow
  // connection is refused and its pool checkout times out as 429. Two slots
  // of slack cover the dedicated (unpooled) advisory work-lock connections
  // each ingestion opens before its body write.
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
    const sessions = await countRoleSessions(CHECKPOINTS_DB, APP_ROLE.store);
    await restrictRoleConnections(CHECKPOINTS_DB, APP_ROLE.store, sessions + 2);

    const wave = [upload(), upload()];
    // Whichever upload loses the checkout race is refused the overflow
    // connection and reports the pool timeout; the winner pins the base
    // connection on the lock and completes after release.
    const first = await Promise.any(wave);
    expect(first.status()).toBe(429);
    expect(first.headers()["retry-after"]).toBe("5");

    expect((await page.request.get(DOCUMENTS_URL)).status()).toBe(200);
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);

    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.store);
    await lock.release();
    const statuses = (await Promise.all(wave)).map(response => response.status()).sort();
    expect(statuses[0]).toBe(429);
    expect(statuses[1]).toBeLessThan(300);
  });
});
