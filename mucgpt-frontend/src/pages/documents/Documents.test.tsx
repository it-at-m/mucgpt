// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import {
    cancelDocumentReviewApi,
    confirmDocumentReviewApi,
    deleteDocumentApi,
    getDocumentReviewApi,
    listDocumentsApi,
    startDocumentReviewApi,
    submitDocumentReviewDecisionsApi,
    uploadDocumentApi
} from "../../api/documents-client";
import { ApiError } from "../../api/fetch-utils";
import type { DocumentLibraryEntry, DocumentMetadata } from "../../api/models";
import { preserveAcceptedDecisions } from "../../components/ChatDocuments/useDocumentReview";
import { DEFAULT_APP_CONFIG } from "../../constants";
import { ConfigContext } from "../../context/ConfigContext";
import Documents from "./Documents";

vi.mock("react-i18next", () => {
    const t = (key: string) => key;
    return { useTranslation: () => ({ t, i18n: { language: "DE", resolvedLanguage: "DE" } }) };
});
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
    getDocumentReviewApi: vi.fn(),
    submitDocumentReviewDecisionsApi: vi.fn(),
    confirmDocumentReviewApi: vi.fn(),
    cancelDocumentReviewApi: vi.fn()
}));

const entry = (overrides: Partial<DocumentLibraryEntry> = {}): DocumentLibraryEntry => ({
    id: "ready",
    filename: "Policy.txt",
    mime_type: "text/plain",
    original_size: 5,
    text_length: 5,
    preview: "text",
    preview_kind: "initial_excerpt",
    path: "/documents/ready.txt",
    created_at: "2026-11-02",
    guardrails: { sensitive_content: { findings: [], occurrences: [], confirmed_at: null } },
    status: "ready",
    ...overrides
});

const renderPage = () =>
    render(
        <ConfigContext.Provider value={{ ...DEFAULT_APP_CONFIG, document_processing_enabled: true }}>
            <MemoryRouter>
                <Documents />
            </MemoryRouter>
        </ConfigContext.Provider>
    );

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.mocked(startDocumentReviewApi).mockResolvedValue(reviewSnapshot());
    vi.mocked(getDocumentReviewApi).mockResolvedValue(reviewSnapshot());
    vi.mocked(cancelDocumentReviewApi).mockResolvedValue(undefined);
    vi.mocked(confirmDocumentReviewApi).mockResolvedValue({
        ...entry({ id: "Flagged.txt", filename: "Flagged.txt" }),
        text_length: 14,
        preview: "Phone 555-1234",
        preview_kind: "initial_excerpt"
    });
    vi.mocked(submitDocumentReviewDecisionsApi).mockImplementation(async (_id, revision) => ({ ...reviewSnapshot(), revision }));
});

