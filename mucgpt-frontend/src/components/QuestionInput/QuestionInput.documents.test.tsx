// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
    cancelDocumentReviewApi,
    confirmDocumentReviewApi,
    deleteDocumentApi,
    listDocumentsApi,
    startDocumentReviewApi,
    submitDocumentReviewDecisionsApi,
    uploadDocumentApi
} from "../../api/documents-client";
import { ApiError } from "../../api/fetch-utils";
import type { Classifications, DocumentLibraryEntry, DocumentMetadata } from "../../api/models";
import { DEFAULT_APP_CONFIG } from "../../constants";
import { ConfigContext } from "../../context/ConfigContext";
import type { ChatDocument, LibraryChatDocument } from "../ChatDocuments/documentSelection";
import { restoreDocumentSelection } from "../ChatDocuments/documentSelection";
import { GlobalToastProvider, useGlobalToastContext } from "../GlobalToastHandler/GlobalToastContext";
import { QuestionInput } from "./QuestionInput";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
// Fluent's live region writes via innerText, which jsdom does not render, so the announcement itself is observed.
const announce = vi.hoisted(() => vi.fn());
vi.mock("@fluentui/react-components", async importOriginal => ({
    ...(await importOriginal<typeof import("@fluentui/react-components")>()),
    useAnnounce: () => ({ announce })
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

const libraryEntry = (overrides: Partial<DocumentLibraryEntry> = {}): DocumentLibraryEntry => ({
    id: "library-1",
    filename: "Policy.txt",
    mime_type: "text/plain",
    original_size: 5,
    text_length: 5,
    preview: "text",
    preview_kind: "initial_excerpt",
    path: "/documents/library-1.txt",
    created_at: "2026-11-02",
    guardrails: { sensitive_content: { findings: [], occurrences: [], confirmed_at: null } },
    status: "ready",
    ...overrides
});

const attached = ({ status = "ready", usedInChat = false }: { status?: "ready" | "unavailable"; usedInChat?: boolean } = {}): LibraryChatDocument => ({
    id: "library-1",
    name: "Policy.txt",
    size: 5,
    status,
    usedInChat
});

const onSend = vi.fn();

const ToastProbe = () => (
    <ul aria-label="toasts">
        {useGlobalToastContext().toasts.map(toast => (
            <li key={toast.id}>{`${toast.type}: ${toast.title} ${toast.message ?? ""}`}</li>
        ))}
    </ul>
);

const Harness = ({
    initialData = [],
    conversationKey,
    classifications
}: {
    initialData?: ChatDocument[];
    conversationKey?: string;
    classifications?: Classifications;
}) => {
    const [question, setQuestion] = useState("Frage");
    const [data, setData] = useState(initialData);
    return (
        <ConfigContext.Provider value={{ ...DEFAULT_APP_CONFIG, document_processing_enabled: true, classifications }}>
            <GlobalToastProvider>
                <ToastProbe />
                <QuestionInput
                    onSend={onSend}
                    disabled={false}
                    question={question}
                    setQuestion={setQuestion}
                    selectedTools={[]}
                    documents={data}
                    setDocuments={setData}
                    usageConversationKey={conversationKey}
                    transcriptionDisabled
                    hideDisclaimer
                />
            </GlobalToastProvider>
        </ConfigContext.Provider>
    );
};

const sendButton = () => screen.getByRole("button", { name: "components.questioninput.send_question" });
const dropFiles = (files: File[]) => fireEvent.drop(screen.getByRole("textbox"), { dataTransfer: { files, types: ["Files"] } });

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
    vi.mocked(cancelDocumentReviewApi).mockResolvedValue(undefined);
    vi.mocked(submitDocumentReviewDecisionsApi).mockImplementation(async (_id, revision) => ({ ...reviewSnapshot(), revision }));
    vi.mocked(confirmDocumentReviewApi).mockResolvedValue(flaggedUpload());
});

const flaggedUpload = (): DocumentMetadata =>
    ({
        ...libraryEntry({ id: "flagged", filename: "Antrag.txt" }),
        guardrails: {
            sensitive_content: {
                findings: [{ category: "iban", kind: "pii", confidence: "certain", count: 2 }],
                occurrences: [],
                confirmed_at: "2026-11-02T10:00:00.000Z"
            }
        }
    }) as DocumentMetadata;

const reviewSnapshot = () => ({
    id: "flagged",
    filename: "Antrag.txt",
    original_text: "Call 555-1234",
    text: "Call 555-1234",
    occurrences: [
        {
            category: "phone" as const,
            kind: "pii" as const,
            confidence: "likely" as const,
            start: 5,
            end: 13,
            provenance: { guardrail: "sensitive_content" as const, detector: "phone" }
        }
    ],
    findings: [{ category: "phone" as const, kind: "pii" as const, confidence: "likely" as const, count: 1 }],
    revision: "r1-test",
    redacted: false,
    edited: false,
    edited_by: null,
    edited_at: null
});

describe("QuestionInput sensitive documents", () => {
    it.each([true, false])("reviews a flagged upload before attaching it (confirm=%s)", async confirm => {
        vi.mocked(uploadDocumentApi).mockResolvedValue({ id: "flagged", filename: "Antrag.txt", status: "pending_review" });
        vi.mocked(startDocumentReviewApi).mockResolvedValue(reviewSnapshot());
        render(<Harness />);
        dropFiles([new File(["text"], "Antrag.txt")]);
        const dialog = await screen.findByRole("dialog");
        if (confirm) {
            fireEvent.click(within(dialog).getByRole("button", { name: "document_library.review_accept_short" }));
            fireEvent.click(within(dialog).getByRole("button", { name: "document_library.review_confirm" }));
        } else {
            fireEvent.click(within(dialog).getByRole("button", { name: "document_library.review_later" }));
        }
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        await waitFor(() => expect(Boolean(screen.queryByText("Antrag.txt"))).toBe(confirm));
        expect(screen.queryByText("document_library.guardrails_badge")).not.toBeInTheDocument();
        expect(confirmDocumentReviewApi).toHaveBeenCalledTimes(confirm ? 1 : 0);
        expect(cancelDocumentReviewApi).not.toHaveBeenCalled();
        if (!confirm) {
            expect(screen.queryByText("Antrag.txt")).not.toBeInTheDocument();
            expect(
                within(screen.getByRole("list", { name: "toasts" })).getByText(
                    "info: document_library.review_deferred_title document_library.review_deferred_message"
                )
            ).toBeInTheDocument();
        }
    });

    it("does not attach a completed review to a different chat", async () => {
        vi.mocked(uploadDocumentApi).mockResolvedValue({ id: "flagged", filename: "Flagged.txt", status: "pending_review" });
        vi.mocked(startDocumentReviewApi).mockResolvedValue(reviewSnapshot());
        const { rerender } = render(<Harness conversationKey="first" />);
        dropFiles([new File(["text"], "Flagged.txt")]);
        await screen.findByRole("dialog");
        rerender(<Harness conversationKey="second" />);
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        await waitFor(() => expect(screen.queryByText("Flagged.txt")).not.toBeInTheDocument());
        expect(confirmDocumentReviewApi).not.toHaveBeenCalled();
    });

    it("does not start a pending upload review after switching chats", async () => {
        let finishUpload: (result: { id: string; filename: string; status: "pending_review" }) => void = () => {};
        vi.mocked(uploadDocumentApi).mockReturnValue(new Promise(resolve => (finishUpload = resolve)));
        const { rerender } = render(<Harness conversationKey="first" />);
        dropFiles([new File(["text"], "Flagged.txt")]);
        rerender(<Harness conversationKey="second" />);

        await act(async () => finishUpload({ id: "pending-document", filename: "Flagged.txt", status: "pending_review" }));

        expect(startDocumentReviewApi).not.toHaveBeenCalled();
    });

    it("retries review initialization without uploading a second pending document", async () => {
        vi.mocked(uploadDocumentApi).mockResolvedValue({ id: "pending-document", filename: "Flagged.txt", status: "pending_review" });
        vi.mocked(startDocumentReviewApi).mockRejectedValueOnce(new Error("temporary review failure")).mockResolvedValue(reviewSnapshot());
        render(<Harness />);
        dropFiles([new File(["text"], "Flagged.txt")]);

        fireEvent.click(await screen.findByRole("button", { name: "document_library.retry_upload" }));

        await screen.findByRole("dialog");
        expect(uploadDocumentApi).toHaveBeenCalledTimes(1);
        expect(startDocumentReviewApi).toHaveBeenNthCalledWith(1, "pending-document");
        expect(startDocumentReviewApi).toHaveBeenNthCalledWith(2, "pending-document");
    });

    it("allows a saved confirmed document in a second chat without showing a warning badge", () => {
        render(
            <Harness
                conversationKey="second"
                initialData={[{ ...attached(), status: "ready", confirmed: true, sensitiveFindings: flaggedUpload().guardrails.sensitive_content.findings! }]}
            />
        );
        expect(sendButton()).toBeEnabled();
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(screen.queryByText("document_library.guardrails_badge")).not.toBeInTheDocument();
    });

    it("exposes badge details on focus when sensitive findings are unconfirmed", () => {
        render(
            <Harness
                conversationKey="second"
                initialData={[{ ...attached(), status: "ready", confirmed: false, sensitiveFindings: flaggedUpload().guardrails.sensitive_content.findings! }]}
            />
        );
        const badge = screen.getByText("document_library.guardrails_badge");
        badge.focus();
        expect(badge).toHaveFocus();
        expect(badge).toHaveTextContent("document_library.guardrails_badge_hint");
    });

    it("shows no warning for clean documents", () => {
        render(<Harness initialData={[attached()]} />);

        expect(screen.queryByText("document_library.save_question")).not.toBeInTheDocument();
        expect(screen.queryByText("document_library.guardrails_badge")).not.toBeInTheDocument();
    });
});

describe("QuestionInput documents", () => {
    it("shows attached documents by name and marks them as used once sent", () => {
        render(<Harness initialData={[attached()]} />);

        expect(screen.getByText("Policy.txt")).toBeInTheDocument();
        fireEvent.click(sendButton());
        expect(onSend).toHaveBeenCalledWith("Frage");
        expect(screen.getByRole("button", { name: "document_library.chip_stop_using" })).toBeInTheDocument();
    });

    it("blocks sending while an unavailable document is attached and detaches it without deleting it", () => {
        render(<Harness initialData={[attached({ status: "unavailable" })]} />);

        expect(screen.getByText("document_library.send_blocked_unavailable")).toBeInTheDocument();
        expect(sendButton()).toBeDisabled();
        fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
        expect(onSend).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole("button", { name: "document_library.remove" }));
        expect(screen.queryByText("Policy.txt")).not.toBeInTheDocument();
        expect(sendButton()).toBeEnabled();
        expect(deleteDocumentApi).not.toHaveBeenCalled();
    });

    it("blocks sending after restoring a ready document that is no longer attachable", async () => {
        vi.mocked(listDocumentsApi).mockResolvedValue([libraryEntry({ attachable: false })]);
        const restored = await restoreDocumentSelection(["library-1"]);
        render(<Harness initialData={restored} />);

        expect(screen.getByText("document_library.send_blocked_unavailable")).toBeInTheDocument();
        expect(sendButton()).toBeDisabled();
    });

    it("keeps keyboard focus in the composer when documents are removed and announces the removal", async () => {
        const second: ChatDocument = { id: "library-2", name: "Plan.txt", size: 5, status: "ready", usedInChat: false };
        render(<Harness initialData={[attached(), second]} />);

        const [firstRemove, secondRemove] = screen.getAllByRole("button", { name: "document_library.remove" });
        firstRemove.focus();
        fireEvent.click(firstRemove);
        expect(secondRemove).toHaveFocus();
        expect(announce).toHaveBeenCalledWith("document_library.announce_removed", { polite: true });

        fireEvent.click(secondRemove);
        expect(screen.getByRole("textbox")).toHaveFocus();
    });

    it("moves focus to the cancel button when an upload is retried", async () => {
        vi.mocked(uploadDocumentApi).mockRejectedValueOnce(new ApiError("unsupported", 415));
        render(<Harness />);

        dropFiles([new File(["x"], "Video.mp4", { type: "video/mp4" })]);
        const retry = await screen.findByRole("button", { name: "document_library.retry_upload" });
        expect(announce).toHaveBeenCalledWith("document_library.upload_failed_named", { alert: true });

        vi.mocked(uploadDocumentApi).mockReturnValue(new Promise(() => {}));
        retry.focus();
        fireEvent.click(retry);
        expect(await screen.findByText("document_library.chip_processing")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "document_library.cancel_upload" })).toHaveFocus();
    });

    it("explains that removing a used document only stops future reads", () => {
        render(<Harness initialData={[attached({ usedInChat: true })]} />);

        expect(screen.getByRole("button", { name: "document_library.chip_stop_using" })).toBeInTheDocument();
    });

    it("blocks sending while an upload is processed and attaches the document afterwards", async () => {
        let finishUpload: (document: DocumentMetadata) => void = () => {};
        vi.mocked(uploadDocumentApi).mockReturnValue(new Promise(resolve => (finishUpload = resolve)));
        render(<Harness />);

        dropFiles([new File(["hello"], "Bericht.txt", { type: "text/plain" })]);

        expect(await screen.findByText("document_library.chip_processing")).toBeInTheDocument();
        expect(sendButton()).toBeDisabled();
        await waitFor(() => expect(uploadDocumentApi).toHaveBeenCalledTimes(1));

        finishUpload({ ...libraryEntry({ id: "new", filename: "Bericht.txt" }), text_length: 5, preview: "hello", preview_kind: "initial_excerpt" });
        await waitFor(() => expect(sendButton()).toBeEnabled());
        expect(screen.getByText("Bericht.txt")).toBeInTheDocument();
        expect(announce).toHaveBeenCalledWith("document_library.announce_ready", { polite: true });
    });

    it("keeps focus in the composer when a focused upload completes", async () => {
        let finishUpload: (document: DocumentMetadata) => void = () => {};
        vi.mocked(uploadDocumentApi).mockReturnValue(new Promise(resolve => (finishUpload = resolve)));
        render(<Harness />);
        dropFiles([new File(["hello"], "Bericht.txt", { type: "text/plain" })]);
        await waitFor(() => expect(uploadDocumentApi).toHaveBeenCalledOnce());
        screen.getByRole("button", { name: "document_library.cancel_upload" }).focus();

        await act(async () =>
            finishUpload({ ...libraryEntry({ id: "new", filename: "Bericht.txt" }), text_length: 5, preview: "hello", preview_kind: "initial_excerpt" })
        );

        expect(screen.getByRole("textbox")).toHaveFocus();
    });

    it("keeps focus in the composer when a focused upload is replaced by a duplicate", async () => {
        let finishList: (documents: DocumentLibraryEntry[]) => void = () => {};
        vi.mocked(listDocumentsApi).mockReturnValue(new Promise(resolve => (finishList = resolve)));
        render(<Harness />);
        dropFiles([new File(["12345"], "Policy.txt", { type: "text/plain" })]);
        screen.getByRole("button", { name: "document_library.cancel_upload" }).focus();

        await act(async () => finishList([libraryEntry()]));
        expect(screen.getByRole("textbox")).toHaveFocus();
        expect(uploadDocumentApi).not.toHaveBeenCalled();
    });

    it("does not move focus if the user leaves a pending upload before it completes", async () => {
        let finishUpload: (document: DocumentMetadata) => void = () => {};
        vi.mocked(uploadDocumentApi).mockReturnValue(new Promise(resolve => (finishUpload = resolve)));
        render(<Harness />);
        dropFiles([new File(["hello"], "Bericht.txt", { type: "text/plain" })]);
        await waitFor(() => expect(uploadDocumentApi).toHaveBeenCalledOnce());
        screen.getByRole("button", { name: "document_library.cancel_upload" }).focus();
        const menu = screen.getByRole("button", { name: "document_library.menu_trigger" });
        menu.focus();

        await act(async () =>
            finishUpload({ ...libraryEntry({ id: "new", filename: "Bericht.txt" }), text_length: 5, preview: "hello", preview_kind: "initial_excerpt" })
        );
        expect(menu).toHaveFocus();
    });

    it("cancels an upload during duplicate checking without starting it or attaching a duplicate", async () => {
        let finishList: (documents: DocumentLibraryEntry[]) => void = () => {};
        vi.mocked(listDocumentsApi).mockReturnValue(new Promise(resolve => (finishList = resolve)));
        vi.mocked(uploadDocumentApi).mockReturnValue(new Promise(() => {}));
        render(<Harness />);

        dropFiles([new File(["12345"], "Policy.txt", { type: "text/plain" }), new File(["x"], "Other.txt")]);
        const firstChip = screen.getByText("Policy.txt").closest("li")!;
        fireEvent.click(within(firstChip).getByRole("button", { name: "document_library.cancel_upload" }));
        expect(screen.queryByText("Policy.txt")).not.toBeInTheDocument();
        expect(sendButton()).toBeDisabled();

        await act(async () => finishList([libraryEntry()]));
        expect(screen.queryByText("document_library.duplicate_title")).not.toBeInTheDocument();
        expect(vi.mocked(uploadDocumentApi).mock.calls.map(([file]) => file.name)).toEqual(["Other.txt"]);
    });

    it("cancels only the selected upload and ignores its late success", async () => {
        const finish: Record<string, (document: DocumentMetadata) => void> = {};
        const signals: Record<string, AbortSignal> = {};
        vi.mocked(uploadDocumentApi).mockImplementation(
            (file, signal) =>
                new Promise(resolve => {
                    signals[file.name] = signal!;
                    finish[file.name] = resolve;
                })
        );
        render(<Harness />);
        dropFiles([new File(["a"], "A.txt"), new File(["b"], "B.txt")]);
        await waitFor(() => expect(uploadDocumentApi).toHaveBeenCalledTimes(2));

        const cancelA = within(screen.getByText("A.txt").closest("li")!).getByRole("button", { name: "document_library.cancel_upload" });
        const cancelB = within(screen.getByText("B.txt").closest("li")!).getByRole("button", { name: "document_library.cancel_upload" });
        cancelA.focus();
        fireEvent.click(cancelA);
        expect(signals["A.txt"].aborted).toBe(true);
        expect(signals["B.txt"].aborted).toBe(false);
        expect(cancelB).toHaveFocus();
        expect(sendButton()).toBeDisabled();
        expect(announce).toHaveBeenCalledWith("document_library.announce_upload_cancelled", { polite: true });

        await act(async () =>
            finish["A.txt"]({ ...libraryEntry({ id: "a", filename: "A.txt" }), text_length: 1, preview: "a", preview_kind: "initial_excerpt" })
        );
        expect(screen.queryByText("A.txt")).not.toBeInTheDocument();
        expect(announce).not.toHaveBeenCalledWith("document_library.announce_ready", { polite: true });

        await act(async () =>
            finish["B.txt"]({ ...libraryEntry({ id: "b", filename: "B.txt" }), text_length: 1, preview: "b", preview_kind: "initial_excerpt" })
        );
        expect(screen.getByText("B.txt")).toBeInTheDocument();
        expect(sendButton()).toBeEnabled();
        expect(deleteDocumentApi).not.toHaveBeenCalled();
    });

    it("uses a fresh signal on retry and restores focus and sending when cancelled", async () => {
        vi.mocked(uploadDocumentApi)
            .mockRejectedValueOnce(new ApiError("unsupported", 415))
            .mockReturnValueOnce(new Promise(() => {}));
        render(<Harness />);
        dropFiles([new File(["x"], "Video.mp4")]);
        fireEvent.click(await screen.findByRole("button", { name: "document_library.retry_upload" }));
        await waitFor(() => expect(uploadDocumentApi).toHaveBeenCalledTimes(2));
        const firstSignal = vi.mocked(uploadDocumentApi).mock.calls[0][1];
        const retrySignal = vi.mocked(uploadDocumentApi).mock.calls[1][1];
        expect(retrySignal).not.toBe(firstSignal);

        const cancel = screen.getByRole("button", { name: "document_library.cancel_upload" });
        cancel.focus();
        fireEvent.click(cancel);
        expect(retrySignal?.aborted).toBe(true);
        expect(firstSignal?.aborted).toBe(false);
        expect(screen.getByRole("textbox")).toHaveFocus();
        expect(sendButton()).toBeEnabled();
    });

    it("does not report a late failure after cancellation", async () => {
        let failUpload: (error: Error) => void = () => {};
        vi.mocked(uploadDocumentApi).mockReturnValue(new Promise((_resolve, reject) => (failUpload = reject)));
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        render(<Harness />);
        dropFiles([new File(["x"], "Late.txt")]);
        await waitFor(() => expect(uploadDocumentApi).toHaveBeenCalledOnce());

        fireEvent.click(screen.getByRole("button", { name: "document_library.cancel_upload" }));
        await act(async () => failUpload(new Error("late failure")));
        expect(screen.queryByText("Late.txt")).not.toBeInTheDocument();
        expect(announce).not.toHaveBeenCalledWith("document_library.upload_failed_named", { alert: true });
        expect(log).not.toHaveBeenCalled();
        log.mockRestore();
    });

    it("keeps every result when several uploads finish at different times", async () => {
        const finish: Record<string, () => void> = {};
        vi.mocked(uploadDocumentApi).mockImplementation(
            file =>
                new Promise((resolve, reject) => {
                    finish[file.name] = () =>
                        file.name === "B.mp4"
                            ? reject(new ApiError("unsupported", 415))
                            : resolve({
                                  ...libraryEntry({ id: file.name, filename: file.name }),
                                  text_length: 1,
                                  preview: "x",
                                  preview_kind: "initial_excerpt"
                              });
                })
        );
        render(<Harness />);

        dropFiles(["A.txt", "B.mp4", "C.txt"].map(name => new File(["x"], name)));
        await waitFor(() => expect(uploadDocumentApi).toHaveBeenCalledTimes(3));

        finish["A.txt"]();
        finish["B.mp4"]();
        finish["C.txt"]();

        await waitFor(() => expect(screen.queryByText("document_library.chip_processing")).not.toBeInTheDocument());
        expect(screen.getByText("document_library.upload_error_unsupported")).toBeInTheDocument();
        expect(sendButton()).toBeEnabled();
    });

    it("shows a readable reason for a failed upload, keeps sending possible and retries on request", async () => {
        vi.mocked(uploadDocumentApi).mockRejectedValueOnce(new ApiError("Parser does not support the document format.", 415));
        render(<Harness />);

        dropFiles([new File(["x"], "Video.mp4", { type: "video/mp4" })]);

        expect(await screen.findByText("document_library.upload_error_unsupported")).toBeInTheDocument();
        expect(sendButton()).toBeEnabled();
        fireEvent.click(sendButton());
        expect(onSend).toHaveBeenCalledWith("Frage");

        vi.mocked(uploadDocumentApi).mockReturnValue(new Promise(() => {}));
        fireEvent.click(screen.getByRole("button", { name: "document_library.retry_upload" }));
        expect(await screen.findByText("document_library.chip_processing")).toBeInTheDocument();
        expect(uploadDocumentApi).toHaveBeenCalledTimes(2);
    });

    it("attaches the existing library document for a duplicate and uploads it only on request", async () => {
        vi.mocked(listDocumentsApi).mockResolvedValue([libraryEntry()]);
        vi.mocked(uploadDocumentApi).mockReturnValue(new Promise(() => {}));
        render(<Harness />);

        dropFiles([new File(["12345"], "Policy.txt", { type: "text/plain" })]);

        expect(await screen.findByText("document_library.duplicate_title")).toBeInTheDocument();
        expect(uploadDocumentApi).not.toHaveBeenCalled();
        expect(sendButton()).toBeEnabled();

        fireEvent.click(screen.getByRole("button", { name: "document_library.duplicate_upload_anyway" }));
        await waitFor(() => expect(uploadDocumentApi).toHaveBeenCalledTimes(1));
        expect(screen.queryByText("document_library.duplicate_title")).not.toBeInTheDocument();
    });

    it("keeps duplicates from earlier drops so uploading anyway covers all of them", async () => {
        vi.mocked(listDocumentsApi).mockResolvedValue([libraryEntry(), libraryEntry({ id: "library-2", filename: "Plan.txt" })]);
        vi.mocked(uploadDocumentApi).mockReturnValue(new Promise(() => {}));
        render(<Harness />);

        dropFiles([new File(["12345"], "Policy.txt", { type: "text/plain" })]);
        expect(await screen.findByText("document_library.duplicate_title")).toBeInTheDocument();
        dropFiles([new File(["12345"], "Plan.txt", { type: "text/plain" })]);
        await waitFor(() => expect(listDocumentsApi).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(screen.queryByText("document_library.chip_processing")).not.toBeInTheDocument());

        fireEvent.click(screen.getByRole("button", { name: "document_library.duplicate_upload_anyway" }));
        await waitFor(() => expect(uploadDocumentApi).toHaveBeenCalledTimes(2));
        expect(vi.mocked(uploadDocumentApi).mock.calls.map(([file]) => file.name)).toEqual(["Policy.txt", "Plan.txt"]);
    });

    it("drops the duplicate notice when the chat is switched", async () => {
        vi.mocked(listDocumentsApi).mockResolvedValue([libraryEntry()]);
        const { rerender } = render(<Harness conversationKey="chat:a" />);

        dropFiles([new File(["12345"], "Policy.txt", { type: "text/plain" })]);
        expect(await screen.findByText("document_library.duplicate_title")).toBeInTheDocument();

        rerender(<Harness conversationKey="chat:b" />);
        expect(screen.queryByText("document_library.duplicate_title")).not.toBeInTheDocument();
    });

    it("discards a duplicate check that finishes after the chat was switched", async () => {
        let finishList: (documents: DocumentLibraryEntry[]) => void = () => {};
        vi.mocked(listDocumentsApi).mockReturnValue(new Promise(resolve => (finishList = resolve)));
        const { rerender } = render(<Harness conversationKey="chat:a" />);

        dropFiles([new File(["12345"], "Policy.txt", { type: "text/plain" })]);
        await waitFor(() => expect(listDocumentsApi).toHaveBeenCalledTimes(1));
        rerender(<Harness conversationKey="chat:b" />);
        await act(async () => finishList([libraryEntry()]));

        expect(screen.queryByText("document_library.duplicate_title")).not.toBeInTheDocument();
        expect(uploadDocumentApi).not.toHaveBeenCalled();
    });

    it("shows a pending chip during classification lookup, ignores rapid duplicate drops, and clears it on cancel", async () => {
        const classifications: Classifications = {
            confidentiality: { levels: [{ id: "public", value: 0, title: "Public", supported: true }] },
            personal_data: { levels: [] }
        };
        let finishList: (documents: DocumentLibraryEntry[]) => void = () => {};
        vi.mocked(listDocumentsApi).mockReturnValue(new Promise(resolve => (finishList = resolve)));
        render(<Harness classifications={classifications} />);

        const file = new File(["hello"], "Report.txt", { type: "text/plain", lastModified: 100 });
        dropFiles([file]);
        dropFiles([new File(["hello"], "Report.txt", { type: "text/plain", lastModified: 100 })]);

        expect(screen.getAllByText("Report.txt")).toHaveLength(1);
        expect(screen.getByText("document_library.chip_processing")).toBeInTheDocument();
        expect(sendButton()).toBeDisabled();
        expect(listDocumentsApi).toHaveBeenCalledTimes(1);

        await act(async () => finishList([]));

        const dialog = await screen.findByRole("dialog");
        // Cancel closes the dialog, removes the pending chip, and allows dropping the same file again.
        fireEvent.click(within(dialog).getByRole("button", { name: "document_library.classification_cancel" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        expect(screen.queryByText("Report.txt")).not.toBeInTheDocument();
        expect(sendButton()).toBeEnabled();

        vi.mocked(listDocumentsApi).mockResolvedValueOnce([]);
        dropFiles([file]);
        expect(listDocumentsApi).toHaveBeenCalledTimes(2);
        expect(await screen.findByRole("dialog")).toBeInTheDocument();
    });

    it("replaces the pending chip in-place after classification upload completes", async () => {
        const classifications: Classifications = {
            confidentiality: { levels: [{ id: "public", value: 0, title: "Public", supported: true }] },
            personal_data: { levels: [] }
        };
        vi.mocked(uploadDocumentApi).mockResolvedValue(libraryEntry({ id: "doc-classified", filename: "Brief.txt" }) as DocumentMetadata);
        render(<Harness classifications={classifications} />);

        dropFiles([new File(["hello"], "Brief.txt", { type: "text/plain", lastModified: 200 })]);

        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByRole("radio", { name: "Public" }));
        fireEvent.click(within(dialog).getByRole("button", { name: "document_library.classification_upload" }));

        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        expect(screen.getAllByText("Brief.txt")).toHaveLength(1);
        expect(screen.queryByText("document_library.chip_processing")).not.toBeInTheDocument();
        expect(sendButton()).toBeEnabled();
    });
});
