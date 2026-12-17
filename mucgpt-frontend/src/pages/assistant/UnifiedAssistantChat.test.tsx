// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect } from "react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useNavigate, type NavigateFunction } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Assistant } from "../../api";
import { getUserSubscriptionsApi } from "../../api/assistant-client";
import { createChatName } from "../../api/core-client";
import { ApiError } from "../../api/fetch-utils";
import { AppSidebar } from "../../components/AppSidebar";
import { GlobalToastProvider } from "../../components/GlobalToastHandler/GlobalToastContext";
import { UnifiedHistoryProvider } from "../../components/UnifiedHistory";
import type { AssistantPickerData, PickerAssistant } from "../../hooks/useAssistantPickerData";
import { AssistantStorageService } from "../../service/assistantstorage";
import { CommunityAssistantStorageService } from "../../service/communityassistantstorage";
import { loadConversation } from "../../service/conversationHistory";
import { StorageService } from "../../service/storage";
import { composer, failAnswer, finishAnswer, resetPendingAnswers, send } from "../../test/pendingAnswers";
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

vi.mock("../../api/core-client", async importOriginal => ({
    ...(await importOriginal<typeof import("../../api/core-client")>()),
    createChatName: vi.fn(),
    MucgptAgUiAgent: (await import("../../test/pendingAnswers")).PendingAnswerAgent
}));

const pickerData = vi.hoisted(() => ({ current: undefined as unknown as AssistantPickerData }));
vi.mock("../../api/conversations-client", async importOriginal => ({
    ...(await importOriginal<typeof import("../../api/conversations-client")>()),
    deleteConversationApi: vi.fn().mockResolvedValue(undefined)
}));

vi.mock("../../hooks/useAssistantPickerData", async importOriginal => ({
    ...(await importOriginal<typeof import("../../hooks/useAssistantPickerData")>()),
    useAssistantPickerData: () => pickerData.current
}));