const reviewSnapshot = () => ({
    id: "Flagged.txt",
    filename: "Flagged.txt",
    original_text: "Phone 555-1234",
    text: "Phone 555-1234",
    occurrences: [
        {
            category: "phone" as const,
            kind: "pii" as const,
            confidence: "likely" as const,
            start: 6,
            end: 14,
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

it("preserves only explicitly accepted matching findings after a redacted rescan", () => {
    const values = Array.from({ length: 20 }, (_, index) => `555-${String(1000 + index)}`);
    const text = values.map(value => `Phone ${value}`).join("\n");
    const occurrences = values.map(value => {
        const start = text.indexOf(value);
        return { ...reviewSnapshot().occurrences[0], start, end: start + value.length };
    });
    const previous = { ...reviewSnapshot(), text, occurrences };
    const acceptedIndices = new Set([15, 16, 17, 18, 19]);
    const decisions = values.reduce<Record<number, "accept" | "redact">>((result, _, index) => {
        result[index] = acceptedIndices.has(index) ? "accept" : "redact";
        return result;
    }, {});
    const redactedText = values.map((value, index) => `Phone ${acceptedIndices.has(index) ? value : "[REDACTED: PHONE]"}`).join("\n");
    const remainingOccurrences = values
        .filter((_, index) => acceptedIndices.has(index))
        .map(value => {
            const start = redactedText.indexOf(value);
            return { ...reviewSnapshot().occurrences[0], start, end: start + value.length };
        });
    const newValue = "a@example.com";
    const nextText = `${redactedText}\nEmail ${newValue}`;
    const newValueStart = nextText.indexOf(newValue);
    const next = {
        ...previous,
        text: nextText,
        occurrences: [
            ...remainingOccurrences,
            {
                ...reviewSnapshot().occurrences[0],
                category: "email" as const,
                start: newValueStart,
                end: newValueStart + newValue.length
            }
        ],
        revision: "r2-test",
        redacted: true
    };

    expect(preserveAcceptedDecisions(previous, next, decisions)).toEqual({ 0: "accept", 1: "accept", 2: "accept", 3: "accept", 4: "accept" });
});

it("preserves accepted findings when an older backend returns generic redaction markers", () => {
    const text = "11112222abc3333";
    const occurrences = [
        { ...reviewSnapshot().occurrences[0], start: 0, end: 4 },
        { ...reviewSnapshot().occurrences[0], start: 4, end: 8 },
        { ...reviewSnapshot().occurrences[0], category: "email" as const, start: 11, end: 15 }
    ];
    const previous = { ...reviewSnapshot(), text, occurrences };
    const nextText = "[REDACTED]abc3333";
    const nextStart = nextText.indexOf("3333");
    const next = {
        ...previous,
        text: nextText,
        occurrences: [{ ...occurrences[2], start: nextStart, end: nextStart + 4 }],
        revision: "legacy-revision"
    };

    expect(preserveAcceptedDecisions(previous, next, { 0: "redact", 1: "redact", 2: "accept" })).toEqual({ 0: "accept" });
});

it("matches combined typed markers for overlapping selected and accepted findings", () => {
    const text = "overlapping-value then 555-1234";
    const firstValueEnd = "overlapping-value".length;
    const laterStart = text.indexOf("555-1234");
    const occurrences = [
        { ...reviewSnapshot().occurrences[0], category: "email" as const, start: 0, end: firstValueEnd },
        { ...reviewSnapshot().occurrences[0], start: 5, end: firstValueEnd },
        { ...reviewSnapshot().occurrences[0], start: laterStart, end: laterStart + 8 }
    ];
    const previous = { ...reviewSnapshot(), text, occurrences };
    const marker = "[REDACTED: EMAIL, PHONE]";
    const nextText = `${marker}${text.slice(firstValueEnd)}`;
    const nextStart = nextText.indexOf("555-1234");
    const next = {
        ...previous,
        text: nextText,
        occurrences: [{ ...occurrences[2], start: nextStart, end: nextStart + 8 }],
        revision: "combined-marker-revision"
    };

    expect(preserveAcceptedDecisions(previous, next, { 0: "redact", 1: "accept", 2: "accept" })).toEqual({ 0: "accept" });
});

it("preserves accepted occurrences using code-point offsets after emoji", () => {
    const text = "🙂 Phone 555-1234";
    const characters = Array.from(text);
    const start = characters.indexOf("5");
    const occurrence = { ...reviewSnapshot().occurrences[0], start, end: start + 8 };
    const previous = { ...reviewSnapshot(), text, occurrences: [occurrence] };
    const next = { ...previous, occurrences: [{ ...occurrence }] };

    expect(preserveAcceptedDecisions(previous, next, { 0: "accept" })).toEqual({ 0: "accept" });
});

it("allows deleting stale processing documents so a crash cannot block the quota", async () => {
    // Only the backend can tell an abandoned upload from a running one (409 while it
    // may still run), so the delete button must stay available for processing rows.
    vi.mocked(listDocumentsApi).mockResolvedValue([entry({ id: "stuck", status: "processing" })]);
    renderPage();

    expect(await screen.findByRole("button", { name: "document_library.delete" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "document_library.new_chat_aria" })).not.toBeInTheDocument();
});

it("deletes a document only after the confirmation", async () => {
    const user = userEvent.setup();
    vi.mocked(listDocumentsApi).mockResolvedValue([entry()]);
    vi.mocked(deleteDocumentApi).mockResolvedValue();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "document_library.more_actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "common.delete" }));
    expect(screen.getByText("document_library.delete_confirm_message")).toBeInTheDocument();
    expect(deleteDocumentApi).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "common.delete", hidden: true }));
    await waitFor(() => expect(deleteDocumentApi).toHaveBeenCalledWith("ready"));
});

it.each([
    [409, "document_library.delete_error_busy"],
    [429, "document_library.upload_error_busy"],
    [500, "document_library.error"]
])("explains why a processing document could not be deleted (%i)", async (status, message) => {
    const user = userEvent.setup();
    vi.mocked(listDocumentsApi).mockResolvedValue([entry({ id: "stuck", status: "processing" })]);
    vi.mocked(deleteDocumentApi).mockRejectedValue(new ApiError("Document is busy. Retry deletion.", status));
    renderPage();

    await user.click(await screen.findByRole("button", { name: "document_library.delete" }));
    fireEvent.click(screen.getByRole("button", { name: "common.delete", hidden: true }));

    expect(await screen.findByText(message)).toBeInTheDocument();
});

it("explains that a review cannot be opened while the service is busy", async () => {
    const user = userEvent.setup();
    vi.mocked(listDocumentsApi).mockResolvedValue([entry({ status: "pending_review" })]);
    vi.mocked(startDocumentReviewApi).mockRejectedValueOnce(new ApiError("Document processing is currently busy.", 429));
    renderPage();

    await user.click(await screen.findByRole("button", { name: "document_library.resume_review" }));

    expect(await screen.findByText("document_library.upload_error_busy")).toBeInTheDocument();
    expect(screen.queryByText("document_library.review_error")).not.toBeInTheDocument();
});

it("offers the upload as the next step when the library is empty", async () => {
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
    renderPage();

    expect(await screen.findByText("document_library.empty_title")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "document_library.upload" })).toHaveLength(1);
    expect(screen.queryByText("document_library.empty_browser_hint")).not.toBeInTheDocument();
});

it("points to browser documents when the library is still empty", async () => {
    localStorage.setItem(
        "MUCGPT_PARSED_DOCUMENTS_V1",
        JSON.stringify([
            {
                id: "old",
                name: "Alt.pdf",
                content: "text",
                size: 4,
                mimeType: "application/pdf",
                lastModified: 0,
                fileSignature: "old",
                parsedAt: "2026-09-14"
            }
        ])
    );
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
    renderPage();

    expect(await screen.findByText("document_library.empty_browser_hint")).toBeInTheDocument();
});

