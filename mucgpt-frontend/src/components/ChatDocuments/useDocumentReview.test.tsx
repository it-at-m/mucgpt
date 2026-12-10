// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import type { DocumentMetadata, DocumentReviewSnapshot } from "../../api/models";
import { ApiError } from "../../api/fetch-utils";
import { applyReviewTextChanges, shouldUseReviewEditorSeed, useDocumentReview } from "./useDocumentReview";

vi.mock("react-i18next", () => ({
    useTranslation: () => ({
        t: (key: string, options?: Record<string, unknown>) => {
            if (key === "document_library.guardrails_category_email") return "email";
            if (key === "document_library.guardrails_category_phone") return "phone";
            if (key === "document_library.review_occurrence") return `Finding ${options?.number}: ${options?.category}`;
            if (key === "document_library.review_findings_progress") return `${options?.reviewed} of ${options?.count} reviewed`;
            return key;
        }
    })
}));

vi.mock("../../api/documents-client", () => ({
    cancelDocumentReviewApi: vi.fn(),
    confirmDocumentReviewApi: vi.fn(),
    getDocumentReviewApi: vi.fn(),
    saveDocumentReviewTextApi: vi.fn(),
    startDocumentReviewApi: vi.fn(),
    submitDocumentReviewDecisionsApi: vi.fn()
}));

import {
    cancelDocumentReviewApi,
    confirmDocumentReviewApi,
    getDocumentReviewApi,
    saveDocumentReviewTextApi,
    startDocumentReviewApi,
    submitDocumentReviewDecisionsApi
} from "../../api/documents-client";

const snapshot: DocumentReviewSnapshot = {
    id: "review-1",
    filename: "document.txt",
    original_text: "email phone",
    text: "email phone",
    occurrences: [
        { category: "email", kind: "pii", confidence: "certain", start: 0, end: 5, provenance: { guardrail: "sensitive_content", detector: "email" } },
        { category: "phone", kind: "pii", confidence: "likely", start: 0, end: 5, provenance: { guardrail: "sensitive_content", detector: "phone" } },
        { category: "phone", kind: "pii", confidence: "certain", start: 6, end: 11, provenance: { guardrail: "sensitive_content", detector: "phone" } }
    ],
    findings: [],
    revision: "revision-1",
    redacted: false,
    edited: false,
    edited_by: null,
    edited_at: null
};

it("preserves unchanged mixed line endings when applying editor steps", () => {
    expect(applyReviewTextChanges("first\r\nsecond\nthird", [{ from: 6, to: 12, insert: "corrected" }])).toBe("first\r\ncorrected\nthird");
    expect(applyReviewTextChanges("😀\r\none\rtwo\nend", [{ from: 3, to: 6, insert: "new" }])).toBe("😀\r\nnew\rtwo\nend");
    expect(applyReviewTextChanges("a\r\nb\nc", [{ from: 2, to: 2, insert: "x\ny" }])).toBe("a\r\nx\r\nyb\nc");
});

it("restores the saved mixed line endings when an edit is undone", () => {
    const original = "first\r\nsecond\nthird";
    const edited = applyReviewTextChanges(original, [{ from: 6, to: 13, insert: "changed\n" }], original);
    expect(edited).toBe("first\r\nchanged\r\nthird");

    const restored = applyReviewTextChanges(edited, [{ from: 6, to: 14, insert: "second\n" }], original);
    expect(restored).toBe(original);
});

it("keeps adjacent lone CR and LF breaks distinct through later edits", () => {
    let text = applyReviewTextChanges("a\rb\nc", [{ from: 2, to: 3, insert: "" }]);
    expect(text.replace(/\r\n?/g, "\n")).toBe("a\n\nc");
    text = applyReviewTextChanges(text, [{ from: 3, to: 4, insert: "updated" }]);
    expect(text).toBe("a\r\n\nupdated");
    expect(text.replace(/\r\n?/g, "\n")).toBe("a\n\nupdated");
});

type ReviewDocumentResult = Awaited<ReturnType<ReturnType<typeof useDocumentReview>["reviewDocument"]>>;

