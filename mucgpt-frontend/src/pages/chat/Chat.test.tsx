// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { HashRouter, useNavigate } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import { GlobalToastProvider } from "../../components/GlobalToastHandler/GlobalToastContext";
import { UnifiedHistoryProvider } from "../../components/UnifiedHistory";
import { loadConversation } from "../../service/conversationHistory";
import { StorageService } from "../../service/storage";
import { STORAGE_KEYS } from "../layout/LayoutHelper";
import Chat from "./Chat";

const { refreshTools } = vi.hoisted(() => ({ refreshTools: vi.fn(() => Promise.resolve()) }));

vi.mock("react-i18next", () => {
    const t = (key: string, fallback?: string) => (typeof fallback === "string" ? fallback : key);
    return { useTranslation: () => ({ t, i18n: { language: "DE", resolvedLanguage: "DE" } }), Trans: ({ i18nKey }: { i18nKey: string }) => i18nKey };
});

vi.mock("../../service/conversationHistory", async importOriginal => ({
    ...(await importOriginal<typeof import("../../service/conversationHistory")>()),
    loadConversation: vi.fn()
}));

vi.mock("../../components/ToolsProvider", () => ({
    useToolsContext: () => ({
        tools: { tools: [{ id: "available", name: "Available", description: "" }] },
        isLoading: false,
        refreshTools
    })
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

it("preserves unavailable selected tool ids in browser storage", async () => {
    localStorage.setItem(STORAGE_KEYS.SELECTED_TOOLS, JSON.stringify(["retired-tool"]));

    renderChat("/chat");

    await screen.findByRole("textbox");
    expect(localStorage.getItem(STORAGE_KEYS.SELECTED_TOOLS)).toBe(JSON.stringify(["retired-tool"]));
});
