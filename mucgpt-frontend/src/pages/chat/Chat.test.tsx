// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { HashRouter, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { GlobalToastProvider } from "../../components/GlobalToastHandler/GlobalToastContext";
import { UnifiedHistoryProvider } from "../../components/UnifiedHistory";
import { loadConversation } from "../../service/conversationHistory";
import { StorageService } from "../../service/storage";
import Chat from "./Chat";

vi.mock("react-i18next", () => {
    const t = (key: string, fallback?: string) => (typeof fallback === "string" ? fallback : key);
    return { useTranslation: () => ({ t, i18n: { language: "DE", resolvedLanguage: "DE" } }), Trans: ({ i18nKey }: { i18nKey: string }) => i18nKey };
});

vi.mock("../../service/conversationHistory", async importOriginal => ({
    ...(await importOriginal<typeof import("../../service/conversationHistory")>()),
    loadConversation: vi.fn()
}));

const DRAFT_KEY = "question-input-draft:chat-main";
const answerOf = (chatId: string) => `Antwort in ${chatId}`;

let navigateTo: (path: string) => void;
const NavigateCapture = () => {
    navigateTo = useNavigate();
    return null;
};

// The chat page reads its navigation parameters from window.location, like the app's hash router.
const renderChat = (entry: string) => {
    window.location.hash = entry;
    return render(
        <HashRouter>
            <GlobalToastProvider>
                <UnifiedHistoryProvider>
                    <Chat />
                    <NavigateCapture />
                </UnifiedHistoryProvider>
            </GlobalToastProvider>
        </HashRouter>
    );
};

const questionInput = () => screen.getByRole<HTMLTextAreaElement>("textbox");

beforeEach(() => {
    sessionStorage.clear();
    localStorage.setItem("ASSISTANT_SWITCHER_HINT_SEEN", "true");
    vi.spyOn(StorageService.prototype, "getAll").mockResolvedValue([]);
    vi.mocked(loadConversation).mockImplementation(async (_storage, id) => ({
        chat: {
            id,
            messages: [{ user: "Frage", response: { answer: answerOf(id) } }],
            config: { system: "", creativity: "low" }
        } as Awaited<ReturnType<typeof loadConversation>>["chat"],
        approvedImages: [],
        rejectedImages: []
    }));
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

it("keeps the unsent question when an opened chat is reloaded", async () => {
    sessionStorage.setItem(DRAFT_KEY, "Halb geschriebene Frage");

    renderChat("/chat?chatId=c1");

    expect(await screen.findByText(answerOf("c1"))).toBeInTheDocument();
    expect(questionInput()).toHaveValue("Halb geschriebene Frage");
    expect(sessionStorage.getItem(DRAFT_KEY)).toBe("Halb geschriebene Frage");
});

it("discards the unsent question when switching to another chat", async () => {
    sessionStorage.setItem(DRAFT_KEY, "Frage für c1");
    renderChat("/chat?chatId=c1");
    expect(await screen.findByText(answerOf("c1"))).toBeInTheDocument();

    act(() => navigateTo("/chat?chatId=c2"));

    expect(await screen.findByText(answerOf("c2"))).toBeInTheDocument();
    expect(questionInput()).toHaveValue("");
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
});

it.each([
    ["an empty chat", "/chat", "greetings.morning.nameless.0"],
    ["an opened chat", "/chat?chatId=c1", answerOf("c1")]
])("updates the greeting when a new chat is started from %s later that day", async (_name, entry, initialText) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 4, 12, 9, 0) });
    vi.spyOn(Math, "random").mockReturnValue(0);
    renderChat(entry);
    expect(await screen.findByText(initialText)).toBeInTheDocument();

    vi.setSystemTime(new Date(2026, 4, 12, 15, 0));
    act(() => navigateTo("/chat?new=1"));

    expect(await screen.findByText("greetings.afternoon.nameless.0")).toBeInTheDocument();
});