function ReviewHarness({ onResult }: { onResult?: (result: ReviewDocumentResult) => void }) {
    const { reviewDocument, dialog } = useDocumentReview();
    return (
        <>
            <button onClick={() => void reviewDocument("document-1").then(result => onResult?.(result))}>Open review</button>
            {dialog}
        </>
    );
}

function QueuedReviewHarness({ scope, queuedSignal }: { scope: string; queuedSignal?: AbortSignal }) {
    const { reviewDocument, dialog } = useDocumentReview(scope);
    return (
        <>
            <button onClick={() => void reviewDocument("document-a")}>Open A</button>
            <button data-testid="queue-document-b" onClick={() => void reviewDocument("document-b", queuedSignal)}>
                Open B
            </button>
            {dialog}
        </>
    );
}

function AbortedConflictReviewHarness({ activeSignal }: { activeSignal: AbortSignal }) {
    const { reviewDocument, dialog } = useDocumentReview();
    return (
        <>
            <button onClick={() => void reviewDocument("document-a", activeSignal)}>Open A</button>
            <button data-testid="queue-document-b" onClick={() => void reviewDocument("document-b")}>
                Open B
            </button>
            {dialog}
        </>
    );
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(startDocumentReviewApi).mockResolvedValue(snapshot);
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
});

it("synchronizes text highlights and findings in both directions, including overlapping findings", async () => {
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));

    await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    const overlappingHighlight = document.querySelector<HTMLElement>('[data-occurrence-indices="0 1"]')!;
    fireEvent.click(overlappingHighlight);

    expect(screen.getByRole("button", { name: "Finding 2: phone" })).toHaveAttribute("aria-current", "location");

    const thirdFinding = document.querySelector<HTMLElement>('[data-finding-index="2"] button');
    expect(thirdFinding).not.toBeNull();
    fireEvent.click(thirdFinding!);

    expect(thirdFinding).toHaveAttribute("aria-current", "location");
    expect(thirdFinding).toHaveAccessibleName("Finding 3: phone");
    expect(document.querySelector('[data-occurrence-indices="2"]')).toHaveAttribute("aria-current", "location");
    expect(screen.getByText("Finding 3: phone: phone")).toHaveAttribute("role", "status");
    expect(window.getSelection()?.toString()).toBe("phone");
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalled();
});

it("keeps review status in the footer, saves plain-text edits and accepts the rescanned revision", async () => {
    const editedSnapshot: DocumentReviewSnapshot = {
        ...snapshot,
        text: "corrected email phone",
        occurrences: [],
        findings: [],
        revision: "revision-2",
        edited: true,
        edited_by: "owner-1",
        edited_at: "2026-12-02T12:00:00Z"
    };
    vi.mocked(saveDocumentReviewTextApi).mockResolvedValue(editedSnapshot);
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    await screen.findByRole("dialog");
    expect(document.querySelector("details")).toBeNull();
    const status = screen.getByTestId("document-review-status");
    const footerActions = screen.getByTestId("document-review-actions");
    const editorRegion = screen.getByRole("region", { name: "document_library.review_text_label" });
    const findings = screen.getByRole("heading", { name: "0 of 3 reviewed" }).closest("section");
    expect(editorRegion.parentElement).toBe(status.parentElement);
    expect(findings?.parentElement).toBe(status.parentElement);
    expect(footerActions.parentElement).toBe(status.parentElement);
    expect(Array.from(status.parentElement!.children)).toEqual([editorRegion, findings, status, footerActions]);
    expect(within(footerActions).getByRole("button", { name: "document_library.review_later" })).toBeInTheDocument();
    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    expect(editor).toHaveTextContent("email phone");
    fireEvent.paste(editor, { clipboardData: { getData: () => "corrected " } });
    expect(screen.getByTestId("document-review-status")).toHaveTextContent("document_library.review_dirty_notice");
    expect(screen.queryByRole("button", { name: "document_library.review_confirm" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("radio", { name: "document_library.review_accept" })[0]).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_save_edits" }));

    expect(saveDocumentReviewTextApi).toHaveBeenCalledWith("review-1", "revision-1", "corrected email phone");
    expect(await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" })).toHaveTextContent("corrected email phone");
    expect(screen.getByText("document_library.review_edited_notice")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "document_library.review_confirm" })).toBeEnabled();
});

it("leaves a document pending when the user defers review", async () => {
    const onResult = vi.fn();
    render(<ReviewHarness onResult={onResult} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    await screen.findByRole("dialog");

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_close" }));

    expect(screen.getByTestId("document-review-status")).toHaveTextContent("document_library.review_later_confirmation_message");
    expect(cancelDocumentReviewApi).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later_confirm" }));

    await waitFor(() => expect(screen.queryByRole("dialog", { hidden: true })).not.toBeInTheDocument());
    expect(cancelDocumentReviewApi).not.toHaveBeenCalled();
    expect(onResult).toHaveBeenCalledWith({ id: "review-1", filename: "document.txt", status: "pending_review" });
});

it("discards unsaved text edits without saving them", async () => {
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    await screen.findByRole("dialog");
    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.click(screen.getAllByRole("radio", { name: "document_library.review_accept" })[0]);
    fireEvent.paste(editor, { clipboardData: { getData: () => "not saved" } });
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_discard_edits" }));
    expect(screen.getByTestId("document-review-status")).toHaveTextContent("document_library.review_unsaved_warning");
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_discard_confirm" }));

    expect(saveDocumentReviewTextApi).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: "document_library.review_edit_text_label" })).toHaveTextContent("email phone");
    expect(screen.getAllByRole("radio", { name: "document_library.review_accept" })[0]).toBeChecked();
});

