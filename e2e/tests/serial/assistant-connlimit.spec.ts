import { type APIResponse } from "@playwright/test";

import {
  CONNECTION_LIMIT_MARGIN,
  APP_ROLE,
  ASSISTANTS_DB,
  countRoleSessions,
  liftRoleConnections,
  pinIdleConnections,
  restrictRoleConnections,
  test,
  expect
} from "./helpers";

// C1: the assistant service's overflow connection attempt hits the role's
// CONNECTION LIMIT (FATAL 53300, see e2e/stack/serial-initdb/). The pool's
// geometry is the production default (5 base + 5 overflow, E2E stack
// override): the test pins every idle pool connection on the table lock
// (pinIdleConnections re-measures until none are left), so the next request
// must open a new connection - and that open is refused by the role limit.
//
// Today the refusal escapes the service as a 500 and the RefArch gateway
// rewrites it, losing the busy semantics entirely (no 429, no Retry-After).
// The pinned requests prove recovery: they complete once the lock is released
// and the limit is lifted, without any service restart.
//
// The healthy services keep working throughout: core runs on the other
// PostgreSQL instance and serves from its idle pool connections, so no
// request of theirs needs a new connection while the assistant role is
// limited.

const ASSISTANT_LIST_URL = "/api/assistant?limit=5";

test.describe("assistant service connection limit", () => {
  test("refused overflow connection loses the busy signal while every other service keeps working", async ({
    page,
    tableLock
  }) => {
    // Warm the assistant pool and the core pools, so the cross-checks below
    // never need a new connection while the limit is set.
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);
    expect((await page.request.get("/api/backend/v1/documents")).status()).toBe(200);
    expect((await page.request.get("/api/backend/v1/conversations")).status()).toBe(200);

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
      },
      ms => page.waitForTimeout(ms)
    );

    // Limit = the sessions that must keep working; any new connection of the
    // app role is refused from now on.
    const sessions = await countRoleSessions(ASSISTANTS_DB, APP_ROLE.assistants);
    await restrictRoleConnections(ASSISTANTS_DB, APP_ROLE.assistants, sessions - CONNECTION_LIMIT_MARGIN);

    const overflow = await page.request.get(ASSISTANT_LIST_URL);
    expect(overflow.status()).toBeGreaterThanOrEqual(400);
    // The gap under test: the busy semantics are lost on the way out.
    expect(overflow.status()).not.toBe(429);
    expect(overflow.headers()["retry-after"]).toBeUndefined();

    // Healthy services: core on the other instance, served from idle pools.
    expect((await page.request.get("/api/backend/v1/documents")).status()).toBe(200);
    expect((await page.request.get("/api/backend/v1/conversations")).status()).toBe(200);

    await liftRoleConnections(ASSISTANTS_DB, APP_ROLE.assistants);
    await lock.release();
    const pinnedStatuses = (await Promise.all(pinned)).map(response => response.status());
    expect(pinnedStatuses.every(status => status === 200)).toBe(true);
  });
});
