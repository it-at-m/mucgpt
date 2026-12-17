// @vitest-environment jsdom
import { act, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import { Assistant } from "../../api";
import { getUserSubscriptionsApi } from "../../api/assistant-client";
import { ApiError } from "../../api/fetch-utils";
import { AppSidebar } from "../../components/AppSidebar";
import { GlobalToastProvider } from "../../components/GlobalToastHandler/GlobalToastContext";
import { UnifiedHistoryProvider } from "../../components/UnifiedHistory";
import { AssistantStorageService } from "../../service/assistantstorage";
import { CommunityAssistantStorageService } from "../../service/communityassistantstorage";
import { AssistantStrategy, CommunityAssistantStrategy } from "./AssistantStrategy";
import UnifiedAssistantChat from "./UnifiedAssistantChat";

vi.mock("react-i18next", () => {
    const t = (key: string, fallback?: string) => (typeof fallback === "string" ? fallback : key);
    return { useTranslation: () => ({ t, i18n: { language: "DE", resolvedLanguage: "DE" } }), Trans: ({ i18nKey }: { i18nKey: string }) => i18nKey };
});

vi.mock("../../api/assistant-client", async importOriginal => ({
    ...(await importOriginal<typeof import("../../api/assistant-client")>()),
    getCommunityAssistantApi: vi.fn().mockRejectedValue(new Error("not needed")),
    getOwnedCommunityAssistants: vi.fn().mockResolvedValue([]),
    getUserSubscriptionsApi: vi.fn().mockResolvedValue([])
}));

const ASSISTANT: Assistant = {
    title: "Reiseantrag",
    description: "Hilft bei Reiseanträgen",
    publish: false,
    system_message: "",
    creativity: "medium",
    quick_prompts: [],
    examples: [],
    version: "1",
    is_visible: true,
    state: "active"
};

const strategyLoading = (assistant: Assistant | undefined): AssistantStrategy => ({
    isOwned: false,
    canEdit: false,
    loadAssistantConfig: async () => assistant,
    deleteAssistant: async () => undefined
});

let visitedLocations: string[] = [];
let navigateTo: (path: string) => void;

// The chat page consumes the ?new token right away, so the test records every visited location.
const LocationRecorder = () => {
    const location = useLocation();
    navigateTo = useNavigate();
    useEffect(() => {
        visitedLocations.push(`${location.pathname}${location.search}`);
    }, [location]);
    return null;
};

const renderAssistantChat = (strategy: AssistantStrategy) =>
    render(
        <MemoryRouter initialEntries={["/assistant/a1"]}>
            <GlobalToastProvider>
                <UnifiedHistoryProvider>
                    <AppSidebar collapsed={false} isMobile={false} logoSrc="" appTitle="MUCGPT" appTitleAriaLabel="MUCGPT" />
                    <Routes>
                        <Route path="/assistant/:id" element={<UnifiedAssistantChat strategy={strategy} />} />
                        <Route path="*" element={null} />
                    </Routes>
                    <LocationRecorder />
                </UnifiedHistoryProvider>
            </GlobalToastProvider>
        </MemoryRouter>
    );

const clickNewChat = () => userEvent.click(screen.getByRole("button", { name: "app_sidebar.start_new_chat" }));

beforeEach(() => {
    visitedLocations = [];
    vi.spyOn(AssistantStorageService.prototype, "getAllChatForAssistant").mockResolvedValue([]);
});

it("starts a new free chat when the current assistant no longer exists", async () => {
    renderAssistantChat(strategyLoading(undefined));
    expect(await screen.findByText("components.assistant_chat.assistant_not_found")).toBeInTheDocument();

    await clickNewChat();

    await waitFor(() => expect(visitedLocations.at(-1)).toMatch(/^\/chat\?new=\d+$/));
});

it("starts a new chat with the current assistant while it can still be used", async () => {
    renderAssistantChat(strategyLoading(ASSISTANT));
    expect(await screen.findByRole("heading", { name: ASSISTANT.title })).toBeInTheDocument();

    await clickNewChat();

    await waitFor(() => expect(visitedLocations).toContainEqual(expect.stringMatching(/^\/assistant\/a1\?new=\d+$/)));
    expect(visitedLocations.every(location => location.startsWith("/assistant/a1"))).toBe(true);
});

it.each(["inactive", "pending_legal_review"] as const)(
    "starts a chat with the new assistant while loading, then respects its resolved %s state",
    async state => {
        let resolveAssistant!: (assistant: Assistant) => void;
        const nextAssistant = new Promise<Assistant>(resolve => {
            resolveAssistant = resolve;
        });
        const strategy: AssistantStrategy = {
            ...strategyLoading({ ...ASSISTANT, state }),
            loadAssistantConfig: async id => (id === "a1" ? { ...ASSISTANT, state } : nextAssistant)
        };

        renderAssistantChat(strategy);
        expect(await screen.findByRole("heading", { name: ASSISTANT.title })).toBeInTheDocument();
        act(() => navigateTo("/assistant/a2"));

        await clickNewChat();
        await waitFor(() => expect(visitedLocations).toContainEqual(expect.stringMatching(/^\/assistant\/a2\?new=\d+$/)));

        await act(async () => resolveAssistant({ ...ASSISTANT, title: "Anderer Assistent", state }));
        expect(await screen.findByRole("heading", { name: "Anderer Assistent" })).toBeInTheDocument();
        await clickNewChat();
        await waitFor(() => expect(visitedLocations.at(-1)).toMatch(/^\/chat\?new=\d+$/));
    }
);

it("clears denied access when navigating to a different assistant", async () => {
    vi.mocked(getUserSubscriptionsApi).mockResolvedValue([{ id: "a2" } as Awaited<ReturnType<typeof getUserSubscriptionsApi>>[number]]);
    vi.spyOn(CommunityAssistantStorageService.prototype, "getAssistantConfig").mockResolvedValue(undefined);
    vi.spyOn(CommunityAssistantStorageService.prototype, "createAssistantConfig").mockResolvedValue("a2");
    const strategy = new CommunityAssistantStrategy();
    vi.spyOn(strategy, "loadAssistantConfig").mockImplementation(async id => {
        if (id === "a1") throw new ApiError("Forbidden", 403);
        return ASSISTANT;
    });

    renderAssistantChat(strategy);
    expect(await screen.findByText("components.not_subscribed_dialog.no_access_title")).toBeInTheDocument();

    act(() => navigateTo("/assistant/a2"));
    expect(await screen.findByRole("heading", { name: ASSISTANT.title })).toBeInTheDocument();

    await clickNewChat();
    await waitFor(() => expect(visitedLocations).toContainEqual(expect.stringMatching(/^\/assistant\/a2\?new=\d+$/)));
});