it("restores a protected finding after a native partial DOM edit", async () => {
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    await act(async () => {
        editor.replaceChildren(...Array.from(editor.childNodes, node => node.cloneNode(true)));
    });
    const finding = editor.querySelector("mark")!;
    finding.firstChild!.nodeValue = "emxail";
    fireEvent.input(editor, { inputType: "insertText", data: "x" });
    await waitFor(() => expect(editor).toHaveTextContent("email phone"));
    expect(await screen.findByText("document_library.review_protected_notice")).toBeInTheDocument();
});

it("preserves whitespace from native edits when rescanning", async () => {
    vi.mocked(startDocumentReviewApi).mockResolvedValue({ ...snapshot, text: "plain text", occurrences: [] });
    vi.mocked(saveDocumentReviewTextApi).mockResolvedValue({ ...snapshot, text: "  plain\n  text", occurrences: [], revision: "new" });
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    editor.firstChild!.nodeValue = "  plain\n  text";
    fireEvent.input(editor, { inputType: "insertText" });
    await screen.findByText("document_library.review_dirty_notice");
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_save_edits" }));
    expect(saveDocumentReviewTextApi).toHaveBeenCalledWith("review-1", "revision-1", "  plain\n  text");
});

it("keeps the draft when rescanning fails and prevents release or accidental reload", async () => {
    vi.mocked(saveDocumentReviewTextApi).mockRejectedValue(new Error("scan failed"));
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "new " } });
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_save_edits" }));

    expect(await screen.findByText("document_library.review_dirty_error")).toBeInTheDocument();
    expect(editor).toHaveTextContent("new email phone");
    expect(screen.queryByRole("button", { name: "document_library.review_reload" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "document_library.review_save_edits" })).toBeEnabled();
});

