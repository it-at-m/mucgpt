// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";

import { announcementsApi } from "./core-client";

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it("fails without reloading the page when the session has expired", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ type: "opaqueredirect", ok: false, status: 0 }));

    await expect(announcementsApi()).rejects.toThrow("Failed to get announcements");

    expect(vi.getTimerCount()).toBe(0);
});
