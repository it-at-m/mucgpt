// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect } from "react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Assistant } from "../../api";
import { getUserSubscriptionsApi } from "../../api/assistant-client";
import { listDocumentsApi, uploadDocumentApi } from "../../api/documents-client";
import { ApiError } from "../../api/fetch-utils";
import { AppSidebar } from "../../components/AppSidebar";
import { GlobalToastProvider } from "../../components/GlobalToastHandler/GlobalToastContext";
import { UnifiedHistoryProvider } from "../../components/UnifiedHistory";
import { DEFAULT_APP_CONFIG } from "../../constants";
import { ConfigContext } from "../../context/ConfigContext";
import * as canvasControllerModule from "../../hooks/useCanvasController";
import type { AssistantPickerData, PickerAssistant } from "../../hooks/useAssistantPickerData";
import { AssistantStorageService } from "../../service/assistantstorage";
import { CommunityAssistantStorageService } from "../../service/communityassistantstorage";
import { loadConversation } from "../../service/conversationHistory";
import { trackConversationRun } from "../../service/conversationRuns";
import { makeApiRequest } from "../page_helpers";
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

vi.mock("../../api/documents-client", async importOriginal => ({
    ...(await importOriginal<typeof import("../../api/documents-client")>()),
    listDocumentsApi: vi.fn(),
    uploadDocumentApi: vi.fn()
}));

const pickerData = vi.hoisted(() => ({ current: undefined as unknown as AssistantPickerData }));
vi.mock("../../hooks/useAssistantPickerData", async importOriginal => ({
    ...(await importOriginal<typeof import("../../hooks/useAssistantPickerData")>()),
    useAssistantPickerData: () => pickerData.current
}));

vi.mock("../../service/conversationHistory", async importOriginal => ({
    ...(await importOriginal<typeof import("../../service/conversationHistory")>()),
    loadConversation: vi.fn()
}));

