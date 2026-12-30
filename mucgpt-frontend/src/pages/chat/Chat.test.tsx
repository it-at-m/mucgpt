// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HashRouter, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { uploadDocumentApi, listDocumentsApi } from "../../api/documents-client";
import type { DocumentMetadata } from "../../api/models";
import { GlobalToastProvider } from "../../components/GlobalToastHandler/GlobalToastContext";
import { UnifiedHistoryProvider } from "../../components/UnifiedHistory";
import { DEFAULT_APP_CONFIG } from "../../constants";
import { ConfigContext } from "../../context/ConfigContext";
import { loadConversation } from "../../service/conversationHistory";
import { trackConversationRun } from "../../service/conversationRuns";
import { StorageService } from "../../service/storage";
import { makeApiRequest } from "../page_helpers";
import Chat from "./Chat";

vi.mock("react-i18next", () => {
    const t = (key: string, fallback?: string) => (typeof fallback === "string" ? fallback : key);
    return { useTranslation: () => ({ t, i18n: { language: "DE", resolvedLanguage: "DE" } }), Trans: ({ i18nKey }: { i18nKey: string }) => i18nKey };
});

vi.mock("../../service/conversationHistory", async importOriginal => ({
    ...(await importOriginal<typeof import("../../service/conversationHistory")>()),
    loadConversation: vi.fn()
}));

vi.mock("../page_helpers", async importOriginal => ({
    ...(await importOriginal<typeof import("../page_helpers")>()),
    makeApiRequest: vi.fn()
}));

vi.mock("../../api/documents-client", () => ({
    listDocumentsApi: vi.fn(),
    deleteDocumentApi: vi.fn(),
    uploadDocumentApi: vi.fn(),
    isPendingDocumentReviewReference: (result: { status?: string }) => result.status === "pending_review",
    startDocumentReviewApi: vi.fn(),
    saveDocumentReviewTextApi: vi.fn(),
    submitDocumentReviewDecisionsApi: vi.fn(),
    confirmDocumentReviewApi: vi.fn(),
    cancelDocumentReviewApi: vi.fn()
}));

const DRAFT_KEY = "question-input-draft:chat-main";
const answerOf = (chatId: string) => `Antwort in ${chatId}`;

let navigateTo: (path: string) => void;
const NavigateCapture = () => {
    navigateTo = useNavigate();
    return null;
};

// The chat page reads its navigation parameters from window.location, like the app's hash router.
const renderChat = (entry: string, documentProcessingEnabled = false) => {
    window.location.hash = entry;
    return render(
        <ConfigContext.Provider value={{ ...DEFAULT_APP_CONFIG, document_processing_enabled: documentProcessingEnabled }}>
            <HashRouter>
                <GlobalToastProvider>
                    <UnifiedHistoryProvider>
                        <Chat />
                        <NavigateCapture />
                    </UnifiedHistoryProvider>
                </GlobalToastProvider>
            </HashRouter>
        </ConfigContext.Provider>
    );
};

const questionInput = () => screen.getByRole<HTMLTextAreaElement>("textbox");

const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(resolvePromise => (resolve = resolvePromise));
    return { promise, resolve };
};

const loadedConversation = (id: string, documentIds: string[] = []) => ({
    chat: {
        id,
        messages: [{ user: "Frage", response: { answer: answerOf(id) } }],
        config: { system: "", creativity: "low" },
        documentIds,
        documentNames: {}
    } as Awaited<ReturnType<typeof loadConversation>>["chat"],
    approvedImages: [],
    rejectedImages: []
});

const submitFirstQuestion = () => {
    const input = questionInput();
    input.focus();
    fireEvent.change(input, { target: { value: "Erste Frage" } });
    fireEvent.keyDown(input, { key: "Enter" });
};