it("keeps every finished upload when list reloads resolve out of order", async () => {
    const first = entry({ id: "a", filename: "A.txt" });
    const second = entry({ id: "b", filename: "B.txt" });
    let resolveStaleList: (documents: DocumentLibraryEntry[]) => void = () => {};
    vi.mocked(listDocumentsApi)
        .mockResolvedValueOnce([])
        .mockReturnValueOnce(new Promise(resolve => (resolveStaleList = resolve)))
        .mockResolvedValueOnce([first, second]);
    const uploaded = (document: DocumentLibraryEntry): DocumentMetadata => ({
        ...document,
        text_length: document.text_length ?? 0,
        preview: document.preview ?? "",
        preview_kind: document.preview_kind ?? "initial_excerpt"
    });
    let finishFirstUpload: () => void = () => {};
    vi.mocked(uploadDocumentApi)
        .mockReturnValueOnce(new Promise(resolve => (finishFirstUpload = () => resolve(uploaded(first)))))
        .mockResolvedValueOnce(uploaded(second));
    renderPage();
    await screen.findByText("document_library.empty_title");

    fireEvent.change(screen.getByLabelText("document_library.upload", { selector: "input" }), {
        target: { files: [new File(["a"], "A.txt"), new File(["b"], "B.txt")] }
    });
    await waitFor(() => expect(listDocumentsApi).toHaveBeenCalledTimes(2));
    finishFirstUpload();
    await waitFor(() => expect(listDocumentsApi).toHaveBeenCalledTimes(3));
    await screen.findByText("B.txt");

    resolveStaleList([first]);
    await waitFor(() => expect(screen.queryByText("document_library.loading")).not.toBeInTheDocument());
    expect(screen.getByText("A.txt")).toBeInTheDocument();
    expect(screen.getAllByText("B.txt").length).toBeGreaterThan(0);
});

it("keeps a flagged upload pending when review is deferred", async () => {
    const user = userEvent.setup();
    const filename = "Flagged.txt";
    vi.mocked(listDocumentsApi)
        .mockResolvedValueOnce([])
        .mockResolvedValue([
            entry({
                id: filename,
                filename,
                status: "pending_review",
                text_length: null,
                preview: null,
                preview_kind: null
            })
        ]);
    vi.mocked(uploadDocumentApi).mockResolvedValue({ id: "Flagged.txt", filename: "Flagged.txt", status: "pending_review" });
    vi.mocked(startDocumentReviewApi).mockResolvedValue(reviewSnapshot());
    renderPage();
    await screen.findByText("document_library.empty_title");
    const start = () => {
        fireEvent.change(screen.getByLabelText("document_library.upload", { selector: "input" }), { target: { files: [new File(["text"], filename)] } });
    };
    start();
    await waitFor(() => expect(startDocumentReviewApi).toHaveBeenCalled());
    const reviewDialog = await screen.findByRole("dialog", { name: "document_library.review_title" });
    const backdrop = document.getElementById("document-review-backdrop");
    expect(backdrop).toBeInTheDocument();
    fireEvent.click(backdrop!);
    await user.keyboard("{Escape}");
    expect(reviewDialog).toBeInTheDocument();
    expect(cancelDocumentReviewApi).not.toHaveBeenCalled();
    await user.click(within(reviewDialog).getByRole("button", { name: "document_library.review_later", hidden: true }));
    await waitFor(() => expect(screen.queryByRole("dialog", { hidden: true })).not.toBeInTheDocument());
    expect(cancelDocumentReviewApi).not.toHaveBeenCalled();
    expect(confirmDocumentReviewApi).not.toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "document_library.resume_review" })).toBeInTheDocument();
    expect(screen.queryByText("Phone 555-1234")).not.toBeInTheDocument();
});

it("publishes a pending upload only after its owner confirms review", async () => {
    const user = userEvent.setup();
    const filename = "Flagged.txt";
    const saved: DocumentLibraryEntry[] = [];
    vi.mocked(listDocumentsApi).mockImplementation(async () => [...saved]);
    vi.mocked(uploadDocumentApi).mockResolvedValue({ id: filename, filename, status: "pending_review" });
    vi.mocked(startDocumentReviewApi).mockResolvedValue(reviewSnapshot());
    const published = entry({
        id: filename,
        filename,
        guardrails: {
            sensitive_content: {
                findings: reviewSnapshot().findings,
                occurrences: reviewSnapshot().occurrences,
                confirmed_at: new Date().toISOString(),
                redacted: false
            }
        }
    });
    vi.mocked(confirmDocumentReviewApi).mockImplementation(async () => {
        saved.push(published);
        return { ...published, text_length: 14, preview: "Phone 555-1234", preview_kind: "initial_excerpt" } as DocumentMetadata;
    });
    vi.mocked(submitDocumentReviewDecisionsApi).mockResolvedValue({ ...reviewSnapshot(), revision: "r2-test" });
    renderPage();
    await screen.findByText("document_library.empty_title");
    fireEvent.change(screen.getByLabelText("document_library.upload", { selector: "input" }), {
        target: { files: [new File(["text"], filename)] }
    });

    const reviewDialog = await screen.findByRole("dialog", { name: "document_library.review_title" });
    expect(within(reviewDialog).getByRole("button", { name: "document_library.review_confirm" })).toBeDisabled();
    await user.click(within(reviewDialog).getByRole("button", { name: "document_library.review_accept_short" }));
    expect(saved).toHaveLength(0);
    await user.click(within(reviewDialog).getByRole("button", { name: "document_library.review_confirm" }));

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(confirmDocumentReviewApi).toHaveBeenCalledWith(filename, "r2-test");
});

