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
// CONNECTION LIMIT (FATAL 53300, see e2e/stack/serial-initdb/). The pool's
// geometry is the production default (5 base + 5 overflow, serial stack
// override): the first five requests drain every idle base connection and
// hold them on the table lock, so the sixth must open a new connection - and
// that open is refused by the role limit.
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
const ASSISTANT_POOL_BASE = 5;
const PIN_DELAY_MS = 500;

test.describe("assistant service connection limit", () => {
  test("refused overflow connection loses the busy signal while every other service keeps working", async ({
    page,
    tableLock
  }) => {
    // Warm the pool so its base connections exist.
    expect((await page.request.get(ASSISTANT_LIST_URL)).status()).toBe(200);

    const lock = await tableLock("assistants");
    // Drain every idle base connection; requests beyond the idle count open
    // their own connection (allowed, the limit is not set yet). All end up
    // pinned on the lock.
    const pinned = Array.from({ length: ASSISTANT_POOL_BASE }, () => page.request.get(ASSISTANT_LIST_URL));
    await page.waitForTimeout(PIN_DELAY_MS);

    // Limit = the sessions that must keep working; any new connection of the
    // app role is refused from now on.
    const sessions = await countRoleSessions(ASSISTANTS_DB, APP_ROLE.assistants);
    await restrictRoleConnections(ASSISTANTS_DB, APP_ROLE.assistants, sessions);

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
    expect(pinnedStatuses).toEqual([200, 200, 200, 200, 200]);
  });
});
