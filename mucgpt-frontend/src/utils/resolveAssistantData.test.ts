import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/fetch-utils";
import type { AssistantResponse, CommunityAssistantSnapshot } from "../api/models";
import type { CommunityAssistantStorageService } from "../service/communityassistantstorage";
import { COMMUNITY_ASSISTANT_SNAPSHOT_VERSION } from "./community-assistant-snapshots";
import { isAssistantResponse, resolveAssistantData } from "./resolveAssistantData";

vi.mock("../api/assistant-client", async importOriginal => {
    const actual = await importOriginal<typeof import("../api/assistant-client")>();
    return { ...actual, getCommunityAssistantApi: vi.fn() };
});

const { getCommunityAssistantApi } = await import("../api/assistant-client");

const completeSnapshot = (id: string, title = "Community Assistent"): CommunityAssistantSnapshot => ({
    snapshot_version: COMMUNITY_ASSISTANT_SNAPSHOT_VERSION,
    id,
    version: "3",
    title,
    description: "Beschreibung",
    system_message: "System",
    creativity: "medium",
    examples: [],
    quick_prompts: [],
    tags: [],
    hierarchical_access: [],
    tools: [],
    is_visible: true
});

const assistantResponse = (id: string, name = "Server Assistent"): AssistantResponse =>
    ({ id, latest_version: { name, version: "5" } }) as unknown as AssistantResponse;

const storageWith = (getAssistantConfig: (id: string) => Promise<unknown>): CommunityAssistantStorageService =>
    ({ getAssistantConfig: vi.fn(getAssistantConfig) }) as unknown as CommunityAssistantStorageService;

beforeEach(() => {
    vi.mocked(getCommunityAssistantApi).mockReset();
});

describe("isAssistantResponse", () => {
    it("distinguishes backend responses from local snapshots", () => {
        expect(isAssistantResponse(assistantResponse("a-1"))).toBe(true);
        expect(isAssistantResponse(completeSnapshot("a-1"))).toBe(false);
    });
});

describe("resolveAssistantData", () => {
    it("returns the backend assistant when it is available", async () => {
        const response = assistantResponse("a-1");
        vi.mocked(getCommunityAssistantApi).mockResolvedValue(response);
        const storage = storageWith(async () => undefined);

        await expect(resolveAssistantData("a-1", storage)).resolves.toBe(response);
        expect(storage.getAssistantConfig).not.toHaveBeenCalled();
    });

    it("falls back to the provided snapshot when the assistant is gone", async () => {
        vi.mocked(getCommunityAssistantApi).mockRejectedValue(new ApiError("Not found", 404));
        const snapshot = completeSnapshot("a-2");
        const storage = storageWith(async () => undefined);

        await expect(resolveAssistantData("a-2", storage, snapshot)).resolves.toBe(snapshot);
        expect(storage.getAssistantConfig).not.toHaveBeenCalled();
    });

    it("falls back to the cached snapshot when the assistant is gone and no rawData exists", async () => {
        vi.mocked(getCommunityAssistantApi).mockRejectedValue(new ApiError("Not found", 404));
        const cached = completeSnapshot("a-3");
        const storage = storageWith(async () => cached);

        await expect(resolveAssistantData("a-3", storage)).resolves.toBe(cached);
        expect(storage.getAssistantConfig).toHaveBeenCalledWith("a-3");
    });

    it("returns the provided backend assistant on a 404", async () => {
        vi.mocked(getCommunityAssistantApi).mockRejectedValue(new ApiError("Not found", 404));
        const fallback = assistantResponse("a-4");
        const storage = storageWith(async () => undefined);

        await expect(resolveAssistantData("a-4", storage, fallback)).resolves.toBe(fallback);
    });

    it("rethrows non-404 errors without consulting the cache", async () => {
        const forbidden = new ApiError("Forbidden", 403);
        vi.mocked(getCommunityAssistantApi).mockRejectedValue(forbidden);
        const storage = storageWith(async () => completeSnapshot("a-5"));

        await expect(resolveAssistantData("a-5", storage)).rejects.toBe(forbidden);
        expect(storage.getAssistantConfig).not.toHaveBeenCalled();
    });

    it("throws the original 404 when no matching snapshot exists", async () => {
        const notFound = new ApiError("Not found", 404);
        vi.mocked(getCommunityAssistantApi).mockRejectedValue(notFound);
        const storage = storageWith(async () => completeSnapshot("other-assistant"));

        await expect(resolveAssistantData("a-6", storage)).rejects.toBe(notFound);
    });
});