beforeEach(() => {
    sessionStorage.clear();
    localStorage.setItem("ASSISTANT_SWITCHER_HINT_SEEN", "true");
    vi.spyOn(StorageService.prototype, "getAll").mockResolvedValue([]);
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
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
    // Ends a pending composer focus request so it cannot leak into the next test.
    fireEvent.keyDown(document.body, { key: "Tab" });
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

it("ignores a superseded chat load after conversation retrieval", async () => {
    const pendingConversation = deferred<Awaited<ReturnType<typeof loadConversation>>>();
    vi.mocked(loadConversation).mockImplementation(async (_storage, id) => (id === "c2" ? pendingConversation.promise : loadedConversation(id)));
    renderChat("/chat?chatId=c1");
    expect(await screen.findByText(answerOf("c1"))).toBeInTheDocument();

    act(() => navigateTo("/chat?chatId=c2"));
    await waitFor(() => expect(loadConversation).toHaveBeenCalledTimes(2));
    act(() => navigateTo("/chat?chatId=c3"));
    expect(await screen.findByText(answerOf("c3"))).toBeInTheDocument();
    vi.mocked(listDocumentsApi).mockClear();

    await act(async () => pendingConversation.resolve(loadedConversation("c2", ["doc-c2"])));

    expect(screen.getByText(answerOf("c3"))).toBeInTheDocument();
    expect(screen.queryByText(answerOf("c2"))).not.toBeInTheDocument();
    expect(listDocumentsApi).not.toHaveBeenCalled();
    expect(window.location.hash).toContain("chatId=c3");
});

it("ignores a superseded chat load after document restoration", async () => {
    const pendingDocuments = deferred<Awaited<ReturnType<typeof listDocumentsApi>>>();
    vi.mocked(listDocumentsApi).mockReturnValue(pendingDocuments.promise);
    vi.mocked(loadConversation).mockImplementation(async (_storage, id) => loadedConversation(id, id === "c2" ? ["doc-c2"] : []));
    renderChat("/chat?chatId=c1");
    expect(await screen.findByText(answerOf("c1"))).toBeInTheDocument();

    act(() => navigateTo("/chat?chatId=c2"));
    await waitFor(() => expect(listDocumentsApi).toHaveBeenCalledTimes(1));
    act(() => navigateTo("/chat?chatId=c3"));
    expect(await screen.findByText(answerOf("c3"))).toBeInTheDocument();

    await act(async () => pendingDocuments.resolve([]));

    expect(screen.getByText(answerOf("c3"))).toBeInTheDocument();
    expect(screen.queryByText(answerOf("c2"))).not.toBeInTheDocument();
    expect(window.location.hash).toContain("chatId=c3");
});

it("blocks sending while the selected chat is still loading", async () => {
    const pendingConversation = deferred<Awaited<ReturnType<typeof loadConversation>>>();
    vi.mocked(loadConversation).mockImplementation(async (_storage, id) => (id === "c2" ? pendingConversation.promise : loadedConversation(id)));
    vi.mocked(makeApiRequest).mockClear();
    renderChat("/chat?chatId=c1");
    expect(await screen.findByText(answerOf("c1"))).toBeInTheDocument();
    fireEvent.change(questionInput(), { target: { value: "Frage während des Wechsels" } });

    act(() => navigateTo("/chat?chatId=c2"));
    await waitFor(() => expect(loadConversation).toHaveBeenCalledTimes(2));

    await waitFor(() => expect(questionInput()).toBeDisabled());
    expect(questionInput()).toHaveValue("Frage während des Wechsels");
    fireEvent.keyDown(questionInput(), { key: "Enter" });
    expect(makeApiRequest).not.toHaveBeenCalled();

    await act(async () => pendingConversation.resolve(loadedConversation("c2")));
    expect(await screen.findByText(answerOf("c2"))).toBeInTheDocument();
    expect(questionInput()).toBeEnabled();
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

it("keeps the composer focused when the first message swaps the empty-state composer", async () => {
    vi.mocked(makeApiRequest).mockResolvedValue(undefined);
    renderChat("/chat");

    submitFirstQuestion();

    await waitFor(() => expect(screen.getByText("Erste Frage")).toBeInTheDocument());
    expect(questionInput()).toHaveFocus();
});

it("keeps a pending attachment when the first send adopts the chat id", async () => {
    let finishUpload!: (metadata: DocumentMetadata) => void;
    vi.mocked(uploadDocumentApi).mockReturnValue(new Promise(resolve => (finishUpload = resolve)));
    let dispatchFromPage: Parameters<typeof makeApiRequest>[2] | undefined;
    let finishTurn!: () => void;
    vi.mocked(makeApiRequest).mockImplementation(async (_answers, _question, dispatch) => {
        dispatchFromPage = dispatch;
        await new Promise<void>(resolve => (finishTurn = resolve));
    });
    renderChat("/chat", true);

    submitFirstQuestion();
    await waitFor(() => expect(makeApiRequest).toHaveBeenCalled());

    fireEvent.drop(questionInput(), { dataTransfer: { files: [new File(["text"], "Doku.txt", { type: "text/plain" })], types: ["Files"] } });
    await waitFor(() => expect(uploadDocumentApi).toHaveBeenCalled());

    act(() => dispatchFromPage!({ type: "SET_ACTIVE_CHAT", payload: "adopted-chat-id" }));
    const metadata: DocumentMetadata = {
        id: "doc-1",
        filename: "Doku.txt",
        mime_type: "text/plain",
        original_size: 4,
        text_length: 4,
        preview: "text",
        preview_kind: "initial_excerpt",
        path: "/documents/doc-1.txt",
        created_at: "2026-12-29",
        guardrails: { sensitive_content: { findings: [], occurrences: [], confirmed_at: null } }
    };
    await act(async () => finishUpload(metadata));

    await waitFor(() => expect(screen.queryByText("document_library.chip_processing")).not.toBeInTheDocument());
    expect(screen.getByText("Doku.txt")).toBeInTheDocument();
    await act(async () => finishTurn());
});

it("invalidates pending first-chat creation when starting a new chat", async () => {
    let isRequestCurrent: Parameters<typeof makeApiRequest>[22];
    let finishRequest!: () => void;
    vi.mocked(makeApiRequest)
        .mockReset()
        .mockImplementation(async (...args) => {
            isRequestCurrent = args[22];
            await new Promise<void>(resolve => (finishRequest = resolve));
        });
    renderChat("/chat");

    submitFirstQuestion();
    await waitFor(() => expect(isRequestCurrent).toBeTypeOf("function"));
    expect(isRequestCurrent?.()).toBe(true);

    act(() => navigateTo("/chat?new=1"));

    await waitFor(() => expect(isRequestCurrent?.()).toBe(false));
    await act(async () => finishRequest());
});

it("keeps a newer turn's send guard when an older turn completes after reset", async () => {
    const finishRequests: Array<() => void> = [];
    vi.mocked(makeApiRequest)
        .mockReset()
        .mockImplementation(async () => new Promise<void>(resolve => finishRequests.push(resolve)));
    renderChat("/chat");

    submitFirstQuestion();
    await waitFor(() => expect(makeApiRequest).toHaveBeenCalledTimes(1));

    act(() => navigateTo("/chat?new=1"));
    const sendButton = () => screen.getByRole("button", { name: /send_question|Frage senden/ });
    fireEvent.change(questionInput(), { target: { value: "Zweite Frage" } });
    await waitFor(() => expect(sendButton()).toBeEnabled());
    fireEvent.keyDown(questionInput(), { key: "Enter" });
    await waitFor(() => expect(makeApiRequest).toHaveBeenCalledTimes(2));

    fireEvent.change(questionInput(), { target: { value: "Dritte Frage" } });
    expect(sendButton()).toBeDisabled();

    await act(async () => finishRequests[0]());
    expect(sendButton()).toBeDisabled();

    await act(async () => finishRequests[1]());
    expect(sendButton()).toBeEnabled();
});

it("blocks sending in a chat reopened during its run and shows the finished answer", async () => {
    const endRun = trackConversationRun("c1", "Frage");
    vi.mocked(makeApiRequest).mockClear();
    renderChat("/chat?chatId=c1");
    expect(await screen.findByText(answerOf("c1"))).toBeInTheDocument();
    const sendButton = () => screen.getByRole("button", { name: /send_question|Frage senden/ });
    fireEvent.change(questionInput(), { target: { value: "Nächste Frage" } });
    expect(questionInput()).toBeEnabled();
    expect(sendButton()).toBeDisabled();
    fireEvent.keyDown(questionInput(), { key: "Enter" });
    expect(makeApiRequest).not.toHaveBeenCalled();

    const finished = loadedConversation("c1");
    finished.chat.messages[0].response.answer = "Fertige Antwort";
    vi.mocked(loadConversation).mockResolvedValue(finished);
    act(() => endRun());

    expect(await screen.findByText("Fertige Antwort")).toBeInTheDocument();
    await waitFor(() => expect(sendButton()).toBeEnabled());
    expect(questionInput()).toHaveValue("Nächste Frage");
});

it("shows a loading indicator when a chat is reopened during its first answer", async () => {
    const endRun = trackConversationRun("c1", "Erste Frage");
    const pending = loadedConversation("c1");
    pending.chat.messages = [{ user: "Erste Frage", response: { answer: "" } }];
    vi.mocked(loadConversation).mockResolvedValue(pending);
    renderChat("/chat?chatId=c1");

    expect(await screen.findByText("Erste Frage")).toBeInTheDocument();
    expect(screen.getByRole("status")).toBeInTheDocument();

    vi.mocked(loadConversation).mockResolvedValue(loadedConversation("c1"));
    act(() => endRun());

    expect(await screen.findByText(answerOf("c1"))).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

it("does not interrupt opening another chat when the run of the reopened chat ends", async () => {
    const endRun = trackConversationRun("c1", "Frage");
    const pendingConversation = deferred<Awaited<ReturnType<typeof loadConversation>>>();
    vi.mocked(loadConversation).mockImplementation(async (_storage, id) => (id === "c2" ? pendingConversation.promise : loadedConversation(id)));
    renderChat("/chat?chatId=c1");
    expect(await screen.findByText(answerOf("c1"))).toBeInTheDocument();

    act(() => navigateTo("/chat?chatId=c2"));
    await waitFor(() => expect(questionInput()).toBeDisabled());
    act(() => endRun());
    await act(async () => pendingConversation.resolve(loadedConversation("c2")));

    expect(await screen.findByText(answerOf("c2"))).toBeInTheDocument();
    expect(window.location.hash).toContain("chatId=c2");
});