it("keeps busy-document errors retryable instead of treating them as revision conflicts", async () => {
    const savedSnapshot = {
        ...snapshot,
        text: "new email phone",
        occurrences: [],
        findings: [],
        revision: "revision-2",
        edited: true
    };
    vi.mocked(saveDocumentReviewTextApi).mockRejectedValueOnce(new ApiError("Document is busy. Retry review.", 409)).mockResolvedValueOnce(savedSnapshot);
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "new " } });
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_save_edits" }));

    expect(await screen.findByText("document_library.review_busy_notice")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "document_library.review_edit_text_label" })).toHaveTextContent("new email phone");
    expect(screen.queryByRole("button", { name: "document_library.review_reload" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "document_library.review_save_edits" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_save_edits" }));

    await waitFor(() => expect(saveDocumentReviewTextApi).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("button", { name: "document_library.review_confirm" })).toBeEnabled();
});

it("loads a conflicting revision without misapplying findings or resubmitting the local draft", async () => {
    const currentSnapshot = {
        ...snapshot,
        text: "newer email phone",
        occurrences: [{ ...snapshot.occurrences[0], start: 6, end: 11 }],
        revision: "revision-2"
    };
    const savedSnapshot = {
        ...currentSnapshot,
        text: "corrected newer email phone",
        occurrences: [{ ...currentSnapshot.occurrences[0], start: 16, end: 21 }],
        revision: "revision-3"
    };
    vi.mocked(saveDocumentReviewTextApi).mockRejectedValueOnce(new ApiError("The document changed", 409)).mockResolvedValueOnce(savedSnapshot);
    vi.mocked(getDocumentReviewApi).mockResolvedValue(currentSnapshot);
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "unsaved " } });
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_save_edits" }));

    const reload = await screen.findByRole("button", { name: "document_library.review_reload" });
    expect(screen.queryByRole("button", { name: "document_library.review_save_edits" })).not.toBeInTheDocument();
    expect(editor).toHaveTextContent("unsaved email phone");
    fireEvent.click(reload);

    await waitFor(() => expect(screen.getByRole("textbox", { name: "document_library.review_edit_text_label" })).toHaveTextContent("newer email phone"));
    const reloadedEditor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    expect(reloadedEditor.querySelector("mark")).toHaveTextContent("email");
    expect(screen.getByRole("button", { name: "document_library.review_reapply_edits" })).toBeInTheDocument();
    expect(saveDocumentReviewTextApi).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_reapply_edits" }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: "document_library.review_edit_text_label" })).toHaveTextContent("unsaved email phone"));
    const reappliedEditor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    expect(reappliedEditor).toHaveTextContent("unsaved email phone");
    expect(reappliedEditor.querySelector("mark")).toBeNull();

    reappliedEditor.textContent = currentSnapshot.text;
    fireEvent.input(reappliedEditor, { inputType: "insertText" });
    await waitFor(() => {
        expect(screen.getByRole("textbox", { name: "document_library.review_edit_text_label" })).toHaveTextContent(currentSnapshot.text);
        expect(screen.getByRole("textbox", { name: "document_library.review_edit_text_label" }).querySelector("mark")).toHaveTextContent("email");
    });

    const restoredEditor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(restoredEditor, { clipboardData: { getData: () => "corrected " } });
    await waitFor(() =>
        expect(screen.getByRole("textbox", { name: "document_library.review_edit_text_label" })).toHaveTextContent("corrected newer email phone")
    );

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_save_edits" }));

    await waitFor(() => expect(saveDocumentReviewTextApi).toHaveBeenLastCalledWith("review-1", "revision-2", "corrected newer email phone"));
    await waitFor(() => {
        const savedEditor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
        expect(savedEditor).toHaveTextContent("corrected newer email phone");
        expect(savedEditor.querySelector("mark")).toHaveTextContent("email");
    });
});

it("warns before leaving or refreshing while a conflicted draft is available to reapply", async () => {
    const currentSnapshot = {
        ...snapshot,
        text: "newer email phone",
        occurrences: [{ ...snapshot.occurrences[0], start: 6, end: 11 }],
        revision: "revision-2"
    };
    vi.mocked(saveDocumentReviewTextApi).mockRejectedValueOnce(new ApiError("The document changed", 409));
    vi.mocked(getDocumentReviewApi).mockResolvedValue(currentSnapshot);
    const router = createMemoryRouter(
        [
            { path: "/", element: <ReviewHarness /> },
            { path: "/away", element: <div>Other page</div> }
        ],
        { initialEntries: ["/away", "/"], initialIndex: 1 }
    );
    render(<RouterProvider router={router} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "unsaved " } });
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_save_edits" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_reload" }));

    const reapplyButton = await screen.findByRole("button", { name: "document_library.review_reapply_edits" });
    expect(screen.getByRole("textbox", { name: "document_library.review_edit_text_label" })).toHaveTextContent("newer email phone");
    expect(screen.queryByRole("button", { name: "document_library.review_save_edits" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));
    const deferralMessage = screen.getByTestId("document-review-status");
    expect(deferralMessage).toHaveTextContent("document_library.review_later_confirmation_message");
    expect(deferralMessage).toHaveTextContent("document_library.review_unsaved_warning");
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_keep_reviewing" }));

    const beforeUnload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);

    await act(async () => {
        await router.navigate(-1);
    });
    expect(await screen.findByText("document_library.review_leave_title")).toBeInTheDocument();
    expect(reapplyButton).toBeInTheDocument();
});

