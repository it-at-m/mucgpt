import { test, expect } from "./helpers";

// B1: the assistant service reports pool saturation as 429 + Retry-After, and
// the RefArch gateway must forward that busy response unchanged (before the
// fix, backend 5xx was rewritten to a generic 400/500 and lost the busy
// semantics). The serial stack override (e2e/stack/docker-compose.serial.yml)
// caps the pool at ten connections (5 base + 5 overflow): the first ten wave
// requests hold them on the lock while the eleventh times out on the checkout
// within ~0.5s.

const ASSISTANT_LIST_URL = "/api/assistant?limit=5";

test.describe("assistant service database busy", () => {
  test("surfaces pool saturation as 429 with Retry-After through the gateway", async ({ page, tableLock }) => {
    const lock = await tableLock("assistants");
    // Ten requests check out the pool's ten connections and block on the
    // lock; the eleventh fails the pool checkout. Promise.any returns the
    // first completed response, so the hung requests never delay the
    // assertion.
    const wave = Array.from({ length: 11 }, () => page.request.get(ASSISTANT_LIST_URL));
    const first = await Promise.any(wave);
    expect(first.status()).toBe(429);
    expect(first.headers()["retry-after"]).toBe("5");
    await lock.release();
  });
});
