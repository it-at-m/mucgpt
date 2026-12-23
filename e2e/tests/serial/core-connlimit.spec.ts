import { type APIResponse } from "@playwright/test";

import {
  APP_ROLE,
  ASSISTANTS_DB,
  CHECKPOINTS_DB,
  CONNECTION_LIMIT_MARGIN,
  countRoleSessions,
  liftRoleConnections,
  pinIdleConnections,
  restrictRoleConnections,
  test,
  expect
} from "./helpers";
import { createConversation } from "./conversation";

// C2-C5: the core service's overflow connection attempts hit the role's
// CONNECTION LIMIT (FATAL 53300, see e2e/stack/serial-initdb/). Each test
// pins every idle connection of the pool under test on a table lock
// (pinIdleConnections re-measures until none are left, because background
// work releases connections into idle while the test runs), so the next
// request must open a new connection - and that open is refused by the role
// limit.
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
// their idle connections, so no request of theirs needs a new connection
// while the core role is limited. The other core pools are warmed before the
// limit is set for exactly that reason.

const DOCUMENTS_URL = "/api/backend/v1/documents";
const CONVERSATIONS_URL = "/api/backend/v1/conversations";
const ASSISTANT_LIST_URL = "/api/assistant?limit=5";

/** Expectations for the engine paths while the 53300 handling is unfixed. */
async function expectLostBusySignal(response: APIResponse): Promise<void> {
  expect(response.status()).toBeGreaterThanOrEqual(400);
  expect(response.status()).not.toBe(429);
  expect(response.headers()["retry-after"]).toBeUndefined();
}

/** Opens one connection in every core pool that is not under test. */
async function warmOtherCorePools(page: {
  request: { get(url: string): Promise<APIResponse> };
}): Promise<void> {
  expect((await page.request.get(DOCUMENTS_URL)).status()).toBe(200);
  expect((await page.request.get(CONVERSATIONS_URL)).status()).toBe(200);
}

