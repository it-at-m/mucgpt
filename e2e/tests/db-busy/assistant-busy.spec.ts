import { test, expect } from "./helpers";

// B1: the assistant service reports pool saturation as 429 + Retry-After, and
// the RefArch gateway must forward that busy response unchanged (before the
// fix, backend 5xx was rewritten to a generic 400/500 and lost the busy
// semantics). The tiny pools (e2e/stack/docker-compose.busy.yml) make the
// first wave request hold the single pool connection on the lock while the
// rest time out within ~0.5s.

const ASSISTANT_LIST_URL = "/api/assistant?limit=5";

test.describe("assistant service database busy", () => {
  test("surfaces pool saturation as 429 with Retry-After through the gateway", async ({ page, tableLock }) => {
    const lock = await tableLock("assistants");
    // One request checks out the pool's only connection and blocks on the
    // lock; the others fail the pool checkout. Promise.any returns the first
    // completed response, so the hung request never delays the assertion.
    const wave = Array.from({ length: 4 }, () => page.request.get(ASSISTANT_LIST_URL));
    const first = await Promise.any(wave);
    expect(first.status()).toBe(429);
    expect(first.headers()["retry-after"]).toBe("5");
    await lock.release();
  });
});