it("shows finding progress and navigates between findings", async () => {
    const user = userEvent.setup();
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
    vi.mocked(uploadDocumentApi).mockResolvedValue({ id: "Flagged.txt", filename: "Flagged.txt", status: "pending_review" });
    const text = "Phone 555-1234 and email a@example.com.";
    const baseOccurrence = reviewSnapshot().occurrences[0];
    vi.mocked(startDocumentReviewApi).mockResolvedValue({
        ...reviewSnapshot(),
        text,
        occurrences: [
            { ...baseOccurrence, start: text.indexOf("555-1234"), end: text.indexOf("555-1234") + "555-1234".length },
            {
                ...baseOccurrence,
                category: "email",
                start: text.indexOf("a@example.com"),
                end: text.indexOf("a@example.com") + "a@example.com".length
            }
        ]
    });
    renderPage();
    await screen.findByText("document_library.empty_title");

    fireEvent.change(screen.getByLabelText("document_library.upload", { selector: "input" }), {
        target: { files: [new File([text], "Flagged.txt")] }
    });

    const reviewDialog = await screen.findByRole("dialog", { name: "document_library.review_title" });
    expect(within(reviewDialog).getByText("document_library.review_findings_progress")).toBeInTheDocument();
    const firstFinding = reviewDialog.querySelector<HTMLElement>('[data-finding-index="0"] button')!;
    const secondFinding = reviewDialog.querySelector<HTMLElement>('[data-finding-index="1"] button')!;
    expect(firstFinding).not.toHaveAttribute("aria-current");
    expect(secondFinding).not.toHaveAttribute("aria-current");

    await user.click(within(reviewDialog).getByRole("button", { name: "document_library.review_next_unreviewed", hidden: true }));
    expect(firstFinding).toHaveAttribute("aria-current", "location");

    await user.click(within(reviewDialog).getByRole("button", { name: "document_library.review_next_unreviewed", hidden: true }));
    expect(secondFinding).toHaveAttribute("aria-current", "location");

    await user.click(within(reviewDialog).getByRole("button", { name: "document_library.review_next_unreviewed", hidden: true }));
    expect(firstFinding).toHaveAttribute("aria-current", "location");
});

it("enables release only after all findings are decided and allows switching decisions", async () => {
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
    vi.mocked(uploadDocumentApi).mockResolvedValue({ id: "Flagged.txt", filename: "Flagged.txt", status: "pending_review" });
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("document_library.empty_title");
    fireEvent.change(screen.getByLabelText("document_library.upload", { selector: "input" }), {
        target: { files: [new File(["text"], "Flagged.txt")] }
    });

    const reviewDialog = await screen.findByRole("dialog", { name: "document_library.review_title" });
    const confirmBtn = within(reviewDialog).getByRole("button", { name: "document_library.review_confirm" });
    expect(confirmBtn).toBeDisabled();

    await user.click(within(reviewDialog).getByRole("button", { name: "document_library.review_redact_short" }));
    expect(within(reviewDialog).getByRole("button", { name: "document_library.review_redact_short" })).toHaveAttribute("aria-pressed", "true");
    expect(confirmBtn).toBeEnabled();

    await user.click(within(reviewDialog).getByRole("button", { name: "document_library.review_accept_short" }));
    expect(within(reviewDialog).getByRole("button", { name: "document_library.review_accept_short" })).toHaveAttribute("aria-pressed", "true");
    expect(confirmBtn).toBeEnabled();
});

it("lets the user reload the current review after a save error", async () => {
    const user = userEvent.setup();
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
    vi.mocked(uploadDocumentApi).mockResolvedValue({ id: "Flagged.txt", filename: "Flagged.txt", status: "pending_review" });
    vi.mocked(submitDocumentReviewDecisionsApi).mockRejectedValueOnce(new Error("conflict"));
    renderPage();
    await screen.findByText("document_library.empty_title");
    fireEvent.change(screen.getByLabelText("document_library.upload", { selector: "input" }), {
        target: { files: [new File(["text"], "Flagged.txt")] }
    });

    const reviewDialog = await screen.findByRole("dialog", { name: "document_library.review_title" });
    await user.click(within(reviewDialog).getByRole("button", { name: "document_library.review_accept_short" }));
    await user.click(within(reviewDialog).getByRole("button", { name: "document_library.review_confirm" }));
    await user.click(await within(reviewDialog).findByRole("button", { name: "document_library.review_reload" }));

    await waitFor(() => expect(getDocumentReviewApi).toHaveBeenCalledWith("Flagged.txt"));
    expect(screen.queryByText("document_library.review_error")).not.toBeInTheDocument();
});

it("retries staged upload review without uploading the document again", async () => {
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
    vi.mocked(uploadDocumentApi).mockResolvedValue({ id: "pending-document", filename: "Flagged.txt", status: "pending_review" });
    vi.mocked(startDocumentReviewApi).mockRejectedValueOnce(new Error("temporary review failure")).mockResolvedValue(reviewSnapshot());
    renderPage();
    await screen.findByText("document_library.empty_title");
    fireEvent.change(screen.getByLabelText("document_library.upload", { selector: "input" }), {
        target: { files: [new File(["text"], "Flagged.txt")] }
    });

    fireEvent.click(await screen.findByRole("button", { name: "document_library.retry_upload" }));

    await screen.findByRole("dialog");
    expect(uploadDocumentApi).toHaveBeenCalledTimes(1);
    expect(startDocumentReviewApi).toHaveBeenNthCalledWith(1, "pending-document");
    expect(startDocumentReviewApi).toHaveBeenNthCalledWith(2, "pending-document");
});

