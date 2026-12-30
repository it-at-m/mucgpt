// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { expect, it } from "vitest";

import type { ToolApprovalRequest } from "../utils/toolApproval";
import { useToolApproval } from "./useToolApproval";

const requests = [{ id: "approval-1" }] as ToolApprovalRequest[];

it("declines an approval requested after the page was left", async () => {
    const { result, unmount } = renderHook(() => useToolApproval());
    const { requestApproval } = result.current;
    unmount();

    const outcome = await Promise.race([requestApproval(requests), new Promise(resolve => setTimeout(() => resolve("still pending"), 50))]);

    expect(outcome).toBeNull();
});

it("still asks for approval after a StrictMode remount", async () => {
    const { result } = renderHook(() => useToolApproval(), { wrapper: StrictMode });
    let decision!: ReturnType<typeof result.current.requestApproval>;
    act(() => {
        decision = result.current.requestApproval(requests);
    });
    expect(result.current.requests).toEqual(requests);

    act(() => result.current.cancel());

    expect(await decision).toBeNull();
    expect(result.current.requests).toEqual([]);
});