vi.mock("../page_helpers", async importOriginal => ({
    ...(await importOriginal<typeof import("../page_helpers")>()),
    makeApiRequest: vi.fn()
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

const renderAssistantChat = (strategy: AssistantStrategy, initialEntries = ["/assistant/a1"], documentProcessingEnabled = false) =>
    render(
        <ConfigContext.Provider value={{ ...DEFAULT_APP_CONFIG, document_processing_enabled: documentProcessingEnabled }}>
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
        </ConfigContext.Provider>
    );

const clickNewChat = () => userEvent.click(screen.getByRole("button", { name: "app_sidebar.start_new_chat" }));

const pickerAssistant = (id: string, title: string): PickerAssistant =>
    ({ id, title, source: "local", lastUsed: 0, linkTo: `/assistant/${id}`, description: "", rawData: {}, subscriberCount: 0 }) as PickerAssistant;

const chatIdOf = (assistantId: string, conversationId = "c1") => `${AssistantStorageService.GENERATE_BOT_CHAT_PREFIX(assistantId)}${conversationId}`;
const questionOf = (assistantId: string) => `Frage an ${assistantId}`;
const existingChatEntry = (assistantId: string, conversationId = "c1") => `/assistant/${assistantId}?chatId=${chatIdOf(assistantId, conversationId)}`;

const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(resolvePromise => (resolve = resolvePromise));
    return { promise, resolve };
};

const loadedAssistantConversation = (id: string, documentIds: string[] = []) => ({
    chat: {
        id,
        messages: [{ user: "Frage", response: { answer: `Antwort in ${id}` } }],
        config: ASSISTANT,
        documentIds,
        documentNames: {}
    } as Awaited<ReturnType<typeof loadConversation>>["chat"],
    approvedImages: [],
    rejectedImages: []
});

const openHeaderSwitcher = async (name: string) => {
    await userEvent.click(screen.getByRole("button", { name }));
    return screen.findByRole("listbox");
};

beforeEach(() => {
    visitedLocations = [];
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
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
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

it("invalidates pending first-chat creation when starting a new assistant chat", async () => {
    let isRequestCurrent: Parameters<typeof makeApiRequest>[22];
    vi.mocked(makeApiRequest)
        .mockReset()
        .mockImplementation(async (...args) => {
            isRequestCurrent = args[22];
        });
    renderAssistantChat(strategyLoading(ASSISTANT));
    expect(await screen.findByRole("heading", { name: ASSISTANT.title })).toBeInTheDocument();

    const input = screen.getByRole<HTMLTextAreaElement>("textbox");
    fireEvent.change(input, { target: { value: "Frage" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(isRequestCurrent).toBeTypeOf("function"));
    expect(isRequestCurrent?.()).toBe(true);

    await clickNewChat();

    await waitFor(() => expect(isRequestCurrent?.()).toBe(false));
});

it("keeps a newer assistant turn's send guard when an older turn completes after reset", async () => {
    const finishRequests: Array<() => void> = [];
    vi.mocked(makeApiRequest)
        .mockReset()
        .mockImplementation(async () => new Promise<void>(resolve => finishRequests.push(resolve)));
    renderAssistantChat(strategyLoading(ASSISTANT));
    expect(await screen.findByRole("heading", { name: ASSISTANT.title })).toBeInTheDocument();

    const input = screen.getByRole<HTMLTextAreaElement>("textbox");
    fireEvent.change(input, { target: { value: "Erste Frage" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(makeApiRequest).toHaveBeenCalledTimes(1));

    await clickNewChat();
    const sendButton = () => screen.getByRole("button", { name: /send_question|Frage senden/ });
    const newInput = screen.getByRole<HTMLTextAreaElement>("textbox");
    fireEvent.change(newInput, { target: { value: "Zweite Frage" } });
    await waitFor(() => expect(sendButton()).toBeEnabled());
    fireEvent.keyDown(newInput, { key: "Enter" });
    await waitFor(() => expect(makeApiRequest).toHaveBeenCalledTimes(2));

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Dritte Frage" } });
    expect(sendButton()).toBeDisabled();

    await act(async () => finishRequests[0]());
    expect(sendButton()).toBeDisabled();

    await act(async () => finishRequests[1]());
    expect(sendButton()).toBeEnabled();
});

it("ignores a superseded assistant chat load after conversation retrieval", async () => {
    const c2Id = chatIdOf("a1", "c2");
    const pendingConversation = deferred<Awaited<ReturnType<typeof loadConversation>>>();
    vi.mocked(loadConversation).mockImplementation(async (_storage, id) => (id === c2Id ? pendingConversation.promise : loadedAssistantConversation(id)));
    renderAssistantChat(strategyLoading(ASSISTANT));
    expect(await screen.findByRole("heading", { name: ASSISTANT.title })).toBeInTheDocument();
    vi.mocked(listDocumentsApi).mockClear();

    act(() => navigateTo(existingChatEntry("a1", "c2")));
    await waitFor(() => expect(loadConversation).toHaveBeenCalledTimes(1));
    act(() => navigateTo(existingChatEntry("a1", "c3")));
    const c3Id = chatIdOf("a1", "c3");
    expect(await screen.findByText(`Antwort in ${c3Id}`)).toBeInTheDocument();

    await act(async () => pendingConversation.resolve(loadedAssistantConversation(c2Id, ["doc-c2"])));

    expect(screen.getByText(`Antwort in ${c3Id}`)).toBeInTheDocument();
    expect(screen.queryByText(`Antwort in ${c2Id}`)).not.toBeInTheDocument();
    expect(listDocumentsApi).not.toHaveBeenCalled();
    expect(visitedLocations.at(-1)).toBe(existingChatEntry("a1", "c3"));
});

it("ignores a superseded assistant chat load after document restoration", async () => {
    const c2Id = chatIdOf("a1", "c2");
    const pendingDocuments = deferred<Awaited<ReturnType<typeof listDocumentsApi>>>();
    vi.mocked(listDocumentsApi).mockReturnValue(pendingDocuments.promise);
    vi.mocked(loadConversation).mockImplementation(async (_storage, id) => loadedAssistantConversation(id, id === c2Id ? ["doc-c2"] : []));
    renderAssistantChat(strategyLoading(ASSISTANT));
    expect(await screen.findByRole("heading", { name: ASSISTANT.title })).toBeInTheDocument();
    vi.mocked(listDocumentsApi).mockClear();

    act(() => navigateTo(existingChatEntry("a1", "c2")));
    await waitFor(() => expect(listDocumentsApi).toHaveBeenCalledTimes(1));
    act(() => navigateTo(existingChatEntry("a1", "c3")));
    const c3Id = chatIdOf("a1", "c3");
    expect(await screen.findByText(`Antwort in ${c3Id}`)).toBeInTheDocument();

    await act(async () => pendingDocuments.resolve([]));

    expect(screen.getByText(`Antwort in ${c3Id}`)).toBeInTheDocument();
    expect(screen.queryByText(`Antwort in ${c2Id}`)).not.toBeInTheDocument();
    expect(visitedLocations.at(-1)).toBe(existingChatEntry("a1", "c3"));
});

it("blocks sending in an assistant chat reopened during its run and shows the finished answer", async () => {
    const c1Id = chatIdOf("a1", "c1");
    const endRun = trackConversationRun(c1Id, "Frage");
    vi.mocked(loadConversation).mockImplementation(async (_storage, id) => loadedAssistantConversation(id));
    renderAssistantChat(strategyLoading(ASSISTANT), [existingChatEntry("a1", "c1")]);
    expect(await screen.findByText(`Antwort in ${c1Id}`)).toBeInTheDocument();
    const sendButton = () => screen.getByRole("button", { name: /send_question|Frage senden/ });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Nächste Frage" } });
    expect(sendButton()).toBeDisabled();

    const finished = loadedAssistantConversation(c1Id);
    finished.chat.messages[0].response.answer = "Fertige Antwort";
    vi.mocked(loadConversation).mockResolvedValue(finished);
    act(() => endRun());

    expect(await screen.findByText("Fertige Antwort")).toBeInTheDocument();
    await waitFor(() => expect(sendButton()).toBeEnabled());
    expect(screen.getByRole("textbox")).toHaveValue("Nächste Frage");
});

it("unlocks the retained canvas when a requested assistant chat fails to load", async () => {
    const c2Id = chatIdOf("a1", "c2");
    vi.mocked(loadConversation).mockImplementation(async (_storage, id) => {
        if (id === c2Id) throw new Error("Conversation load failed");
        return loadedAssistantConversation(id);
    });
    const originalUseCanvasController = canvasControllerModule.useCanvasController;
    const unlock = vi.fn();
    vi.spyOn(canvasControllerModule, "useCanvasController").mockImplementation((...args) => {
        const controller = originalUseCanvasController(...args);
        return {
            ...controller,
            unlock: () => {
                unlock();
                controller.unlock();
            }
        };
    });

    let canvasWiring: Parameters<typeof makeApiRequest>[20] | undefined;
    vi.mocked(makeApiRequest).mockImplementation(async (...args) => {
        canvasWiring = args[20];
    });
    renderAssistantChat(strategyLoading(ASSISTANT), [existingChatEntry("a1", "c1")]);
    expect(await screen.findByText(`Antwort in ${chatIdOf("a1", "c1")}`)).toBeInTheDocument();

    const input = screen.getByRole<HTMLTextAreaElement>("textbox");
    fireEvent.change(input, { target: { value: "Eine Frage" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(canvasWiring).toBeDefined());
    act(() => canvasWiring?.onRunStarted());
    unlock.mockClear();

    act(() => navigateTo(existingChatEntry("a1", "c2")));
    await waitFor(() => expect(loadConversation).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(unlock).toHaveBeenCalledTimes(1));

    await waitFor(() => expect(visitedLocations.at(-1)).not.toBe(existingChatEntry("a1", "c2")));
});

it("waits for the running answer when another assistant chat fails to load", async () => {
    const c1Id = chatIdOf("a1", "c1");
    const c2Id = chatIdOf("a1", "c2");
    vi.mocked(loadConversation).mockImplementation(async (_storage, id) => {
        if (id === c2Id) throw new Error("Conversation load failed");
        return loadedAssistantConversation(id);
    });
    renderAssistantChat(strategyLoading(ASSISTANT), [existingChatEntry("a1", "c1")]);
    expect(await screen.findByText(`Antwort in ${c1Id}`)).toBeInTheDocument();
    const endRun = trackConversationRun(c1Id, "Frage");

    act(() => navigateTo(existingChatEntry("a1", "c2")));
    await waitFor(() => expect(visitedLocations.at(-1)).toBe("/assistant/a1"));
    const sendButton = () => screen.getByRole("button", { name: /send_question|Frage senden/ });
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Nächste Frage" } });
    expect(sendButton()).toBeDisabled();

    const finished = loadedAssistantConversation(c1Id);
    finished.chat.messages[0].response.answer = "Fertige Antwort";
    vi.mocked(loadConversation).mockResolvedValue(finished);
    act(() => endRun());

    expect(await screen.findByText("Fertige Antwort")).toBeInTheDocument();
    await waitFor(() => expect(sendButton()).toBeEnabled());
});

it("declines a pending tool approval when another assistant chat fails to load", async () => {
    const c2Id = chatIdOf("a1", "c2");
    vi.mocked(loadConversation).mockImplementation(async (_storage, id) => {
        if (id === c2Id) throw new Error("Conversation load failed");
        return loadedAssistantConversation(id);
    });
    const onDecision = vi.fn();
    vi.mocked(makeApiRequest).mockImplementation(async (...args) => {
        const requestApproval = args[21]!;
        onDecision(await requestApproval([{ id: "approval-1", toolName: "web_search", args: {}, dataClassification: "public" }]));
    });
    renderAssistantChat(strategyLoading(ASSISTANT), [existingChatEntry("a1", "c1")]);
    expect(await screen.findByText(`Antwort in ${chatIdOf("a1", "c1")}`)).toBeInTheDocument();
    vi.mocked(makeApiRequest).mockClear();
    const input = screen.getByRole<HTMLTextAreaElement>("textbox");
    fireEvent.change(input, { target: { value: "Eine Frage" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(makeApiRequest).toHaveBeenCalled());
    expect(onDecision).not.toHaveBeenCalled();

    act(() => navigateTo(existingChatEntry("a1", "c2")));
    await waitFor(() => expect(visitedLocations.at(-1)).toBe("/assistant/a1"));

    await waitFor(() => expect(onDecision).toHaveBeenCalledWith(null));
});

it("keeps a pending attachment when the awaited answer refreshes the chat", async () => {
    const c1Id = chatIdOf("a1", "c1");
    const c2Id = chatIdOf("a1", "c2");
    vi.mocked(loadConversation).mockImplementation(async (_storage, id) => {
        if (id === c2Id) throw new Error("Conversation load failed");
        return loadedAssistantConversation(id);
    });
    let endRun!: () => void;
    vi.mocked(makeApiRequest).mockImplementation(async (...args) => {
        endRun = trackConversationRun(c1Id, "Erste Frage");
        args[4].current = c1Id;
        args[2]({ type: "SET_ACTIVE_CHAT", payload: c1Id });
        await new Promise(() => undefined);
    });
    const documentCheck = deferred<Awaited<ReturnType<typeof listDocumentsApi>>>();
    vi.mocked(listDocumentsApi).mockReturnValue(documentCheck.promise);
    vi.mocked(uploadDocumentApi).mockReturnValue(new Promise(() => undefined));
    renderAssistantChat(strategyLoading(ASSISTANT), ["/assistant/a1"], true);
    const input = await screen.findByRole("textbox");
    fireEvent.change(input, { target: { value: "Erste Frage" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(endRun).toBeDefined());
    act(() => navigateTo(existingChatEntry("a1", "c2")));
    await waitFor(() => expect(visitedLocations.at(-1)).toBe("/assistant/a1"));

    const file = new File(["text"], "Doku.txt", { type: "text/plain" });
    fireEvent.drop(await screen.findByRole("textbox"), { dataTransfer: { files: [file], types: ["Files"] } });
    expect(await screen.findByText("Doku.txt")).toBeInTheDocument();
    act(() => endRun());
    expect(await screen.findByText(`Antwort in ${c1Id}`)).toBeInTheDocument();
    await act(async () => documentCheck.resolve([]));

    expect(screen.getByText("Doku.txt")).toBeInTheDocument();
    expect(uploadDocumentApi).toHaveBeenCalledTimes(1);
});

it("updates the greeting when a new chat is started later that day", async () => {
    sessionStorage.clear();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 4, 12, 9, 0) });
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
        renderAssistantChat(strategyLoading(ASSISTANT));
        expect(await screen.findByText("greetings.morning.nameless.0")).toBeInTheDocument();

        vi.setSystemTime(new Date(2026, 4, 12, 15, 0));
        await clickNewChat();

        expect(await screen.findByText("greetings.afternoon.nameless.0")).toBeInTheDocument();
    } finally {
        random.mockRestore();
        vi.useRealTimers();
    }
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
        expect(await screen.findByRole("heading", { level: 1, name: ASSISTANT.title })).toBeInTheDocument();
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