it("clears a previous action error when retrying a library review", async () => {
    vi.mocked(listDocumentsApi).mockResolvedValue([entry()]);
    vi.mocked(startDocumentReviewApi).mockRejectedValueOnce(new Error("temporary failure")).mockResolvedValue(reviewSnapshot());
    renderPage();
    await screen.findByText("Policy.txt");

    fireEvent.click(screen.getByRole("button", { name: "document_library.more_actions" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "document_library.review_and_edit" }));
    await screen.findByText("document_library.review_error");
    await waitFor(() => expect(screen.getByRole("button", { name: "document_library.more_actions" })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: "document_library.more_actions" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "document_library.review_and_edit" }));
    await screen.findByRole("dialog");

    expect(screen.queryByText("document_library.review_error")).not.toBeInTheDocument();
});

it("cancels only the selected upload and ignores its late result", async () => {
    const completed = entry({ id: "b", filename: "B.txt" });
    vi.mocked(listDocumentsApi).mockResolvedValueOnce([]).mockResolvedValueOnce([completed]);
    const finish: Record<string, (document: DocumentMetadata) => void> = {};
    const signals: Record<string, AbortSignal> = {};
    vi.mocked(uploadDocumentApi).mockImplementation(
        (file, signal) =>
            new Promise(resolve => {
                signals[file.name] = signal!;
                finish[file.name] = resolve;
            })
    );
    renderPage();
    await screen.findByText("document_library.empty_title");
    fireEvent.change(screen.getByLabelText("document_library.upload", { selector: "input" }), {
        target: { files: [new File(["a"], "A.txt"), new File(["b"], "B.txt")] }
    });
    const firstRow = screen.getByText("A.txt").closest("li")!;
    const cancel = within(firstRow).getByRole("button", { name: "document_library.cancel_upload" });
    cancel.focus();
    fireEvent.click(cancel);

    expect(signals["A.txt"].aborted).toBe(true);
    expect(signals["B.txt"].aborted).toBe(false);
    expect(screen.queryByText("A.txt")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "document_library.upload" })).toHaveFocus();
    expect(announce).toHaveBeenCalledWith("document_library.announce_upload_cancelled", { polite: true });

    await act(async () => finish["A.txt"](entry({ id: "a", filename: "A.txt" }) as DocumentMetadata));
    expect(listDocumentsApi).toHaveBeenCalledOnce();
    expect(screen.queryByText("A.txt")).not.toBeInTheDocument();
    await act(async () => finish["B.txt"](completed as DocumentMetadata));
    await waitFor(() => expect(screen.queryByRole("button", { name: "document_library.cancel_upload" })).not.toBeInTheDocument());
    expect(screen.getByText("B.txt")).toBeInTheDocument();
    expect(deleteDocumentApi).not.toHaveBeenCalled();
});

it("returns focus to the empty-state upload button when the last upload is cancelled", async () => {
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
    vi.mocked(uploadDocumentApi).mockReturnValue(new Promise(() => {}));
    renderPage();
    await screen.findByText("document_library.empty_title");
    fireEvent.change(screen.getByLabelText("document_library.upload", { selector: "input" }), {
        target: { files: [new File(["a"], "A.txt")] }
    });
    const cancel = screen.getByRole("button", { name: "document_library.cancel_upload" });
    cancel.focus();
    fireEvent.click(cancel);

    expect(screen.getByText("document_library.empty_title")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "document_library.upload" })).toHaveFocus();
});

it("does not offer cancellation after upload succeeds while the list is reloading", async () => {
    let finishList: (documents: DocumentLibraryEntry[]) => void = () => {};
    let finishUpload: (document: DocumentMetadata) => void = () => {};
    vi.mocked(listDocumentsApi)
        .mockResolvedValueOnce([])
        .mockReturnValueOnce(new Promise(resolve => (finishList = resolve)));
    const document = entry({ id: "a", filename: "A.txt" });
    vi.mocked(uploadDocumentApi).mockReturnValue(new Promise(resolve => (finishUpload = resolve)));
    renderPage();
    await screen.findByText("document_library.empty_title");
    fireEvent.change(screen.getByLabelText("document_library.upload", { selector: "input" }), {
        target: { files: [new File(["a"], "A.txt")] }
    });

    screen.getByRole("button", { name: "document_library.cancel_upload" }).focus();
    await act(async () => finishUpload(document as DocumentMetadata));
    await waitFor(() => expect(listDocumentsApi).toHaveBeenCalledTimes(2));
    expect(screen.getByText("A.txt")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "document_library.cancel_upload" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "document_library.upload" })).toHaveFocus();
    await act(async () => finishList([document]));
    expect(screen.getByText("A.txt")).toBeInTheDocument();
});

