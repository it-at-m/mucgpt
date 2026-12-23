import { test, expect } from "./helpers";

// B2: the core service reports document-catalog contention as 429 +
// Retry-After through the gateway (the catalog engine's statement timeout and
// the pool checkout both classify as database busy). Same mechanics as the
// assistant spec, but for the checkpoints database and the core bouncer.

const DOCUMENTS_URL = "/api/backend/v1/documents";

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
  });
});