it("does not offer to reapply a conflicted draft after the owner discards it", async () => {
    vi.mocked(saveDocumentReviewTextApi).mockRejectedValueOnce(new ApiError("The document changed", 409));
    vi.mocked(getDocumentReviewApi).mockRejectedValueOnce(new Error("reload failed"));
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "unsaved " } });
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_save_edits" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_reload" }));
    await waitFor(() => expect(getDocumentReviewApi).toHaveBeenCalledWith("review-1"));
    await waitFor(() => expect(screen.getByRole("button", { name: "document_library.review_reload" })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_discard_edits" }));
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_discard_confirm" }));

    const restoredEditor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    await waitFor(() => expect(restoredEditor).toHaveTextContent("email phone"));
    expect(screen.queryByRole("button", { name: "document_library.review_reapply_edits" })).not.toBeInTheDocument();
});

it("does not carry an aborted review's conflict draft into the next queued review", async () => {
    const controller = new AbortController();
    const firstSnapshot = { ...snapshot, id: "document-a", filename: "A.txt" };
    const secondSnapshot = {
        ...snapshot,
        id: "document-b",
        filename: "B.txt",
        text: "B document",
        original_text: "B document",
        occurrences: []
    };
    const reloadedSnapshot = { ...firstSnapshot, text: "A updated on server", revision: "revision-2" };
    let finishReload!: (value: DocumentReviewSnapshot) => void;
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(firstSnapshot).mockResolvedValueOnce(secondSnapshot);
    vi.mocked(saveDocumentReviewTextApi).mockRejectedValueOnce(new ApiError("The document changed", 409));
    vi.mocked(getDocumentReviewApi).mockReturnValue(
        new Promise(resolve => {
            finishReload = resolve;
        })
    );
    vi.mocked(cancelDocumentReviewApi).mockResolvedValue();
    render(<AbortedConflictReviewHarness activeSignal={controller.signal} />);

    fireEvent.click(screen.getByRole("button", { name: "Open A" }));
    const editorA = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editorA, { clipboardData: { getData: () => "A draft " } });
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_save_edits" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_reload" }));
    await waitFor(() => expect(getDocumentReviewApi).toHaveBeenCalledWith("document-a"));

    fireEvent.click(screen.getByTestId("queue-document-b"));
    await waitFor(() => expect(startDocumentReviewApi).toHaveBeenCalledTimes(2));
    await act(async () => controller.abort());

    const editorB = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    expect(editorB).toHaveTextContent("B document");
    expect(screen.queryByRole("button", { name: "document_library.review_reapply_edits" })).not.toBeInTheDocument();

    await act(async () => finishReload(reloadedSnapshot));
    expect(screen.getByRole("textbox", { name: "document_library.review_edit_text_label" })).toHaveTextContent("B document");
    expect(screen.queryByRole("button", { name: "document_library.review_reapply_edits" })).not.toBeInTheDocument();
});

it("uses a conflicted editor seed only while its draft differs from the saved snapshot", () => {
    const seed = { documentId: snapshot.id, revision: "revision-2", text: "reapplied draft" };
    const currentSnapshot = { ...snapshot, revision: "revision-2", text: "saved text" };

    expect(shouldUseReviewEditorSeed(seed, currentSnapshot, seed.text)).toBe(true);
    expect(shouldUseReviewEditorSeed(seed, currentSnapshot, currentSnapshot.text)).toBe(false);
    expect(shouldUseReviewEditorSeed(seed, { ...currentSnapshot, revision: "revision-3" }, seed.text)).toBe(false);
});

it("requires rechecking edits even when the previous scan had no findings", async () => {
    vi.mocked(startDocumentReviewApi).mockResolvedValue({ ...snapshot, occurrences: [] });
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    expect(screen.queryByRole("button", { name: "document_library.review_select_all_to_redact" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "document_library.review_confirm" })).toBeEnabled();
    fireEvent.paste(editor, { clipboardData: { getData: () => "new " } });
    expect(screen.queryByRole("button", { name: "document_library.review_confirm" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "document_library.review_save_edits" })).toBeEnabled();
    const beforeUnload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);
});

