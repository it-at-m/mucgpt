import { test, expect } from "./helpers";

// B1: the assistant service reports pool saturation as 429 + Retry-After, and
// the RefArch gateway must forward that busy response unchanged (before the
// fix, backend 5xx was rewritten to a generic 400/500 and lost the busy
// semantics). The busy stack override (e2e/stack/docker-compose.busy.yml)
// caps the pool at two connections: the first two wave requests hold them on
// the lock while the rest time out on the checkout within ~0.5s.

const ASSISTANT_LIST_URL = "/api/assistant?limit=5";

test.describe("assistant service database busy", () => {
  test("surfaces pool saturation as 429 with Retry-After through the gateway", async ({ page, tableLock }) => {
    const lock = await tableLock("assistants");
    // Two requests check out the pool's two connections and block on the
    // lock; the others fail the pool checkout. Promise.any returns the first
    // completed response, so the hung requests never delay the assertion.
    const wave = Array.from({ length: 4 }, () => page.request.get(ASSISTANT_LIST_URL));
    const first = await Promise.any(wave);
    expect(first.status()).toBe(429);
    expect(first.headers()["retry-after"]).toBe("5");
    await lock.release();
  });
});