vi.mock("../../service/conversationHistory", async importOriginal => ({
    ...(await importOriginal<typeof import("../../service/conversationHistory")>()),
    loadConversation: vi.fn()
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
let navigateTo: NavigateFunction;

// The chat page consumes the ?new token right away, so the test records every visited location.
const LocationRecorder = () => {
    const location = useLocation();
    navigateTo = useNavigate();
    useEffect(() => {
        visitedLocations.push(`${location.pathname}${location.search}`);
    }, [location]);
    return null;
};

const renderAssistantChat = (strategy: AssistantStrategy, initialEntries = ["/assistant/a1"]) =>
    render(
        <MemoryRouter initialEntries={initialEntries}>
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

const pickerAssistant = (id: string, title: string): PickerAssistant =>
    ({ id, title, source: "local", lastUsed: 0, linkTo: `/assistant/${id}`, description: "", rawData: {}, subscriberCount: 0 }) as PickerAssistant;

const chatIdOf = (assistantId: string) => `${AssistantStorageService.GENERATE_BOT_CHAT_PREFIX(assistantId)}c1`;
const questionOf = (assistantId: string) => `Frage an ${assistantId}`;
const existingChatEntry = (assistantId: string) => `/assistant/${assistantId}?chatId=${chatIdOf(assistantId)}`;

const openHeaderSwitcher = async (name: string) => {
    await userEvent.click(screen.getByRole("button", { name }));
    return screen.findByRole("listbox");
};

beforeEach(() => {
    visitedLocations = [];
    resetPendingAnswers();
    vi.spyOn(StorageService.prototype, "delete").mockResolvedValue(undefined);
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0));
    vi.mocked(createChatName).mockReset().mockResolvedValue("Generierter Titel");
    vi.spyOn(StorageService.prototype, "create").mockImplementation(async (_messages, _config, id) => id);
    vi.spyOn(StorageService.prototype, "appendMessage").mockResolvedValue(undefined);
    vi.spyOn(StorageService.prototype, "get").mockResolvedValue(undefined);
    vi.spyOn(StorageService.prototype, "renameChat").mockResolvedValue(undefined);
    localStorage.setItem("ASSISTANT_SWITCHER_HINT_SEEN", "true");
    pickerData.current = { status: "ready", recent: [], own: [pickerAssistant("a1", ASSISTANT.title), pickerAssistant("a2", "Protokoll")], subscribed: [] };
    vi.spyOn(AssistantStorageService.prototype, "getAllChatForAssistant").mockImplementation(async assistantId => [
        { id: chatIdOf(assistantId), name: `Chat von ${assistantId}`, messages: [], config: ASSISTANT }
    ]);
    vi.mocked(loadConversation).mockImplementation(async (_storage, id) => ({
        chat: {
            id,
            messages: [{ user: questionOf(id.split("_").at(-2)!), response: { answer: "Antwort" } }],
            config: ASSISTANT
        } as Awaited<ReturnType<typeof loadConversation>>["chat"],
        approvedImages: [],
        rejectedImages: []
    }));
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

describe("assistant switcher in a chat with messages", () => {
    it("shows the switcher in front of the chat title", async () => {
        renderAssistantChat(strategyLoading(ASSISTANT), [existingChatEntry("a1")]);

        expect(await screen.findByRole("heading", { level: 1, name: "Chat von a1" })).toBeInTheDocument();
        const switcher = screen.getByRole("button", { name: ASSISTANT.title });
        expect(screen.getByRole("heading", { level: 1 })).not.toContainElement(switcher);
    });

    it("starts a new chat with the current assistant", async () => {
        renderAssistantChat(strategyLoading(ASSISTANT), [existingChatEntry("a1")]);
        expect(await screen.findByText(questionOf("a1"))).toBeInTheDocument();
        const listbox = await openHeaderSwitcher(ASSISTANT.title);

        await userEvent.click(within(listbox).getByRole("option", { name: `${ASSISTANT.title} chat_header.restart_selection` }));

        await waitFor(() => expect(screen.queryByText(questionOf("a1"))).not.toBeInTheDocument());
        expect(visitedLocations).toContainEqual(expect.stringMatching(/^\/assistant\/a1\?new=\d+$/));
        expect(screen.getByRole("heading", { level: 1, name: ASSISTANT.title })).toBeInTheDocument();
    });

    it("offers the switcher in a read-only chat of a missing assistant", async () => {
        renderAssistantChat(strategyLoading(undefined), [existingChatEntry("a1")]);
        expect(await screen.findByText(questionOf("a1"))).toBeInTheDocument();
        const listbox = await openHeaderSwitcher("components.assistant_chat.assistant_not_found");

        await userEvent.click(within(listbox).getByRole("option", { name: "chat_header.free_chat" }));

        await waitFor(() => expect(visitedLocations.at(-1)).toMatch(/^\/chat\?new=\d+$/));
    });

    it("does not offer a new chat with an assistant that cannot be used", async () => {
        renderAssistantChat(strategyLoading({ ...ASSISTANT, state: "inactive" }), [existingChatEntry("a1")]);
        expect(await screen.findByText(questionOf("a1"))).toBeInTheDocument();
        const listbox = await openHeaderSwitcher(ASSISTANT.title);

        const current = within(listbox).getByRole("option", { name: ASSISTANT.title });
        await userEvent.click(current);

        await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
        expect(visitedLocations.some(location => location.includes("new="))).toBe(false);
        expect(screen.getByText(questionOf("a1"))).toBeInTheDocument();
    });
});

describe("an answer still being generated when the user leaves its chat", () => {
    it("stays in its own chat and lets the user write in the new chat right away", async () => {
        renderAssistantChat(strategyLoading(ASSISTANT), [existingChatEntry("a1")]);
        expect(await screen.findByText(questionOf("a1"))).toBeInTheDocument();
        await send("Zweite Frage");

        await clickNewChat();
        expect(await screen.findByRole("heading", { level: 1, name: ASSISTANT.title })).toBeInTheDocument();
        expect(composer()).toBeEnabled();

        await finishAnswer("Antwort auf die zweite Frage");

        // The background request saves its turn under its own chat once it finished.
        await waitFor(() =>
            expect(StorageService.prototype.appendMessage).toHaveBeenCalledWith(
                expect.objectContaining({ user: "Zweite Frage" }),
                chatIdOf("a1"),
                expect.anything()
            )
        );
        expect(screen.queryByText("Zweite Frage")).not.toBeInTheDocument();
        expect(screen.queryByText("Antwort auf die zweite Frage")).not.toBeInTheDocument();
        expect(screen.getByRole("heading", { level: 1, name: ASSISTANT.title })).toBeInTheDocument();
        expect(composer()).toBeEnabled();
    });

    it("finishes a new chat in the background, including its generated title", async () => {
        renderAssistantChat(strategyLoading(ASSISTANT));
        expect(await screen.findByRole("heading", { name: ASSISTANT.title })).toBeInTheDocument();
        await send("Erste Frage");
        const newChatId = vi.mocked(StorageService.prototype.create).mock.calls[0][2]!;

        await clickNewChat();
        await waitFor(() => expect(visitedLocations.at(-1)).toBe("/assistant/a1"));
        await finishAnswer("Antwort auf die erste Frage");

        await waitFor(() =>
            expect(createChatName).toHaveBeenCalledWith(
                expect.objectContaining({ conversationId: newChatId.slice(AssistantStorageService.GENERATE_BOT_CHAT_PREFIX("a1").length) })
            )
        );
        expect(StorageService.prototype.appendMessage).toHaveBeenCalledWith(expect.objectContaining({ user: "Erste Frage" }), newChatId, expect.anything());
        await waitFor(() => expect(StorageService.prototype.renameChat).toHaveBeenCalledWith(newChatId, "Generierter Titel"));
        expect(screen.queryByText("Antwort auf die erste Frage")).not.toBeInTheDocument();
    });
});

describe("browser history after switching the assistant", () => {
    it("returns to the previous assistant's chat instead of mixing both", async () => {
        renderAssistantChat(strategyLoading(ASSISTANT));
        expect(await screen.findByRole("heading", { name: ASSISTANT.title })).toBeInTheDocument();
        act(() => navigateTo(existingChatEntry("a2")));
        expect(await screen.findByText(questionOf("a2"))).toBeInTheDocument();

        act(() => navigateTo(-1));

        expect(await screen.findByRole("heading", { name: ASSISTANT.title })).toBeInTheDocument();
        expect(screen.queryByText(questionOf("a2"))).not.toBeInTheDocument();
    });

    it("returns to a chat that was started on the page", async () => {
        renderAssistantChat(strategyLoading(ASSISTANT));
        expect(await screen.findByRole("heading", { name: ASSISTANT.title })).toBeInTheDocument();
        await send(questionOf("a1"));
        await finishAnswer("Antwort");
        const newChatId = vi.mocked(StorageService.prototype.create).mock.calls[0][2]!;
        await waitFor(() => expect(visitedLocations.at(-1)).toBe(`/assistant/a1?chatId=${newChatId}`));

        const listbox = await openHeaderSwitcher(ASSISTANT.title);
        await userEvent.click(within(listbox).getByRole("option", { name: "Protokoll" }));
        await waitFor(() => expect(visitedLocations.at(-1)).toBe("/assistant/a2"));
        act(() => navigateTo(-1));

        await waitFor(() => expect(visitedLocations.at(-1)).toBe(`/assistant/a1?chatId=${newChatId}`));
        expect(await screen.findByText(questionOf("a1"))).toBeInTheDocument();
        expect(vi.mocked(loadConversation)).toHaveBeenLastCalledWith(expect.anything(), newChatId, expect.any(String), expect.anything());
    });
});

it("puts the focus into the new chat's composer after picking an assistant in the header", async () => {
    renderAssistantChat(strategyLoading(ASSISTANT), [existingChatEntry("a1")]);
    expect(await screen.findByText(questionOf("a1"))).toBeInTheDocument();
    const listbox = await openHeaderSwitcher(ASSISTANT.title);

    await userEvent.click(within(listbox).getByRole("option", { name: "Protokoll" }));

    await waitFor(() => expect(visitedLocations.at(-1)).toBe("/assistant/a2"));
    await waitFor(() => expect(composer()).toHaveFocus());
});

it("keeps the error of a failed first question on the page and takes the discarded chat out of the URL", async () => {
    renderAssistantChat(strategyLoading(ASSISTANT));
    expect(await screen.findByRole("heading", { name: ASSISTANT.title })).toBeInTheDocument();
    await send("Erste Frage");
    const newChatId = vi.mocked(StorageService.prototype.create).mock.calls[0][2]!;
    await waitFor(() => expect(visitedLocations.at(-1)).toBe(`/assistant/a1?chatId=${newChatId}`));

    await failAnswer();

    await waitFor(() => expect(visitedLocations.at(-1)).toBe("/assistant/a1"));
    expect(await screen.findByText("common.errors.provider.details")).toBeInTheDocument();
    expect(screen.queryByLabelText("components.history.loading")).not.toBeInTheDocument();
});