it("blocks browser-history navigation until unsaved edits are confirmed or kept", async () => {
    const router = createMemoryRouter(
        [
            { path: "/", element: <ReviewHarness /> },
            { path: "/away", element: <div>Other page</div> }
        ],
        { initialEntries: ["/away", "/"], initialIndex: 1 }
    );
    render(<RouterProvider router={router} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    expect(screen.getByRole("button", { name: "document_library.review_later" })).toBeInTheDocument();
    fireEvent.paste(editor, { clipboardData: { getData: () => "new " } });

    await act(async () => {
        await router.navigate(-1);
    });
    expect(await screen.findByText("document_library.review_leave_title")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "document_library.review_later" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_keep_reviewing" }));
    expect(editor).toHaveTextContent("new email phone");
    expect(router.state.location.pathname).toBe("/");

    await act(async () => {
        await router.navigate(-1);
    });
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_leave_confirm" }));
    expect(await screen.findByText("Other page")).toBeInTheDocument();
});

it("keeps the active editor read-only while an aborted queued review is removed", async () => {
    const controller = new AbortController();
    const savedSnapshot = { ...snapshot, text: "updated email phone", revision: "revision-2" };
    let finishSave!: (value: DocumentReviewSnapshot) => void;
    let finishCancel!: () => void;
    vi.mocked(startDocumentReviewApi).mockResolvedValue({ ...snapshot, id: "document-a", text: "email phone" });
    vi.mocked(saveDocumentReviewTextApi).mockReturnValue(
        new Promise(resolve => {
            finishSave = resolve;
        })
    );
    vi.mocked(cancelDocumentReviewApi).mockReturnValue(
        new Promise(resolve => {
            finishCancel = resolve;
        })
    );
    render(<QueuedReviewHarness scope="first" queuedSignal={controller.signal} />);

    fireEvent.click(screen.getByRole("button", { name: "Open A" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "updated " } });
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_save_edits" }));
    await waitFor(() => expect(editor).toHaveAttribute("aria-readonly", "true"));

    fireEvent.click(screen.getByTestId("queue-document-b"));
    await waitFor(() => expect(startDocumentReviewApi).toHaveBeenCalledTimes(2));
    controller.abort();
    await waitFor(() => expect(cancelDocumentReviewApi).toHaveBeenCalledWith("document-b"));
    await act(async () => finishCancel());
    expect(editor).toHaveAttribute("aria-readonly", "true");

    await act(async () => finishSave(savedSnapshot));
    await waitFor(() => expect(screen.getByRole("textbox", { name: "document_library.review_edit_text_label" })).toHaveAttribute("aria-readonly", "false"));
});

it("invalidates submitted decisions when editing the final review", async () => {
    vi.mocked(submitDocumentReviewDecisionsApi).mockResolvedValue({ ...snapshot, revision: "revision-2" });
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    for (const radio of screen.getAllByRole("radio", { name: "document_library.review_accept" })) fireEvent.click(radio);
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_apply_decisions" }));
    await waitFor(() => expect(screen.getByTestId("document-review-status")).toHaveTextContent("document_library.review_final_intro"));
    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    await waitFor(() => expect(editor).toHaveAttribute("aria-readonly", "false"));
    fireEvent.paste(editor, { clipboardData: { getData: () => "new " } });
    expect(editor).toHaveTextContent("new email phone");
    expect(screen.queryByRole("button", { name: "document_library.review_apply_decisions" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "document_library.review_confirm" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "document_library.review_save_edits" })).toBeEnabled();
});

it("selects all findings for redaction, allows individual changes, and waits for Apply decisions", async () => {
    let finishSubmission!: (value: DocumentReviewSnapshot) => void;
    vi.mocked(submitDocumentReviewDecisionsApi).mockReturnValue(
        new Promise(resolve => {
            finishSubmission = resolve;
        })
    );
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });

    fireEvent.click(screen.getAllByRole("radio", { name: "document_library.review_accept" })[0]);
    const selectAll = screen.getByRole("button", { name: "document_library.review_select_all_to_redact" });
    fireEvent.click(selectAll);

    const redactChoices = screen.getAllByRole("radio", { name: "document_library.review_redact" });
    expect(redactChoices).toHaveLength(snapshot.occurrences.length);
    redactChoices.forEach(choice => expect(choice).toBeChecked());
    expect(submitDocumentReviewDecisionsApi).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_unselect_all" }));
    expect(screen.getAllByRole("radio")).toHaveLength(snapshot.occurrences.length * 2);
    screen.getAllByRole("radio").forEach(choice => expect(choice).not.toBeChecked());
    expect(screen.getByRole("button", { name: "document_library.review_select_all_to_redact" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "document_library.review_apply_decisions" })).toBeDisabled();

    const selectAllAgain = screen.getByRole("button", { name: "document_library.review_select_all_to_redact" });
    fireEvent.click(selectAllAgain);
    screen.getAllByRole("radio", { name: "document_library.review_redact" }).forEach(choice => expect(choice).toBeChecked());

    fireEvent.click(screen.getAllByRole("radio", { name: "document_library.review_accept" })[1]);
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_apply_decisions" }));

    expect(submitDocumentReviewDecisionsApi).toHaveBeenCalledWith("review-1", "revision-1", [
        { occurrence_index: 0, decision: "redact" },
        { occurrence_index: 1, decision: "accept" },
        { occurrence_index: 2, decision: "redact" }
    ]);
    expect(selectAllAgain).toBeDisabled();

    await act(async () =>
        finishSubmission({
            ...snapshot,
            text: "[REDACTED: EMAIL, PHONE] [REDACTED: PHONE]",
            occurrences: [],
            findings: [],
            revision: "revision-2",
            redacted: true
        })
    );

    expect(screen.queryByRole("button", { name: "document_library.review_select_all_to_redact" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "document_library.review_confirm" })).toBeEnabled();
});

