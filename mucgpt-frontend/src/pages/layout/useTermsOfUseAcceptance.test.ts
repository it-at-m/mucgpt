// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useTermsOfUseAcceptance } from "./useTermsOfUseAcceptance";

beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 31, 23, 58));
});

afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
});

it("keeps the acceptance for the day it was given", () => {
    const { result } = renderHook(useTermsOfUseAcceptance);
    expect(result.current.accepted).toBe(false);

    act(() => result.current.accept());

    expect(result.current.accepted).toBe(true);
    expect(renderHook(useTermsOfUseAcceptance).result.current.accepted).toBe(true);
});

it("expires the acceptance after midnight while the app stays open", () => {
    const { result } = renderHook(useTermsOfUseAcceptance);
    act(() => result.current.accept());

    act(() => {
        vi.advanceTimersByTime(3 * 60_000);
    });

    expect(result.current.accepted).toBe(false);
});
