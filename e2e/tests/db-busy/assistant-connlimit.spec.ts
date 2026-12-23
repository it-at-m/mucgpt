import {
  APP_ROLE,
  ASSISTANTS_DB,
  countRoleSessions,
  liftRoleConnections,
  restrictRoleConnections,
  test,
  expect
} from "./helpers";

// C1: the assistant service's overflow connection attempt hits the role's
// CONNECTION LIMIT (FATAL 53300, see e2e/stack/busy-initdb/). The pool holds
// one base connection plus exactly one overflow connection (busy stack
// override): the first request pins the base connection on the table lock,
// the second must open the overflow connection and is refused by PostgreSQL.
//
// Today the refusal escapes the service as a 500 and the RefArch gateway
// rewrites it, losing the busy semantics entirely (no 429, no Retry-After).
// The pinned request proves recovery: it completes once the lock is released
// and the limit is lifted, without any service restart.
//
// The healthy services keep working throughout: core runs on the other
// PostgreSQL instance and serves from its idle pool connections, so no
// request of theirs needs a new connection while the assistant role is
// limited.

const ASSISTANT_LIST_URL = "/api/assistant?limit=5";
const PIN_DELAY_MS = 300;

test.describe("assistant service connection limit", () => {
  test("refused overflow connection loses the busy signal while every other service keeps working", async ({
    page,
    tableLock
  }) => {
    // Warm the pool so the first request checks out the existing base
    // connection instead of opening one.
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);

    const lock = await tableLock("assistants");
    const pinned = page.request.get(ASSISTANT_LIST_URL);
    await page.waitForTimeout(PIN_DELAY_MS);

    // Limit = the sessions that must keep working; any new connection of the
    // app role is refused from now on.
    const sessions = await countRoleSessions(ASSISTANTS_DB, APP_ROLE.assistants);
    await restrictRoleConnections(ASSISTANTS_DB, APP_ROLE.assistants, sessions);

    const overflow = page.request.get(ASSISTANT_LIST_URL);
    const response = await overflow;
    expect(response.status()).toBeGreaterThanOrEqual(400);
    // The gap under test: the busy semantics are lost on the way out.
    expect(response.status()).not.toBe(429);
    expect(response.headers()["retry-after"]).toBeUndefined();

    // Healthy services: core on the other instance, served from idle pools.
    expect((await page.request.get("/api/backend/v1/documents")).status()).toBe(200);
    expect((await page.request.get("/api/backend/v1/conversations")).status()).toBe(200);

    await liftRoleConnections(ASSISTANTS_DB, APP_ROLE.assistants);
    await lock.release();
    expect((await pinned).status()).toBe(200);
  });
});
