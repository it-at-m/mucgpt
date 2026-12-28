// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AssistantResponse, CommunityAssistant } from "../api/models";
import { ApiError } from "../api/fetch-utils";
import { useAssistantPickerData } from "./useAssistantPickerData";

vi.mock("react-i18next", () => {
    const t = (key: string) => key;
    return { useTranslation: () => ({ t }) };
});

const api = vi.hoisted(() => ({
    getUserSubscriptionsApi: vi.fn(),
    getOwnedCommunityAssistants: vi.fn(),
    getAllCommunityAssistantsApi: vi.fn()
}));
vi.mock("../api/assistant-client", () => api);

const storage = vi.hoisted(() => ({ localAssistants: [] as unknown[], chatRecords: [] as unknown[] }));
vi.mock("../service/assistantstorage", () => ({
    AssistantStorageService: class {
        static CHAT_ID = "CHAT_";
        getAllAssistantConfigs = async () => storage.localAssistants;
        getChatStorageService = () => ({ getAll: async () => storage.chatRecords });
    }
}));
vi.mock("../service/communityassistantstorage", () => ({ CommunityAssistantStorageService: class {} }));

const orphans = vi.hoisted(() => ({ resolveOrphanedAssistantChats: vi.fn() }));
vi.mock("../utils/orphanedAssistantChats", () => orphans);

const community = (id: string, name: string, isVisible = true) =>
    ({ id, is_visible: isVisible, subscriptions_count: 0, latest_version: { name, description: "" } }) as unknown as AssistantResponse;
const subscription = (id: string, title: string) => ({ id, title, description: "" }) as CommunityAssistant;
const chat = (assistantId: string, lastEdited: number, messages: unknown[] = [{}]) => ({
    id: `CHAT_${assistantId}_chat`,
    _last_edited: lastEdited,
    messages
});

beforeEach(() => {
    vi.clearAllMocks();
    storage.localAssistants = [{ id: "local-1", title: "Zeta lokal", description: "" }];
    storage.chatRecords = [chat("sub-1", 100), chat("own-1", 300), chat("former", 400), chat("gone", 500)];
    api.getOwnedCommunityAssistants.mockResolvedValue([community("own-1", "Beta eigen")]);
    api.getUserSubscriptionsApi.mockResolvedValue([
        subscription("sub-1", "Gamma abonniert"),
        subscription("own-1", "Beta eigen"),
        subscription("hidden", "Versteckt"),
        subscription("deleted", "Gelöscht")
    ]);
    api.getAllCommunityAssistantsApi.mockResolvedValue([
        community("own-1", "Beta eigen"),
        community("sub-1", "Gamma abonniert"),
        community("hidden", "Versteckt", false),
        community("former", "Alpha früher")
    ]);
    orphans.resolveOrphanedAssistantChats.mockResolvedValue([{ id: "gone", kind: "deleted", title: "Weg", lastUsed: 500 }]);
});

describe("useAssistantPickerData", () => {
    it("lists own and still available subscribed assistants by title, without duplicates", async () => {
        const { result } = renderHook(() => useAssistantPickerData());

        await waitFor(() => expect(result.current.status).toBe("ready"));
        expect(result.current.own.map(a => [a.id, a.source, a.linkTo])).toEqual([
            ["own-1", "owned", "/owned/communityassistant/own-1"],
            ["local-1", "local", "/assistant/local-1"]
        ]);
        expect(result.current.subscribed.map(a => [a.id, a.linkTo])).toEqual([["sub-1", "/communityassistant/sub-1"]]);
    });

    it("orders recently used assistants by their latest chat and only resolves orphans on request", async () => {
        const { result } = renderHook(() => useAssistantPickerData());

        await waitFor(() => expect(result.current.status).toBe("ready"));
        expect(result.current.recent.map(a => [a.id, a.source, a.lastUsed])).toEqual([
            ["former", "community", 400],
            ["own-1", "owned", 300],
            ["sub-1", "subscribed", 100]
        ]);
        expect(orphans.resolveOrphanedAssistantChats).not.toHaveBeenCalled();
    });

    it("adds orphaned assistants to the recent list when requested", async () => {
        const { result } = renderHook(() => useAssistantPickerData({ includeOrphans: true }));

        await waitFor(() => expect(result.current.status).toBe("ready"));
        expect(result.current.recent[0]).toMatchObject({ id: "gone", source: "orphaned", linkTo: "/deleted/communityassistant/gone" });
    });

    it("reports a failed load", async () => {
        api.getAllCommunityAssistantsApi.mockRejectedValue(new Error("offline"));
        vi.spyOn(console, "error").mockImplementation(() => undefined);

        const { result } = renderHook(() => useAssistantPickerData());

        await waitFor(() => expect(result.current.status).toBe("error"));
        expect(result.current.own).toEqual([]);
        expect(result.current.busy).toBe(false);
    });

    it("flags a busy backend when the load fails with 429/503", async () => {
        api.getOwnedCommunityAssistants.mockRejectedValue(new ApiError("busy", 503));
        vi.spyOn(console, "error").mockImplementation(() => undefined);

        const { result } = renderHook(() => useAssistantPickerData());

        await waitFor(() => expect(result.current.status).toBe("error"));
        expect(result.current.busy).toBe(true);
    });
});
