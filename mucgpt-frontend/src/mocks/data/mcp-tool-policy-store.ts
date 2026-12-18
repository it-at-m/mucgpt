import type { AdminMCPToolPolicyRequest } from "../../api/models";

export interface MockMcpToolPolicy extends AdminMCPToolPolicyRequest {
    policy_updated_at: string;
    policy_updated_by: string;
}

export type MockMcpToolPolicies = Record<string, MockMcpToolPolicy>;

const MCP_POLICIES_STORAGE_KEY = "mucgpt.dev-mocks.mcp-tool-policies.v1";

const clone = (policies: MockMcpToolPolicies): MockMcpToolPolicies => JSON.parse(JSON.stringify(policies)) as MockMcpToolPolicies;

const isMockMcpToolPolicy = (value: unknown): value is MockMcpToolPolicy => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const policy = value as Record<string, unknown>;
    return (
        Array.isArray(policy.allowed_tools) &&
        policy.allowed_tools.every((name: unknown) => typeof name === "string") &&
        typeof policy.policy_updated_at === "string" &&
        typeof policy.policy_updated_by === "string"
    );
};

const isPolicyRecord = (value: unknown): value is MockMcpToolPolicies =>
    typeof value === "object" && value !== null && !Array.isArray(value) && Object.values(value).every(isMockMcpToolPolicy);

const getStorage = (): Storage | undefined => {
    if (typeof window === "undefined") return undefined;

    try {
        return window.localStorage;
    } catch {
        return undefined;
    }
};

/** Loads persisted MCP policies; absent policies remain distinct from empty selections. */
export const loadMockMcpToolPolicies = (seed: MockMcpToolPolicies): MockMcpToolPolicies => {
    const storage = getStorage();
    if (!storage) return clone(seed);

    try {
        const stored = storage.getItem(MCP_POLICIES_STORAGE_KEY);
        if (!stored) return clone(seed);

        const policies: unknown = JSON.parse(stored);
        if (isPolicyRecord(policies)) return policies;

        storage.removeItem(MCP_POLICIES_STORAGE_KEY);
    } catch {
        // A broken or unavailable local store must not prevent mock-mode startup.
    }

    return clone(seed);
};

/** Persists the mock administrative policy map. */
export const saveMockMcpToolPolicies = (policies: MockMcpToolPolicies): void => {
    const storage = getStorage();
    if (!storage) return;

    try {
        storage.setItem(MCP_POLICIES_STORAGE_KEY, JSON.stringify(policies));
    } catch {
        // Keep mock mode usable when browser storage is unavailable or full.
    }
};

/** Clears only mock MCP policy state so the next inventory request uses its seed. */
export const resetMockMcpToolPolicies = (): void => {
    const storage = getStorage();
    if (!storage) return;

    try {
        storage.removeItem(MCP_POLICIES_STORAGE_KEY);
    } catch {
        // Keep reset safe in privacy-restricted browser contexts.
    }
};