test.describe("core service connection limit", () => {
  // C2: conversation pool (psycopg). The delete wave of B3, but with the
  // role limit set: the refused connection attempt is reported as the pool's
  // checkout timeout.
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
      const request = page.request.delete(`/api/backend/v1/conversations/${conversationId}`, {
        headers: xsrfToken ? { "X-XSRF-TOKEN": xsrfToken } : undefined,
        timeout: 0
      });
      pinned.push(request);
      return request;
    };

    await warmOtherCorePools(page);

    const lock = await tableLock("chats");
    await pinIdleConnections(CHECKPOINTS_DB, { applicationName: "mucgpt-conversations" }, deleteConversation, ms =>
      page.waitForTimeout(ms)
    );

    const sessions = await countRoleSessions(CHECKPOINTS_DB, APP_ROLE.chats);
    await restrictRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats, sessions - CONNECTION_LIMIT_MARGIN);

    // A wave instead of a single request: if background work releases a pool
    // connection in the window between pinning and the limit, one wave
    // request checks it out and blocks on the lock while the others are
    // refused - Promise.any returns the refusal as soon as it settles.
    const wave = Array.from({ length: 3 }, deleteConversation);
    const first = await Promise.any(wave);
    expect(first.status()).toBe(429);
    expect(first.headers()["retry-after"]).toBe("5");

    // Healthy services: assistant on the other instance, core pools with
    // idle connections. The conversations listing is NOT cross-checked here:
    // it reads the chats table this test locks.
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

  // C4: chats/canvas engine (SQLAlchemy).
  test("chats engine: refused overflow connection loses the busy signal while every other service keeps working", async ({
    page,
    tableLock
  }) => {
    await warmOtherCorePools(page);

    const lock = await tableLock("chats");
    const pinned: Promise<APIResponse>[] = [];
    await pinIdleConnections(
      CHECKPOINTS_DB,
      { applicationName: "mucgpt-chats" },
      () => {
        const request = page.request.get(CONVERSATIONS_URL, { timeout: 0 });
        pinned.push(request);
        return request;
      },
      ms => page.waitForTimeout(ms)
    );

    const sessions = await countRoleSessions(CHECKPOINTS_DB, APP_ROLE.chats);
    await restrictRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats, sessions - CONNECTION_LIMIT_MARGIN);

    const overflow = await page.request.get(CONVERSATIONS_URL);
    await expectLostBusySignal(overflow);

    expect((await page.request.get(DOCUMENTS_URL)).status()).toBe(200);
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);

    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats);
    await lock.release();
    const pinnedStatuses = (await Promise.all(pinned)).map(response => response.status());
    expect(pinnedStatuses.every(status => status === 200)).toBe(true);
  });

  // C5: document catalog engine (SQLAlchemy).
  test("catalog engine: refused overflow connection loses the busy signal while every other service keeps working", async ({
    page,
    tableLock
  }) => {
    await warmOtherCorePools(page);

    const lock = await tableLock("documents");
    const pinned: Promise<APIResponse>[] = [];
    await pinIdleConnections(
      CHECKPOINTS_DB,
      { applicationName: "mucgpt-catalog" },
      () => {
        const request = page.request.get(DOCUMENTS_URL, { timeout: 0 });
        pinned.push(request);
        return request;
      },
      ms => page.waitForTimeout(ms)
    );

    const sessions = await countRoleSessions(CHECKPOINTS_DB, APP_ROLE.chats);
    await restrictRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats, sessions - CONNECTION_LIMIT_MARGIN);

    const overflow = await page.request.get(DOCUMENTS_URL);
    await expectLostBusySignal(overflow);

    expect((await page.request.get(CONVERSATIONS_URL)).status()).toBe(200);
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);

    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.chats);
    await lock.release();
    const pinnedStatuses = (await Promise.all(pinned)).map(response => response.status());
    expect(pinnedStatuses.every(status => status === 200)).toBe(true);
  });

  // C3: document store pool (psycopg). Upload body writes pin the pool's
  // idle connections on the store-table lock; the next upload's connection
  // attempt is refused and its pool checkout times out as 429. The limit
  // gets one slot of slack for the refused upload's dedicated (unpooled)
  // advisory work-lock connection, which ingestion opens before its body
  // write. Uploads answer 202 while the document waits for review; the
  // uploads are deleted afterwards so the ten library slots never fill up.
  test("document store pool: refused overflow connection surfaces as 429 while every other service keeps working", async ({
    page,
    tableLock
  }) => {
    const xsrfToken = (await page.context().cookies()).find(cookie => cookie.name === "XSRF-TOKEN")?.value;
    const pinned: Promise<APIResponse>[] = [];
    const upload = () => {
      // See the conversation pool test: the pinned uploads hang by design.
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

    await warmOtherCorePools(page);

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
    await pinIdleConnections(CHECKPOINTS_DB, { applicationName: "mucgpt-document-store" }, upload, ms =>
      page.waitForTimeout(ms)
    );

    const sessions = await countRoleSessions(CHECKPOINTS_DB, APP_ROLE.store);
    // One slot of slack for the overflow upload's dedicated advisory work-lock
    // connection: the upload must reach the document store pool's checkout,
    // so the refusal there is the one under test.
    await restrictRoleConnections(CHECKPOINTS_DB, APP_ROLE.store, sessions + 1);

    const overflow = await upload();
    expect(overflow.status()).toBe(429);
    expect(overflow.headers()["retry-after"]).toBe("5");

    expect((await page.request.get(DOCUMENTS_URL)).status()).toBe(200);
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);

    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.store);
    await lock.release();
    const pinnedResponses = await Promise.all(pinned);
    const pinnedStatuses = pinnedResponses.map(response => response.status());
    // The wave uploads that were refused answer 429; every upload that held a
    // document store connection completes with 202 after the release.
    expect(
      pinnedStatuses,
      `expected 202s and 429s, got ${JSON.stringify(pinnedStatuses)}`
    ).toEqual(pinnedStatuses.map(status => (status === 429 ? 429 : 202)));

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
