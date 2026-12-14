// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AssistantResponse } from "../api/models";
import { useRecommendedAssistants } from "./useRecommendedAssistants";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const getAllCommunityAssistantsApi = vi.hoisted(() => vi.fn());
vi.mock("../api/assistant-client", () => ({ getAllCommunityAssistantsApi }));

const community = (id: string, name: string, subscriptions = 0) =>
    ({ id, latest_version: { name, description: `${name} hilft` }, subscriptions_count: subscriptions, owners: [] }) as unknown as AssistantResponse;

beforeEach(() => {
    getAllCommunityAssistantsApi.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("useRecommendedAssistants", () => {
    it("loads the most subscribed assistants with featured ones first", async () => {
        getAllCommunityAssistantsApi.mockResolvedValue([community("a", "Alpha", 12)]);

        const { result } = renderHook(() => useRecommendedAssistants(6));

        await waitFor(() => expect(result.current.status).toBe("ready"));
        expect(getAllCommunityAssistantsApi).toHaveBeenCalledWith({
            limit: 6,
            sort_by: "subscriptions",
            sort_order: "desc",
            priority_admin_tags: ["featured"]
        });
        expect(result.current.assistants).toMatchObject([
            { id: "a", title: "Alpha", description: "Alpha hilft", linkTo: "/communityassistant/a", subscriberCount: 12, source: "community" }
        ]);
    });

    it("falls back to the unsorted list when the sorted request fails", async () => {
        getAllCommunityAssistantsApi
            .mockRejectedValueOnce(new Error("unsupported"))
            .mockResolvedValueOnce([community("a", "Alpha"), community("b", "Beta"), community("c", "Gamma")]);

        const { result } = renderHook(() => useRecommendedAssistants(2));

        await waitFor(() => expect(result.current.status).toBe("ready"));
        expect(result.current.assistants.map(assistant => assistant.id)).toEqual(["a", "b"]);
    });

    it("reports an error when no assistants can be loaded", async () => {
        getAllCommunityAssistantsApi.mockRejectedValue(new Error("offline"));

        const { result } = renderHook(() => useRecommendedAssistants(6));

        await waitFor(() => expect(result.current.status).toBe("error"));
        expect(result.current.assistants).toEqual([]);
    });
});