it("moves focus to the page heading if uploading remains disabled", async () => {
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
    vi.mocked(uploadDocumentApi).mockReturnValue(new Promise(() => {}));
    renderPage();
    await screen.findByText("document_library.empty_title");
    fireEvent.change(screen.getByLabelText("document_library.upload", { selector: "input" }), {
        target: { files: Array.from({ length: 11 }, (_, index) => new File(["a"], `${index}.txt`)) }
    });
    const firstRow = screen.getByText("0.txt").closest("li")!;
    const cancel = within(firstRow).getByRole("button", { name: "document_library.cancel_upload" });
    cancel.focus();
    fireEvent.click(cancel);

    expect(screen.getByRole("button", { name: "document_library.upload" })).toBeDisabled();
    expect(screen.getByRole("heading", { name: "document_library.page_title" })).toHaveFocus();
});

it("uses a fresh signal on retry and ignores a late cancellation failure", async () => {
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
    let failRetry: (error: Error) => void = () => {};
    vi.mocked(uploadDocumentApi)
        .mockRejectedValueOnce(new ApiError("unsupported", 415))
        .mockReturnValueOnce(new Promise((_resolve, reject) => (failRetry = reject)));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    renderPage();
    await screen.findByText("document_library.empty_title");
    fireEvent.change(screen.getByLabelText("document_library.upload", { selector: "input" }), {
        target: { files: [new File(["a"], "A.txt")] }
    });
    const retry = await screen.findByRole("button", { name: "document_library.retry_upload" });
    retry.focus();
    fireEvent.click(retry);
    const firstSignal = vi.mocked(uploadDocumentApi).mock.calls[0][1];
    const retrySignal = vi.mocked(uploadDocumentApi).mock.calls[1][1];
    expect(retrySignal).not.toBe(firstSignal);
    expect(screen.getByRole("button", { name: "document_library.upload" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "document_library.cancel_upload" }));
    expect(retrySignal?.aborted).toBe(true);
    expect(firstSignal?.aborted).toBe(false);
    log.mockClear();
    await act(async () => failRetry(new Error("late failure")));
    expect(log).not.toHaveBeenCalled();
    expect(screen.queryByText("A.txt")).not.toBeInTheDocument();
    log.mockRestore();
});

it("queues pending document reviews and advances when one is deferred", async () => {
    const user = userEvent.setup();
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
    vi.mocked(uploadDocumentApi).mockImplementation(async file => ({ id: file.name, filename: file.name, status: "pending_review" }));
    vi.mocked(startDocumentReviewApi).mockImplementation(async id => ({ ...reviewSnapshot(), id, filename: id }));
    renderPage();
    await screen.findByText("document_library.empty_title");
    fireEvent.change(screen.getByLabelText("document_library.upload", { selector: "input" }), {
        target: { files: [new File(["a"], "A.txt"), new File(["b"], "B.txt")] }
    });

    const firstDialog = await screen.findByRole("dialog");
    expect(startDocumentReviewApi).toHaveBeenCalledWith("A.txt");
    await user.click(within(firstDialog).getByRole("button", { name: "document_library.review_later", hidden: true }));

    await waitFor(() => expect(startDocumentReviewApi).toHaveBeenCalledWith("B.txt"));
    const secondDialog = screen.getAllByRole("dialog", { hidden: true }).at(-1)!;
    expect(screen.getByRole("button", { name: "document_library.upload", hidden: true })).not.toHaveFocus();

    await user.click(within(secondDialog).getByRole("button", { name: "document_library.review_later", hidden: true }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(cancelDocumentReviewApi).not.toHaveBeenCalled();
});

it("keeps focus on the upload row's remove button after an ordinary failure", async () => {
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
    let failUpload: (error: Error) => void = () => {};
    vi.mocked(uploadDocumentApi).mockReturnValue(new Promise((_resolve, reject) => (failUpload = reject)));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    renderPage();
    await screen.findByText("document_library.empty_title");
    fireEvent.change(screen.getByLabelText("document_library.upload", { selector: "input" }), {
        target: { files: [new File(["a"], "A.txt")] }
    });

    const cancel = await screen.findByRole("button", { name: "document_library.cancel_upload" });
    cancel.focus();
    await act(async () => failUpload(new ApiError("Upload failed", 500)));

    const row = screen.getByText("A.txt").closest("li")!;
    expect(within(row).getByRole("button", { name: "document_library.remove" })).toHaveFocus();
    log.mockRestore();
});

it("does not move focus when retrying or removing an upload from outside its row", async () => {
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
    let failUpload: (error: Error) => void = () => {};
    let finishRetry: () => void = () => {};
    vi.mocked(uploadDocumentApi)
        .mockReturnValueOnce(new Promise((_resolve, reject) => (failUpload = reject)))
        .mockReturnValueOnce(new Promise(resolve => (finishRetry = () => resolve(entry({ id: "a", filename: "A.txt" }) as DocumentMetadata))));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    renderPage();
    await screen.findByText("document_library.empty_title");
    fireEvent.change(screen.getByLabelText("document_library.upload", { selector: "input" }), {
        target: { files: [new File(["a"], "A.txt")] }
    });
    await act(async () => failUpload(new ApiError("Upload failed", 500)));

    const heading = screen.getByRole("heading", { name: "document_library.page_title" });
    heading.focus();
    fireEvent.click(screen.getByRole("button", { name: "document_library.retry_upload" }));
    expect(heading).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "document_library.cancel_upload" }));
    expect(heading).toHaveFocus();
    await act(async () => finishRetry());
    log.mockRestore();
});

