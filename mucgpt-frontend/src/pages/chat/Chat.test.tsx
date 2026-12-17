// @vitest-environment jsdom
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HashRouter, Route, Routes, useNavigate, type NavigateFunction } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import { createChatName } from "../../api/core-client";
import { AppSidebar } from "../../components/AppSidebar";
import { GlobalToastProvider } from "../../components/GlobalToastHandler/GlobalToastContext";
import { UnifiedHistoryProvider } from "../../components/UnifiedHistory";
import { loadConversation } from "../../service/conversationHistory";
import { StorageService } from "../../service/storage";
import { composer, failAnswer, finishAnswer, resetPendingAnswers, send } from "../../test/pendingAnswers";
import Chat from "./Chat";

vi.mock("react-i18next", () => {
    const t = (key: string, fallback?: string) => (typeof fallback === "string" ? fallback : key);
    return { useTranslation: () => ({ t, i18n: { language: "DE", resolvedLanguage: "DE" } }), Trans: ({ i18nKey }: { i18nKey: string }) => i18nKey };
});

vi.mock("../../api/core-client", async importOriginal => ({
    ...(await importOriginal<typeof import("../../api/core-client")>()),
    createChatName: vi.fn(),
    MucgptAgUiAgent: (await import("../../test/pendingAnswers")).PendingAnswerAgent
}));

vi.mock("../../api/conversations-client", async importOriginal => ({
    ...(await importOriginal<typeof import("../../api/conversations-client")>()),
    deleteConversationApi: vi.fn().mockResolvedValue(undefined)
}));

vi.mock("../../hooks/useAssistantPickerData", async importOriginal => ({
    ...(await importOriginal<typeof import("../../hooks/useAssistantPickerData")>()),
    useAssistantPickerData: () => ({ status: "ready", recent: [], own: [], subscribed: [] })
}));

vi.mock("../../components/EmptyChatAssistants/EmptyChatAssistants", () => ({ EmptyChatAssistants: () => null }));

vi.mock("../../service/conversationHistory", async importOriginal => ({
    ...(await importOriginal<typeof import("../../service/conversationHistory")>()),
    loadConversation: vi.fn()
}));

let navigateTo: NavigateFunction;
const NavigationHandle = () => {
    navigateTo = useNavigate();
    return null;
};

const renderChat = () =>
    render(
        <HashRouter>
            <GlobalToastProvider>
                <UnifiedHistoryProvider>
                    <AppSidebar collapsed={false} isMobile={false} logoSrc="" appTitle="MUCGPT" appTitleAriaLabel="MUCGPT" />
                    <Routes>
                        <Route path="/chat" element={<Chat />} />
                        <Route path="*" element={null} />
                    </Routes>
                    <NavigationHandle />
                </UnifiedHistoryProvider>
            </GlobalToastProvider>
        </HashRouter>
    );

const createdChatIds = () => vi.mocked(StorageService.prototype.create).mock.calls.map(call => call[2]!);

const savedQuestions = new Map<string, string>();

beforeEach(() => {
    window.location.hash = "#/chat";
    resetPendingAnswers();
    vi.spyOn(StorageService.prototype, "delete").mockResolvedValue(undefined);
    savedQuestions.clear();
    localStorage.setItem("ASSISTANT_SWITCHER_HINT_SEEN", "true");
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0));
    vi.mocked(createChatName).mockReset().mockResolvedValue("Generierter Titel");
    vi.spyOn(StorageService.prototype, "getAll").mockResolvedValue([]);
    vi.spyOn(StorageService.prototype, "create").mockImplementation(async (_messages, _config, id) => id);
    vi.spyOn(StorageService.prototype, "appendMessage").mockImplementation(async (message, id) => {
        savedQuestions.set(id, message.user);
        return undefined;
    });
    vi.spyOn(StorageService.prototype, "get").mockResolvedValue(undefined);
    vi.spyOn(StorageService.prototype, "renameChat").mockResolvedValue(undefined);
    vi.mocked(loadConversation).mockImplementation(async (_storage, id) => ({
        chat: {
            id,
            messages: [{ user: savedQuestions.get(id) ?? "", response: { answer: "Gespeicherte Antwort" } }],
            config: { system: "", creativity: "low" }
        } as Awaited<ReturnType<typeof loadConversation>>["chat"],
        approvedImages: [],
        rejectedImages: []
    }));
});

it("leaves an answer still waiting for its first words in its own chat when the user starts a new chat", async () => {
    renderChat();
    await send("Erste Frage");
    const [firstChatId] = createdChatIds();

    await userEvent.click(screen.getByRole("button", { name: "app_sidebar.start_new_chat" }));

    await waitFor(() => expect(screen.queryByText("Erste Frage")).not.toBeInTheDocument());
    expect(composer()).toBeEnabled();

    await finishAnswer("Antwort auf die erste Frage");

    await waitFor(() => expect(createChatName).toHaveBeenCalledWith(expect.objectContaining({ conversationId: firstChatId })));
    expect(StorageService.prototype.appendMessage).toHaveBeenCalledWith(expect.objectContaining({ user: "Erste Frage" }), firstChatId, expect.anything());
    expect(screen.queryByText("Antwort auf die erste Frage")).not.toBeInTheDocument();
    expect(composer()).toBeEnabled();
});

it("keeps the shown chat in the URL, so the back button returns to it", async () => {
    renderChat();
    await send("Erste Frage");
    await finishAnswer("Antwort");
    const [firstChatId] = createdChatIds();
    await waitFor(() => expect(window.location.hash).toBe(`#/chat?chatId=${firstChatId}`));

    await userEvent.click(screen.getByRole("button", { name: "app_sidebar.start_new_chat" }));
    await waitFor(() => expect(screen.queryByText("Erste Frage")).not.toBeInTheDocument());
    await send("Zweite Frage");
    await finishAnswer("Antwort");
    const [, secondChatId] = createdChatIds();
    await waitFor(() => expect(window.location.hash).toBe(`#/chat?chatId=${secondChatId}`));

    act(() => navigateTo(-1));

    await waitFor(() => expect(window.location.hash).toBe(`#/chat?chatId=${firstChatId}`));
    expect(await screen.findByText("Erste Frage")).toBeInTheDocument();
    expect(screen.queryByText("Zweite Frage")).not.toBeInTheDocument();
});

it("keeps the error of a failed first question on the page and takes the discarded chat out of the URL", async () => {
    renderChat();
    await send("Erste Frage");
    const [firstChatId] = createdChatIds();
    await waitFor(() => expect(window.location.hash).toBe(`#/chat?chatId=${firstChatId}`));

    await failAnswer();

    await waitFor(() => expect(window.location.hash).toBe("#/chat"));
    expect(await screen.findByText("common.errors.provider.details")).toBeInTheDocument();
    expect(loadConversation).not.toHaveBeenCalled();
});