it("disables select-all for redaction while text edits need a rescan", async () => {
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });

    fireEvent.paste(editor, { clipboardData: { getData: () => "edited " } });

    expect(screen.getByRole("button", { name: "document_library.review_select_all_to_redact" })).toBeDisabled();
});

it("ignores a confirmation completion after its queued task loses ownership", async () => {
    const firstSnapshot = { ...snapshot, id: "document-a", filename: "A.txt", text: "A review", occurrences: [] };
    const secondSnapshot = { ...snapshot, id: "document-b", filename: "B.txt", text: "B review", occurrences: [] };
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(firstSnapshot).mockResolvedValueOnce(secondSnapshot);
    let finishConfirmation: (document: DocumentMetadata) => void = () => {};
    vi.mocked(confirmDocumentReviewApi).mockReturnValue(new Promise(resolve => (finishConfirmation = resolve)));
    const { rerender } = render(<QueuedReviewHarness scope="first" />);

    fireEvent.click(screen.getByRole("button", { name: "Open A" }));
    await screen.findByText("A review");
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));
    rerender(<QueuedReviewHarness scope="second" />);
    fireEvent.click(screen.getByTestId("queue-document-b"));
    await screen.findByText("B review");

    await act(async () => finishConfirmation({ id: "document-a" } as DocumentMetadata));

    expect(screen.getByText("B review")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "document_library.review_confirm" })).toBeEnabled();
});

it("moves directly to the next unreviewed finding and wraps around reviewed items", async () => {
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });

    fireEvent.click(screen.getAllByRole("radio", { name: "document_library.review_accept" })[0]);
    const nextUnreviewed = screen.getByRole("button", { name: "document_library.review_next_unreviewed" });

    fireEvent.click(nextUnreviewed);
    expect(screen.getByText("1 of 3 reviewed")).toBeInTheDocument();
    expect(document.querySelector('[data-finding-index="1"] button')).toHaveAttribute("aria-current", "location");

    fireEvent.click(nextUnreviewed);
    expect(document.querySelector('[data-finding-index="2"] button')).toHaveAttribute("aria-current", "location");

    fireEvent.click(nextUnreviewed);
    expect(document.querySelector('[data-finding-index="1"] button')).toHaveAttribute("aria-current", "location");
});