it("keeps a deferred legacy document and resumes its pending upload without duplicating it", async () => {
    const user = userEvent.setup();
    const key = "MUCGPT_PARSED_DOCUMENTS_V1";
    const legacy = {
        id: "old",
        name: "Flagged.txt",
        content: "text",
        size: 4,
        mimeType: "text/plain",
        lastModified: 0,
        fileSignature: "old",
        parsedAt: "2026-09-14"
    };
    localStorage.setItem(key, JSON.stringify([legacy]));
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
    vi.mocked(uploadDocumentApi).mockResolvedValue({ id: "Flagged.txt", filename: "Flagged.txt", status: "pending_review" });
    vi.mocked(startDocumentReviewApi).mockResolvedValue(reviewSnapshot());
    const page = renderPage();

    await user.click(await screen.findByRole("button", { name: "document_library.legacy_migrate_aria" }));
    const reviewDialog = await screen.findByRole("dialog", { name: "document_library.review_title" });
    await user.click(within(reviewDialog).getByRole("button", { name: "document_library.review_later" }));

    await waitFor(() => {
        const [stored] = JSON.parse(localStorage.getItem(key) ?? "[]");
        expect(stored).toMatchObject({ id: "old", pendingReviewDocumentId: "Flagged.txt" });
    });

    page.unmount();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "document_library.legacy_migrate_aria" }));
    const resumedReviewDialog = await screen.findByRole("dialog", { name: "document_library.review_title" });
    await user.click(within(resumedReviewDialog).getByRole("button", { name: "document_library.review_accept_short" }));
    await user.click(within(resumedReviewDialog).getByRole("button", { name: "document_library.review_confirm" }));

    await waitFor(() => expect(JSON.parse(localStorage.getItem(key) ?? "[]")).toEqual([]));
    expect(uploadDocumentApi).toHaveBeenCalledOnce();
    expect(startDocumentReviewApi).toHaveBeenNthCalledWith(1, "Flagged.txt");
    expect(startDocumentReviewApi).toHaveBeenNthCalledWith(2, "Flagged.txt");
    expect(confirmDocumentReviewApi).toHaveBeenCalledOnce();
});

