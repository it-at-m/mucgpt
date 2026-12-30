// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";

import { loadMockMcpToolPolicies, resetMockMcpToolPolicies, saveMockMcpToolPolicies, type MockMcpToolPolicies } from "./mcp-tool-policy-store";

const seed: MockMcpToolPolicies = {
    saved: {
        allowed_tools: ["read"],
        policy_updated_at: "2026-01-01T00:00:00.000Z",
        policy_updated_by: "seed-admin"
    }
};

afterEach(() => {
    resetMockMcpToolPolicies();
});

it("distinguishes an absent policy from an explicitly empty selection", () => {
    expect(loadMockMcpToolPolicies(seed)).toEqual(seed);

    saveMockMcpToolPolicies({
        empty: {
            allowed_tools: [],
            policy_updated_at: "2026-02-01T00:00:00.000Z",
            policy_updated_by: "admin"
        }
    });

    const reloaded = loadMockMcpToolPolicies(seed);
    expect(reloaded).not.toHaveProperty("saved");
    expect(reloaded.empty.allowed_tools).toEqual([]);
});

it("falls back to the seed when persisted mock data is malformed", () => {
    localStorage.setItem("mucgpt.dev-mocks.mcp-tool-policies.v1", "not json");

    expect(loadMockMcpToolPolicies(seed)).toEqual(seed);
});