it("opens the upload classification dialog when migrating a legacy document with classifications configured", async () => {
    const user = userEvent.setup();
    const key = "MUCGPT_PARSED_DOCUMENTS_V1";
    localStorage.setItem(
        key,
        JSON.stringify([
            {
                id: "old",
                name: "Alt.txt",
                content: "text",
                size: 4,
                mimeType: "text/plain",
                lastModified: 0,
                fileSignature: "old",
                parsedAt: "2026-09-14"
            }
        ])
    );
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
    vi.mocked(uploadDocumentApi).mockResolvedValue({
        ...entry({ id: "migrated", filename: "Alt.txt" }),
        text_length: 4,
        preview: "text",
        preview_kind: "initial_excerpt"
    });
    render(
        <ConfigContext.Provider
            value={{
                ...DEFAULT_APP_CONFIG,
                document_processing_enabled: true,
                classifications: {
                    confidentiality: {
                        levels: [{ id: "internal", value: 1, title: "Intern", supported: true }]
                    },
                    personal_data: { levels: [] }
                }
            }}
        >
            <MemoryRouter>
                <Documents />
            </MemoryRouter>
        </ConfigContext.Provider>
    );

    await user.click(await screen.findByRole("button", { name: "document_library.legacy_migrate_aria" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Alt.txt")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("radio", { name: /^Intern/ }));
    await user.click(within(dialog).getByRole("button", { name: "document_library.classification_upload" }));

    await waitFor(() =>
        expect(uploadDocumentApi).toHaveBeenCalledWith(expect.any(File), expect.any(AbortSignal), {
            source_confidentiality_level_id: "internal"
        })
    );
});

it("clears persisted pendingReviewDocumentId after server cancellation of a legacy migration", async () => {
    const user = userEvent.setup();
    const key = "MUCGPT_PARSED_DOCUMENTS_V1";
    localStorage.setItem(
        key,
        JSON.stringify([
            {
                id: "old-cancel",
                name: "CancelMe.txt",
                content: "text",
                size: 4,
                mimeType: "text/plain",
                lastModified: 0,
                fileSignature: "old-cancel",
                parsedAt: "2026-09-14"
            }
        ])
    );
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
    vi.mocked(uploadDocumentApi).mockResolvedValue({ id: "staged-cancel-id", filename: "CancelMe.txt", status: "pending_review" });
    let resolveStartReview!: (value: Awaited<ReturnType<typeof startDocumentReviewApi>>) => void;
    vi.mocked(startDocumentReviewApi).mockReturnValueOnce(new Promise(resolve => (resolveStartReview = resolve)));
    let resolveCancelReview!: () => void;
    vi.mocked(cancelDocumentReviewApi).mockReturnValueOnce(new Promise<void>(resolve => (resolveCancelReview = resolve)));

    render(
        <ConfigContext.Provider
            value={{
                ...DEFAULT_APP_CONFIG,
                document_processing_enabled: true,
                classifications: {
                    confidentiality: {
                        levels: [{ id: "internal", value: 1, title: "Intern", supported: true }]
                    },
                    personal_data: { levels: [] }
                }
            }}
        >
            <MemoryRouter>
                <Documents />
            </MemoryRouter>
        </ConfigContext.Provider>
    );

    await user.click(await screen.findByRole("button", { name: "document_library.legacy_migrate_aria" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("radio", { name: /^Intern/ }));
    await user.click(within(dialog).getByRole("button", { name: "document_library.classification_upload" }));

    // Upload completed and persisted the staged review ID; review initialization is still in flight.
    await waitFor(() => expect(startDocumentReviewApi).toHaveBeenCalledWith("staged-cancel-id"));
    expect(JSON.parse(localStorage.getItem(key) || "[]")[0].pendingReviewDocumentId).toBe("staged-cancel-id");

    // User cancels while review initialization is in flight.
    await user.click(within(dialog).getByRole("button", { name: "common.cancel" }));
    // ID stays persisted until server cancellation actually completes.
    resolveStartReview({
        id: "staged-cancel-id",
        filename: "CancelMe.txt",
        original_text: "text",
        text: "text",
        occurrences: [],
        findings: [],
        revision: "rev-1",
        redacted: false,
        edited: false,
        edited_by: null,
        edited_at: null
    });
    await waitFor(() => expect(cancelDocumentReviewApi).toHaveBeenCalledWith("staged-cancel-id"));
    expect(JSON.parse(localStorage.getItem(key) || "[]")[0].pendingReviewDocumentId).toBe("staged-cancel-id");

    await act(async () => resolveCancelReview());
    await waitFor(() => expect(JSON.parse(localStorage.getItem(key) || "[]")[0].pendingReviewDocumentId).toBeUndefined());
});

it("displays classification badges, contextual reclassify action, and overflow menu actions", async () => {
    const user = userEvent.setup();
    vi.mocked(listDocumentsApi).mockResolvedValue([
        entry({
            id: "doc-ready",
            filename: "Report.pdf",
            source_confidentiality_level_id: "internal",
            confidentiality_level_id: "internal",
            source_personal_data_level_id: "none",
            personal_data_level_id: "none",
            attachable: true
        }),
        entry({
            id: "doc-retired",
            filename: "LegacySecret.pdf",
            source_confidentiality_level_id: "secret",
            confidentiality_level_id: "secret",
            source_personal_data_level_id: "none",
            personal_data_level_id: "none",
            attachable: false,
            classification_issue: "retired"
        })
    ]);
    render(
        <ConfigContext.Provider
            value={{
                ...DEFAULT_APP_CONFIG,
                document_processing_enabled: true,
                classifications: {
                    confidentiality: {
                        levels: [
                            { id: "internal", value: 1, title: "Intern", icon: "shield", color: "info", supported: true },
                            { id: "secret", value: 2, title: "Vertraulich", icon: "lock-closed", color: "warning", supported: false }
                        ]
                    },
                    personal_data: {
                        levels: [{ id: "none", value: 0, title: "Keine enthalten", icon: "person", color: "neutral", supported: true }]
                    }
                }
            }}
        >
            <MemoryRouter>
                <Documents />
            </MemoryRouter>
        </ConfigContext.Provider>
    );

    const readyRow = (await screen.findByText("Report.pdf")).closest("li")!;
    const confidentialityBadge = within(readyRow).getByText("Intern").closest("[tabindex]");
    expect(within(readyRow).getByText("Intern")).toBeInTheDocument();
    // The level, description and source-to-final change are only in the tooltip, so the badge must be focusable.
    expect(confidentialityBadge).toHaveAttribute("tabindex", "0");
    expect(within(readyRow).getByText("Keine enthalten")).toBeInTheDocument();
    expect(within(readyRow).getByRole("button", { name: "document_library.new_chat_aria" })).toBeEnabled();

    const retiredRow = screen.getByText("LegacySecret.pdf").closest("li")!;
    expect(within(retiredRow).getByText("document_library.classification_issue_retired")).toBeInTheDocument();
    expect(within(retiredRow).getByRole("button", { name: "document_library.reclassify_action" })).toBeEnabled();
    expect(within(retiredRow).queryByRole("button", { name: "document_library.new_chat_aria" })).not.toBeInTheDocument();

    await user.click(within(readyRow).getByRole("button", { name: "document_library.more_actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "document_library.review_and_edit" }));
    await waitFor(() => expect(startDocumentReviewApi).toHaveBeenCalledWith("doc-ready"));
});

it("does not show a sensitive content warning badge in the document library", async () => {
    const emailFinding = [{ category: "email" as const, kind: "pii" as const, confidence: "certain" as const, count: 1 }];
    vi.mocked(listDocumentsApi).mockResolvedValue([
        entry({
            id: "confirmed",
            filename: "Confirmed.docx",
            guardrails: { sensitive_content: { findings: emailFinding, occurrences: [], confirmed_at: "2026-12-08T14:32:00.000Z", redacted: false } }
        }),
        entry({
            id: "unconfirmed",
            filename: "Unconfirmed.docx",
            guardrails: { sensitive_content: { findings: emailFinding, occurrences: [], confirmed_at: null, redacted: false } }
        })
    ]);
    renderPage();

    const confirmedRow = (await screen.findByText("Confirmed.docx")).closest("li")!;
    expect(within(confirmedRow).queryByText("document_library.guardrails_badge")).not.toBeInTheDocument();

    const unconfirmedRow = screen.getByText("Unconfirmed.docx").closest("li")!;
    expect(within(unconfirmedRow).queryByText("document_library.guardrails_badge")).not.toBeInTheDocument();
});
