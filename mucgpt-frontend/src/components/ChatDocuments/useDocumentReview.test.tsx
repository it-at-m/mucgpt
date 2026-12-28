// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import { ApiError } from "../../api/fetch-utils";
import type { DocumentMetadata, DocumentReviewSnapshot } from "../../api/models";
import { DEFAULT_APP_CONFIG } from "../../constants";
import { ConfigContext } from "../../context/ConfigContext";
import { applyReviewTextChanges, shouldUseReviewEditorSeed, useDocumentReview } from "./useDocumentReview";

vi.mock("react-i18next", () => ({
    useTranslation: () => ({
        t: (key: string, options?: Record<string, unknown>) => {
            if (key === "document_library.guardrails_category_email") return "email";
            if (key === "document_library.guardrails_category_phone") return "phone";
            if (key === "document_library.review_occurrence") return `Finding ${options?.number}: ${options?.category}`;
            if (key === "document_library.review_findings_progress") return `${options?.reviewed} of ${options?.count} reviewed`;
            if (key === "document_library.review_search_matches") return `${options?.count} matches`;
            if (key === "document_library.review_search_position") return `${options?.current} / ${options?.count}`;
            if (key === "document_library.review_search_redact_all") return `Redact all ${options?.count}`;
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
    vi.resetAllMocks();
    vi.mocked(startDocumentReviewApi).mockResolvedValue(snapshot);
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
});

it("synchronizes text highlights, floating popover, and grouped findings in both directions", async () => {
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));

    await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    const overlappingHighlight = document.querySelector<HTMLElement>('[data-occurrence-indices="0 1"]')!;
    fireEvent.click(overlappingHighlight);

    // Floating popover opens for the clicked finding and its sidebar row becomes current
    expect(screen.getByRole("toolbar", { name: "document_library.review_step_review" })).toBeInTheDocument();
    expect(document.querySelector('[data-finding-index="0"] button')).toHaveAttribute("aria-current", "location");

    const thirdFinding = document.querySelector<HTMLElement>('[data-finding-index="2"] button');
    expect(thirdFinding).not.toBeNull();
    fireEvent.click(thirdFinding!);

    expect(thirdFinding).toHaveAttribute("aria-current", "location");
    expect(screen.getByText("Finding 3: phone: phone")).toHaveAttribute("role", "status");
});

it("does not focus or select the editor when opening a redacted finding popover", async () => {
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));

    const sidebar = await screen.findByRole("complementary");
    const emailRow = sidebar.querySelector<HTMLElement>('[data-finding-index="0"]')!;
    fireEvent.click(within(emailRow).getByRole("button", { name: "document_library.review_redact_short" }));

    const redactedFinding = document.querySelector<HTMLElement>('[data-occurrence-indices="0 1"]')!;
    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    expect(redactedFinding.closest('[data-decision="redact"]') ?? redactedFinding.querySelector('[data-decision="redact"]')).not.toBeNull();

    fireEvent.click(redactedFinding);

    expect(document.activeElement).not.toBe(editor);
    expect(window.getSelection()?.toString()).not.toBe("email");
    expect(screen.getByRole("button", { name: "document_library.review_restore" })).toBeInTheDocument();
});

it("groups duplicate findings and lets one click decide all identical occurrences", async () => {
    const duplicateSnapshot: DocumentReviewSnapshot = {
        ...snapshot,
        text: "max@example.de and max@example.de and +49 89 1234",
        original_text: "max@example.de and max@example.de and +49 89 1234",
        occurrences: [
            { category: "email", kind: "pii", confidence: "certain", start: 0, end: 14, provenance: { guardrail: "sensitive_content", detector: "email" } },
            { category: "email", kind: "pii", confidence: "certain", start: 19, end: 33, provenance: { guardrail: "sensitive_content", detector: "email" } },
            { category: "phone", kind: "pii", confidence: "certain", start: 38, end: 49, provenance: { guardrail: "sensitive_content", detector: "phone" } }
        ]
    };
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(duplicateSnapshot);
    vi.mocked(submitDocumentReviewDecisionsApi).mockResolvedValueOnce({
        ...duplicateSnapshot,
        text: "[REDACTED: EMAIL] and [REDACTED: EMAIL] and +49 89 1234",
        occurrences: [
            { category: "phone", kind: "pii", confidence: "certain", start: 44, end: 55, provenance: { guardrail: "sensitive_content", detector: "phone" } }
        ],
        revision: "revision-2",
        redacted: true
    });
    vi.mocked(submitDocumentReviewDecisionsApi).mockResolvedValueOnce({
        ...duplicateSnapshot,
        text: "[REDACTED: EMAIL] and [REDACTED: EMAIL] and +49 89 1234",
        occurrences: [
            { category: "phone", kind: "pii", confidence: "certain", start: 44, end: 55, provenance: { guardrail: "sensitive_content", detector: "phone" } }
        ],
        revision: "revision-2",
        redacted: true
    });
    vi.mocked(confirmDocumentReviewApi).mockResolvedValueOnce({ id: "review-1" } as DocumentMetadata);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const sidebar = await screen.findByRole("complementary");

    // 2 identical emails grouped into 1 row with a 2× badge
    expect(within(sidebar).getByText("2×")).toBeInTheDocument();
    const emailRow = within(sidebar).getByText("max@example.de").closest("[data-finding-index]")!;
    fireEvent.click(within(emailRow as HTMLElement).getByRole("button", { name: "document_library.review_redact_short" }));
    expect(screen.getByText("2 of 3 reviewed")).toBeInTheDocument();

    const phoneRow = within(sidebar).getByText("+49 89 1234").closest("[data-finding-index]")!;
    fireEvent.click(within(phoneRow as HTMLElement).getByRole("button", { name: "document_library.review_accept_short" }));
    expect(screen.getByText("3 of 3 reviewed")).toBeInTheDocument();

    // Clicking "Make available" applies redactions, confirms preserved accepted findings, and publishes directly!
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));
    await waitFor(() => expect(confirmDocumentReviewApi).toHaveBeenCalledWith("review-1", "revision-2"));
    expect(submitDocumentReviewDecisionsApi).toHaveBeenNthCalledWith(1, "review-1", "revision-1", [
        { occurrence_index: 0, decision: "redact" },
        { occurrence_index: 1, decision: "redact" },
        { occurrence_index: 2, decision: "accept" }
    ]);
    expect(submitDocumentReviewDecisionsApi).toHaveBeenNthCalledWith(2, "review-1", "revision-2", [{ occurrence_index: 0, decision: "accept" }]);
});

it("supports always-visible search and bulk redaction of custom terms like names", async () => {
    const nameSnapshot: DocumentReviewSnapshot = {
        ...snapshot,
        text: "Herr Max Mustermann wohnt hier. Gruß Max Mustermann.",
        original_text: "Herr Max Mustermann wohnt hier. Gruß Max Mustermann.",
        occurrences: []
    };
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(nameSnapshot);
    vi.mocked(saveDocumentReviewTextApi).mockResolvedValueOnce({
        ...nameSnapshot,
        text: "Herr [REDACTED] wohnt hier. Gruß [REDACTED].",
        revision: "revision-2",
        edited: true
    });
    vi.mocked(confirmDocumentReviewApi).mockResolvedValueOnce({ id: "review-1" } as DocumentMetadata);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const searchInput = await screen.findByPlaceholderText("document_library.review_search_placeholder");
    fireEvent.change(searchInput, { target: { value: "Max Mustermann" } });

    expect(screen.getByText("1 / 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Redact all 2" }));

    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    expect(editor).toHaveTextContent("Herr [REDACTED] wohnt hier. Gruß [REDACTED].");

    // Confirming saves the edited text and publishes immediately in one click
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));
    await waitFor(() => expect(saveDocumentReviewTextApi).toHaveBeenCalledWith("review-1", "revision-1", "Herr [REDACTED] wohnt hier. Gruß [REDACTED]."));
    await waitFor(() => expect(confirmDocumentReviewApi).toHaveBeenCalledWith("review-1", "revision-2"));
});

const nameSearchSnapshot: DocumentReviewSnapshot = {
    ...snapshot,
    text: "Herr Max Mustermann wohnt hier. Gruß Max Mustermann.",
    original_text: "Herr Max Mustermann wohnt hier. Gruß Max Mustermann.",
    occurrences: []
};

it("redacts all search matches on Ctrl+Enter, keeps the query selected, and shows 0 matches", async () => {
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(nameSearchSnapshot);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const searchInput = (await screen.findByPlaceholderText("document_library.review_search_placeholder")) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: "Max" } });

    fireEvent.keyDown(searchInput, { key: "Enter", ctrlKey: true });

    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    expect(editor).toHaveTextContent("Herr [REDACTED] Mustermann wohnt hier. Gruß [REDACTED] Mustermann.");
    expect(searchInput).toHaveValue("Max");
    expect(screen.getByText("0 matches")).toBeInTheDocument();
    expect(document.activeElement).toBe(searchInput);
    expect(searchInput.selectionStart).toBe(0);
    expect(searchInput.selectionEnd).toBe("Max".length);
});

it("shows a hover popover on search matches to redact one or all occurrences", async () => {
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(nameSearchSnapshot);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const searchInput = (await screen.findByPlaceholderText("document_library.review_search_placeholder")) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: "Max" } });

    // Move to the last match (2 / 2), hover it, and redact only that match
    fireEvent.keyDown(searchInput, { key: "ArrowDown" });
    expect(screen.getByText("2 / 2")).toBeInTheDocument();

    const secondMatch = document.querySelector<HTMLElement>('[data-search-match="1"]')!;
    fireEvent.mouseOver(secondMatch);

    const popover = screen.getByRole("toolbar", { name: "document_library.review_step_review" });
    expect(within(popover).getByRole("button", { name: "document_library.review_redact_short" })).toBeInTheDocument();
    expect(within(popover).getByRole("button", { name: "document_library.review_selection_redact_all" })).toBeInTheDocument();

    // Redact only the hovered match; the remaining match becomes active (1 / 1) with aria-current
    fireEvent.click(within(popover).getByRole("button", { name: "document_library.review_redact_short" }));
    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    expect(editor).toHaveTextContent("Herr Max Mustermann wohnt hier. Gruß [REDACTED] Mustermann.");
    expect(searchInput).toHaveValue("Max");
    expect(screen.getByText("1 / 1")).toBeInTheDocument();
    expect(document.querySelector('[data-search-match="0"]')).toHaveAttribute("aria-current", "location");
});

it("returns focus to the search field after redacting the final popover match", async () => {
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(nameSearchSnapshot);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const searchInput = (await screen.findByPlaceholderText("document_library.review_search_placeholder")) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: "wohnt" } });
    fireEvent.mouseOver(document.querySelector<HTMLElement>('[data-search-match="0"]')!);

    const popover = screen.getByRole("toolbar", { name: "document_library.review_step_review" });
    const redactButton = within(popover).getByRole("button", { name: "document_library.review_redact_short" });
    redactButton.focus();
    fireEvent.click(redactButton);

    expect(screen.getByText("0 matches")).toBeInTheDocument();
    expect(document.activeElement).toBe(searchInput);
    expect(searchInput.selectionStart).toBe(0);
    expect(searchInput.selectionEnd).toBe("wohnt".length);
});

it("keeps a focused search popover open until both focus and pointer leave", async () => {
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(nameSearchSnapshot);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const searchInput = (await screen.findByPlaceholderText("document_library.review_search_placeholder")) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: "Max" } });
    fireEvent.mouseOver(document.querySelector<HTMLElement>('[data-search-match="1"]')!);

    const popover = screen.getByRole("toolbar", { name: "document_library.review_step_review" });
    const redactButton = within(popover).getByRole("button", { name: "document_library.review_redact_short" });
    fireEvent.mouseEnter(popover);
    redactButton.focus();
    expect(document.activeElement).toBe(redactButton);
    fireEvent.mouseLeave(popover);

    await act(async () => {
        await new Promise(resolve => window.setTimeout(resolve, 220));
    });
    expect(screen.getByRole("toolbar", { name: "document_library.review_step_review" })).toBeInTheDocument();

    fireEvent.mouseEnter(popover);
    searchInput.focus();
    await act(async () => {
        await new Promise(resolve => window.setTimeout(resolve, 220));
    });
    expect(screen.getByRole("toolbar", { name: "document_library.review_step_review" })).toBeInTheDocument();

    fireEvent.mouseLeave(popover);
    await waitFor(() => expect(screen.queryByRole("toolbar", { name: "document_library.review_step_review" })).not.toBeInTheDocument());
});

it("selects a clicked search match so typing replaces it directly", async () => {
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(nameSearchSnapshot);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const searchInput = (await screen.findByPlaceholderText("document_library.review_search_placeholder")) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: "Max" } });

    const secondMatch = document.querySelector<HTMLElement>('[data-search-match="1"]')!;
    fireEvent.click(secondMatch);

    expect(screen.getByText("2 / 2")).toBeInTheDocument();
    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    expect(document.activeElement).toBe(editor);
    expect(window.getSelection()?.toString()).toBe("Max");
});

it("redacts only the active search match on Enter, advances to the next, and clears on the last match", async () => {
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(nameSearchSnapshot);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const searchInput = (await screen.findByPlaceholderText("document_library.review_search_placeholder")) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: "Max" } });

    // Skip the first match and redact the second one with Enter
    fireEvent.keyDown(searchInput, { key: "ArrowDown" });
    expect(screen.getByText("2 / 2")).toBeInTheDocument();

    fireEvent.keyDown(searchInput, { key: "Enter" });
    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    expect(editor).toHaveTextContent("Herr Max Mustermann wohnt hier. Gruß [REDACTED] Mustermann.");
    expect(searchInput).toHaveValue("Max");
    expect(screen.getByText("1 / 1")).toBeInTheDocument();
    expect(document.activeElement).toBe(searchInput);

    // Redacting the last remaining match keeps the query selected with 0 matches
    fireEvent.keyDown(searchInput, { key: "Enter" });
    expect(editor).toHaveTextContent("Herr [REDACTED] Mustermann wohnt hier. Gruß [REDACTED] Mustermann.");
    expect(searchInput).toHaveValue("Max");
    expect(screen.getByText("0 matches")).toBeInTheDocument();
    expect(document.activeElement).toBe(searchInput);
    expect(searchInput.selectionStart).toBe(0);
    expect(searchInput.selectionEnd).toBe("Max".length);
});

it("steps through search matches with ArrowDown, ArrowUp, and toolbar buttons", async () => {
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(nameSearchSnapshot);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const searchInput = await screen.findByPlaceholderText("document_library.review_search_placeholder");
    fireEvent.change(searchInput, { target: { value: "Max" } });

    const match = (index: number) => document.querySelector<HTMLElement>(`[data-search-match="${index}"]`)!;
    expect(screen.getByText("1 / 2")).toBeInTheDocument();
    expect(match(0)).toHaveAttribute("aria-current", "location");

    fireEvent.keyDown(searchInput, { key: "ArrowDown" });
    expect(screen.getByText("2 / 2")).toBeInTheDocument();
    expect(match(1)).toHaveAttribute("aria-current", "location");
    expect(match(0)).not.toHaveAttribute("aria-current");

    fireEvent.keyDown(searchInput, { key: "ArrowUp" });
    expect(screen.getByText("1 / 2")).toBeInTheDocument();
    expect(match(0)).toHaveAttribute("aria-current", "location");

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_search_previous" }));
    expect(screen.getByText("2 / 2")).toBeInTheDocument();
    expect(match(1)).toHaveAttribute("aria-current", "location");

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_search_next" }));
    expect(screen.getByText("1 / 2")).toBeInTheDocument();
    expect(match(0)).toHaveAttribute("aria-current", "location");
});

it("clamps the active search match after a direct edit removes a match", async () => {
    const threeMatches = { ...nameSearchSnapshot, text: "Max Max Max", original_text: "Max Max Max" };
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(threeMatches);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const searchInput = (await screen.findByPlaceholderText("document_library.review_search_placeholder")) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: "Max" } });
    fireEvent.keyDown(searchInput, { key: "ArrowDown" });
    fireEvent.keyDown(searchInput, { key: "ArrowDown" });
    expect(screen.getByText("3 / 3")).toBeInTheDocument();

    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    editor.innerHTML = "<p>Max Max</p>";
    fireEvent.input(editor, { inputType: "deleteContentBackward" });

    await waitFor(() => expect(screen.getByText("2 / 2")).toBeInTheDocument());
    const match = (index: number) => document.querySelector<HTMLElement>(`[data-search-match="${index}"]`)!;
    expect(match(1)).toHaveAttribute("aria-current", "location");

    fireEvent.keyDown(searchInput, { key: "ArrowDown" });
    expect(match(0)).toHaveAttribute("aria-current", "location");
});

it("leaves no-match search queries untouched when pressing Ctrl+Enter", async () => {
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(nameSearchSnapshot);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const searchInput = (await screen.findByPlaceholderText("document_library.review_search_placeholder")) as HTMLInputElement;
    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.change(searchInput, { target: { value: "does-not-exist" } });

    expect(screen.getByText("0 matches")).toBeInTheDocument();
    fireEvent.keyDown(searchInput, { key: "Enter", ctrlKey: true });

    expect(editor.textContent).toBe(nameSearchSnapshot.text);
    expect(searchInput).toHaveValue("does-not-exist");
});

it("clears the search query with Escape and keeps focus in the field", async () => {
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(nameSearchSnapshot);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const searchInput = (await screen.findByPlaceholderText("document_library.review_search_placeholder")) as HTMLInputElement;
    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    searchInput.focus();
    fireEvent.change(searchInput, { target: { value: "Max" } });
    expect(screen.getByText("1 / 2")).toBeInTheDocument();

    fireEvent.keyDown(searchInput, { key: "Escape" });

    expect(searchInput).toHaveValue("");
    expect(editor.textContent).toBe(nameSearchSnapshot.text);
    expect(screen.queryByText("1 / 2")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(searchInput);
});

it("clears a no-match query with Escape and leaves empty-field Escape unhandled", async () => {
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(nameSearchSnapshot);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const searchInput = (await screen.findByPlaceholderText("document_library.review_search_placeholder")) as HTMLInputElement;
    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    searchInput.focus();
    fireEvent.change(searchInput, { target: { value: "does-not-exist" } });

    fireEvent.keyDown(searchInput, { key: "Escape" });
    expect(searchInput).toHaveValue("");

    // Empty-field Escape is a no-op on the redaction page: the dialog ignores it by design.
    fireEvent.keyDown(searchInput, { key: "Escape" });
    expect(editor.textContent).toBe(nameSearchSnapshot.text);
    expect(searchInput).toHaveValue("");
});

it("ignores search shortcuts while an IME composition is active", async () => {
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(nameSearchSnapshot);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const searchInput = (await screen.findByPlaceholderText("document_library.review_search_placeholder")) as HTMLInputElement;
    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    searchInput.focus();
    fireEvent.change(searchInput, { target: { value: "Max" } });

    fireEvent.keyDown(searchInput, { key: "Enter", ctrlKey: true, isComposing: true });
    expect(editor.textContent).toBe(nameSearchSnapshot.text);
    expect(searchInput).toHaveValue("Max");

    fireEvent.keyDown(searchInput, { key: "Enter", isComposing: true });
    expect(editor.textContent).toBe(nameSearchSnapshot.text);
    expect(searchInput).toHaveValue("Max");

    fireEvent.keyDown(searchInput, { key: "ArrowDown", isComposing: true });
    expect(document.querySelector('[data-search-match="0"]')).toHaveAttribute("aria-current", "location");
    expect(document.querySelector('[data-search-match="1"]')).not.toHaveAttribute("aria-current");

    fireEvent.keyDown(searchInput, { key: "Escape", isComposing: true });
    expect(searchInput).toHaveValue("Max");
});

it("undoes and redoes search redactions with keyboard shortcuts from the search field", async () => {
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(nameSearchSnapshot);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const searchInput = (await screen.findByPlaceholderText("document_library.review_search_placeholder")) as HTMLInputElement;
    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.change(searchInput, { target: { value: "Max" } });
    fireEvent.keyDown(searchInput, { key: "Enter", ctrlKey: true });
    expect(editor).toHaveTextContent("Herr [REDACTED] Mustermann wohnt hier. Gruß [REDACTED] Mustermann.");
    expect(document.activeElement).toBe(searchInput);

    fireEvent.keyDown(searchInput, { key: "z", ctrlKey: true });
    expect(editor).toHaveTextContent(nameSearchSnapshot.text);
    expect(document.activeElement).toBe(searchInput);

    fireEvent.keyDown(searchInput, { key: "z", ctrlKey: true, shiftKey: true });
    expect(editor).toHaveTextContent("Herr [REDACTED] Mustermann wohnt hier. Gruß [REDACTED] Mustermann.");
    expect(document.activeElement).toBe(searchInput);
});

it("ignores composing undo and redo shortcuts from the search field", async () => {
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(nameSearchSnapshot);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const searchInput = (await screen.findByPlaceholderText("document_library.review_search_placeholder")) as HTMLInputElement;
    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.change(searchInput, { target: { value: "Max" } });
    fireEvent.keyDown(searchInput, { key: "Enter", ctrlKey: true });
    const redactedText = "Herr [REDACTED] Mustermann wohnt hier. Gruß [REDACTED] Mustermann.";
    expect(editor).toHaveTextContent(redactedText);

    fireEvent.keyDown(searchInput, { key: "z", ctrlKey: true, isComposing: true });
    expect(editor).toHaveTextContent(redactedText);

    fireEvent.keyDown(searchInput, { key: "z", ctrlKey: true });
    expect(editor).toHaveTextContent(nameSearchSnapshot.text);
    fireEvent.keyDown(searchInput, { key: "z", ctrlKey: true, shiftKey: true, isComposing: true });
    expect(editor).toHaveTextContent(nameSearchSnapshot.text);
});

it("undoes only the last editor change when Ctrl+Z is pressed inside the editor", async () => {
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(nameSearchSnapshot);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const searchInput = (await screen.findByPlaceholderText("document_library.review_search_placeholder")) as HTMLInputElement;
    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" }) as HTMLElement;
    fireEvent.change(searchInput, { target: { value: "Max" } });
    fireEvent.keyDown(searchInput, { key: "Enter", ctrlKey: true });
    fireEvent.change(searchInput, { target: { value: "Mustermann" } });
    fireEvent.keyDown(searchInput, { key: "Enter", ctrlKey: true });
    expect(editor).toHaveTextContent("Herr [REDACTED] [REDACTED] wohnt hier. Gruß [REDACTED] [REDACTED].");

    editor.focus();
    fireEvent.keyDown(editor, { key: "z", ctrlKey: true });
    expect(editor).toHaveTextContent("Herr [REDACTED] Mustermann wohnt hier. Gruß [REDACTED] Mustermann.");
    expect(document.activeElement).toBe(editor);
});

it("restores the clicked generic redaction chip with its own original text", async () => {
    const chipSnapshot: DocumentReviewSnapshot = {
        ...snapshot,
        text: "Alice met Bob. [REDACTED]",
        original_text: "Alice met Bob. [REDACTED]",
        occurrences: []
    };
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(chipSnapshot);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const searchInput = await screen.findByPlaceholderText("document_library.review_search_placeholder");
    for (const term of ["Alice", "Bob"]) {
        fireEvent.change(searchInput, { target: { value: term } });
        fireEvent.click(screen.getByRole("button", { name: "document_library.review_search_redact_one" }));
    }
    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    expect(editor).toHaveTextContent("[REDACTED] met [REDACTED]. [REDACTED]");

    const chips = () => Array.from(editor.querySelectorAll<HTMLElement>("[data-redacted-chip]"));
    const popover = () => screen.getByRole("toolbar", { name: "document_library.review_step_review" });

    fireEvent.click(chips()[2]);
    expect(within(popover()).queryByRole("button", { name: "document_library.review_undo" })).not.toBeInTheDocument();

    fireEvent.click(chips()[0]);
    expect(within(popover()).getByText("Alice")).toBeInTheDocument();
    fireEvent.click(within(popover()).getByRole("button", { name: "document_library.review_undo" }));
    expect(editor).toHaveTextContent("Alice met [REDACTED]. [REDACTED]");
    const sidebar = screen.getByRole("complementary");
    expect(within(sidebar).queryByText("Alice")).not.toBeInTheDocument();
    expect(within(sidebar).getByText("Bob")).toBeInTheDocument();

    fireEvent.click(chips()[0]);
    expect(within(popover()).getByText("Bob")).toBeInTheDocument();
});

it("keeps the manual redaction list in sync with the text and restores the chosen entry", async () => {
    const listSnapshot: DocumentReviewSnapshot = {
        ...snapshot,
        text: "Alice met Bob and alice.",
        original_text: "Alice met Bob and alice.",
        occurrences: []
    };
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(listSnapshot);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const searchInput = await screen.findByPlaceholderText("document_library.review_search_placeholder");
    fireEvent.change(searchInput, { target: { value: "alice" } });
    fireEvent.click(screen.getByRole("button", { name: "Redact all 2" }));
    fireEvent.change(searchInput, { target: { value: "Bob" } });
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_search_redact_one" }));

    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    const sidebar = screen.getByRole("complementary");
    expect(editor).toHaveTextContent("[REDACTED] met [REDACTED] and [REDACTED].");
    expect(within(sidebar).getByText("Alice (2×)")).toBeInTheDocument();

    const aliceRow = within(sidebar).getByText("Alice (2×)").parentElement!;
    fireEvent.click(within(aliceRow).getByRole("button", { name: "document_library.review_undo" }));
    expect(editor).toHaveTextContent("Alice met [REDACTED] and alice.");
    expect(within(sidebar).queryByText(/Alice/)).not.toBeInTheDocument();
    expect(within(sidebar).getByText("Bob")).toBeInTheDocument();

    const toolbarUndo = screen.getAllByRole("button", { name: "document_library.review_undo" }).find(button => !sidebar.contains(button))!;
    fireEvent.click(toolbarUndo);
    expect(editor).toHaveTextContent("[REDACTED] met [REDACTED] and [REDACTED].");
    expect(within(sidebar).getByText("Alice (2×)")).toBeInTheDocument();
});

it("auto-saves direct plain-text edits on Step 1 -> Step 2 transition without blocking sidebar controls", async () => {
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
    vi.mocked(confirmDocumentReviewApi).mockResolvedValueOnce({ id: "review-1" } as DocumentMetadata);
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    await screen.findByRole("dialog");

    const editor = screen.getByRole("textbox", { name: "document_library.review_edit_text_label" });
    expect(editor).toHaveTextContent("email phone");

    // Direct paste works immediately without switching modes
    fireEvent.paste(editor, { clipboardData: { getData: () => "corrected " } });
    expect(editor).toHaveTextContent("corrected email phone");

    // Bulk action still works directly even after editing!
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_accept_all_open" }));
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));

    await waitFor(() => expect(saveDocumentReviewTextApi).toHaveBeenCalledWith("review-1", "revision-1", "corrected email phone"));
    await waitFor(() => expect(confirmDocumentReviewApi).toHaveBeenCalledWith("review-1", "revision-2"));
});

it("stays in Step 1 and surfaces a notice if server rescan discovers brand-new findings after editing", async () => {
    const cleanSnapshot: DocumentReviewSnapshot = { ...snapshot, text: "hello world", original_text: "hello world", occurrences: [] };
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(cleanSnapshot);
    vi.mocked(saveDocumentReviewTextApi).mockResolvedValueOnce({
        ...cleanSnapshot,
        text: "new@example.de hello world",
        revision: "revision-2",
        edited: true,
        occurrences: [
            { category: "email", kind: "pii", confidence: "certain", start: 0, end: 14, provenance: { guardrail: "sensitive_content", detector: "email" } }
        ]
    });

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "new@example.de " } });
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));

    expect(await screen.findByText("document_library.review_new_findings_notice")).toBeInTheDocument();
    expect(within(screen.getByRole("complementary")).getByText("new@example.de")).toBeInTheDocument();
    expect(confirmDocumentReviewApi).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "document_library.review_confirm" })).toBeDisabled();
});

it("does not offer upload cancellation after parsing and defers clean reviews or asks on unsaved edits", async () => {
    const onResult = vi.fn();

    render(<ReviewHarness onResult={onResult} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    await screen.findByRole("dialog");
    expect(screen.queryByRole("button", { name: "document_library.review_discard_upload" })).not.toBeInTheDocument();

    // Clean review: "Review later" defers directly, the stored draft already matches the server state
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { hidden: true })).not.toBeInTheDocument());
    expect(onResult).toHaveBeenCalledWith({ id: "review-1", filename: "document.txt", status: "pending_review" });
    expect(saveDocumentReviewTextApi).not.toHaveBeenCalled();

    // Dirty review: "Review later" opens the defer dialog; "Keep reviewing" closes it and keeps the editor
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "draft " } });
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));
    expect(await screen.findByText("document_library.review_defer_title")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_keep_reviewing" }));
    await waitFor(() => expect(screen.queryByText("document_library.review_defer_title")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: "document_library.review_later" })).toHaveFocus());
    expect(editor).toHaveTextContent("draft email phone");
    expect(onResult).toHaveBeenCalledTimes(1);

    // "Discard" defers without saving
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_discard_confirm" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { hidden: true })).not.toBeInTheDocument());
    expect(onResult).toHaveBeenCalledTimes(2);
    expect(saveDocumentReviewTextApi).not.toHaveBeenCalled();
    expect(cancelDocumentReviewApi).not.toHaveBeenCalled();
});

it("saves a draft with composed redactions and defers without confirming", async () => {
    const onResult = vi.fn();
    vi.mocked(saveDocumentReviewTextApi).mockResolvedValue({ ...snapshot, text: "draft [REDACTED: EMAIL, PHONE] phone", edited: true });

    render(<ReviewHarness onResult={onResult} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    const sidebar = await screen.findByRole("complementary");
    fireEvent.paste(editor, { clipboardData: { getData: () => "draft " } });
    fireEvent.click(within(sidebar).getAllByRole("button", { name: "document_library.review_redact_short" })[0]);

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft" }));

    await waitFor(() => expect(onResult).toHaveBeenCalledWith({ id: "review-1", filename: "document.txt", status: "pending_review" }));
    expect(saveDocumentReviewTextApi).toHaveBeenCalledWith("review-1", "revision-1", "draft [REDACTED: EMAIL, PHONE] phone");
    expect(confirmDocumentReviewApi).not.toHaveBeenCalled();
});

it("saves a draft from unsubmitted decisions without text edits", async () => {
    const onResult = vi.fn();
    vi.mocked(saveDocumentReviewTextApi).mockResolvedValue({ ...snapshot, text: "[REDACTED: EMAIL, PHONE] phone", edited: true });

    render(<ReviewHarness onResult={onResult} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const sidebar = await screen.findByRole("complementary");
    fireEvent.click(within(sidebar).getAllByRole("button", { name: "document_library.review_redact_short" })[0]);

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft" }));

    await waitFor(() => expect(saveDocumentReviewTextApi).toHaveBeenCalledWith("review-1", "revision-1", "[REDACTED: EMAIL, PHONE] phone"));
    expect(onResult).toHaveBeenCalledWith({ id: "review-1", filename: "document.txt", status: "pending_review" });
});

it("keeps the editor open and surfaces an error when the draft save fails, then defers on discard", async () => {
    const onResult = vi.fn();
    vi.mocked(saveDocumentReviewTextApi).mockRejectedValue(new Error("scan failed"));

    render(<ReviewHarness onResult={onResult} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "draft " } });

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft" }));

    expect(await screen.findByText("document_library.review_save_draft_error")).toBeInTheDocument();
    expect(onResult).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later", hidden: true }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_discard_confirm" }));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith({ id: "review-1", filename: "document.txt", status: "pending_review" }));
    expect(saveDocumentReviewTextApi).toHaveBeenCalledTimes(1);
});

it("shows the revision conflict notice when the draft save hits a stale revision", async () => {
    const onResult = vi.fn();
    vi.mocked(saveDocumentReviewTextApi).mockRejectedValue(new ApiError("The document changed", 409));

    render(<ReviewHarness onResult={onResult} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "draft " } });

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft" }));

    expect(await screen.findByText("document_library.review_revision_conflict_notice")).toBeInTheDocument();
    expect(onResult).not.toHaveBeenCalled();
});

it("saves the stashed conflict draft when deferring after a reload", async () => {
    const onResult = vi.fn();
    vi.mocked(saveDocumentReviewTextApi)
        .mockRejectedValueOnce(new ApiError("The document changed", 409))
        .mockResolvedValueOnce({ ...snapshot, revision: "revision-2" });
    vi.mocked(getDocumentReviewApi).mockResolvedValue({ ...snapshot, revision: "revision-2" });

    render(<ReviewHarness onResult={onResult} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "unsaved " } });

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft" }));

    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_reload", hidden: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "document_library.review_later", hidden: true })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later", hidden: true }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft", hidden: true }));

    await waitFor(() => expect(onResult).toHaveBeenCalledWith({ id: "review-1", filename: "document.txt", status: "pending_review" }));
    expect(saveDocumentReviewTextApi).toHaveBeenLastCalledWith("review-1", "revision-2", "unsaved email phone");
});

it("stashes composed draft text with pending redactions when reloading after a conflict", async () => {
    const onResult = vi.fn();
    vi.mocked(saveDocumentReviewTextApi)
        .mockRejectedValueOnce(new ApiError("The document changed", 409))
        .mockResolvedValueOnce({ ...snapshot, revision: "revision-2" });
    vi.mocked(getDocumentReviewApi).mockResolvedValue({ ...snapshot, revision: "revision-2" });

    render(<ReviewHarness onResult={onResult} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    const sidebar = await screen.findByRole("complementary");
    fireEvent.paste(editor, { clipboardData: { getData: () => "draft " } });
    fireEvent.click(within(sidebar).getAllByRole("button", { name: "document_library.review_redact_short" })[0]);

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft" }));

    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_reload", hidden: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "document_library.review_later", hidden: true })).toBeEnabled());

    // the reload cleared the decision; the stashed draft must still carry the composed redaction
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later", hidden: true }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft", hidden: true }));

    await waitFor(() => expect(onResult).toHaveBeenCalledWith({ id: "review-1", filename: "document.txt", status: "pending_review" }));
    expect(saveDocumentReviewTextApi).toHaveBeenLastCalledWith("review-1", "revision-2", "draft [REDACTED: EMAIL, PHONE] phone");
});

it("shows the draft save error alongside the stashed conflict draft notice", async () => {
    const onResult = vi.fn();
    vi.mocked(saveDocumentReviewTextApi).mockRejectedValueOnce(new ApiError("The document changed", 409)).mockRejectedValueOnce(new Error("scan failed"));
    vi.mocked(getDocumentReviewApi).mockResolvedValue({ ...snapshot, revision: "revision-2" });

    render(<ReviewHarness onResult={onResult} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "unsaved " } });

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft" }));

    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_reload", hidden: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "document_library.review_later", hidden: true })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later", hidden: true }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft", hidden: true }));

    expect(await screen.findByText("document_library.review_save_draft_error")).toBeInTheDocument();
    expect(screen.getByText("document_library.review_conflict_draft_notice")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "document_library.review_reapply_edits", hidden: true })).toBeEnabled();
    expect(onResult).not.toHaveBeenCalled();
});

it("keeps the stashed conflict draft across a second conflict reload", async () => {
    const onResult = vi.fn();
    vi.mocked(saveDocumentReviewTextApi)
        .mockRejectedValueOnce(new ApiError("The document changed", 409))
        .mockRejectedValueOnce(new ApiError("The document changed", 409))
        .mockResolvedValueOnce({ ...snapshot, revision: "revision-3" });
    vi.mocked(getDocumentReviewApi).mockResolvedValue({ ...snapshot, revision: "revision-2" });

    render(<ReviewHarness onResult={onResult} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "unsaved " } });

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft" }));

    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_reload", hidden: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "document_library.review_later", hidden: true })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later", hidden: true }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft", hidden: true }));

    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_reload", hidden: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "document_library.review_later", hidden: true })).toBeEnabled());

    // the second reload must not replace the stash with the server text
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later", hidden: true }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft", hidden: true }));

    await waitFor(() => expect(onResult).toHaveBeenCalledWith({ id: "review-1", filename: "document.txt", status: "pending_review" }));
    expect(saveDocumentReviewTextApi).toHaveBeenLastCalledWith("review-1", "revision-2", "unsaved email phone");
});

it("requires resolving the conflict stash before saving after new edits", async () => {
    const onResult = vi.fn();
    vi.mocked(saveDocumentReviewTextApi).mockRejectedValueOnce(new ApiError("The document changed", 409));
    vi.mocked(getDocumentReviewApi).mockResolvedValue({ ...snapshot, revision: "revision-2" });

    render(<ReviewHarness onResult={onResult} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "unsaved " } });

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft" }));

    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_reload", hidden: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "document_library.review_later", hidden: true })).toBeEnabled());

    // type a new edit instead of reapplying the stash
    fireEvent.paste(screen.getByRole("textbox", { name: "document_library.review_edit_text_label" }), {
        clipboardData: { getData: () => "more " }
    });

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later", hidden: true }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft", hidden: true }));

    expect(await screen.findByText("document_library.review_stash_unresolved_error")).toBeInTheDocument();
    expect(saveDocumentReviewTextApi).toHaveBeenCalledTimes(1);
    expect(onResult).not.toHaveBeenCalled();
});

it("requires resolving the conflict stash before confirming after new edits", async () => {
    const onResult = vi.fn();
    vi.mocked(saveDocumentReviewTextApi)
        .mockRejectedValueOnce(new ApiError("The document changed", 409))
        .mockResolvedValue({ ...snapshot, occurrences: [], revision: "revision-2" });
    vi.mocked(getDocumentReviewApi).mockResolvedValue({ ...snapshot, occurrences: [], revision: "revision-2" });

    render(<ReviewHarness onResult={onResult} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "unsaved " } });

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft" }));

    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_reload", hidden: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "document_library.review_later", hidden: true })).toBeEnabled());

    // type a new edit instead of reapplying the stash
    fireEvent.paste(screen.getByRole("textbox", { name: "document_library.review_edit_text_label" }), {
        clipboardData: { getData: () => "more " }
    });

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));

    expect(await screen.findByText("document_library.review_stash_unresolved_error")).toBeInTheDocument();
    expect(saveDocumentReviewTextApi).toHaveBeenCalledTimes(1);
    expect(confirmDocumentReviewApi).not.toHaveBeenCalled();
    expect(onResult).not.toHaveBeenCalled();
});

it("requires discarding the conflict stash before confirming a clean refreshed snapshot", async () => {
    const onResult = vi.fn();
    vi.mocked(saveDocumentReviewTextApi).mockRejectedValueOnce(new ApiError("The document changed", 409));
    vi.mocked(getDocumentReviewApi).mockResolvedValue({ ...snapshot, occurrences: [], revision: "revision-2" });
    vi.mocked(confirmDocumentReviewApi).mockResolvedValueOnce({ id: "review-1" } as DocumentMetadata);

    render(<ReviewHarness onResult={onResult} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "unsaved " } });

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft" }));

    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_reload", hidden: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "document_library.review_later", hidden: true })).toBeEnabled());

    // the refreshed snapshot is clean, but the stash still holds the pre-reload draft
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));
    expect(await screen.findByText("document_library.review_stash_unresolved_error")).toBeInTheDocument();
    expect(confirmDocumentReviewApi).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_discard_stash" }));
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));

    await waitFor(() => expect(confirmDocumentReviewApi).toHaveBeenCalledWith("review-1", "revision-2"));
    expect(onResult).toHaveBeenCalled();
});

it("blocks the conflict reload retry while the stash coexists with unsaved edits", async () => {
    const onResult = vi.fn();
    vi.mocked(saveDocumentReviewTextApi).mockRejectedValueOnce(new ApiError("The document changed", 409));
    vi.mocked(getDocumentReviewApi)
        .mockRejectedValueOnce(new Error("network down"))
        .mockResolvedValue({ ...snapshot, revision: "revision-2" });

    render(<ReviewHarness onResult={onResult} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "unsaved " } });

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft" }));

    // the first reload attempt fails; the stash is set and the editor keeps the edits
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_reload", hidden: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "document_library.review_reload", hidden: true })).toBeEnabled());

    // type more instead of resolving the stash
    fireEvent.paste(screen.getByRole("textbox", { name: "document_library.review_edit_text_label" }), {
        clipboardData: { getData: () => "more " }
    });

    const reloadCallsBefore = vi.mocked(getDocumentReviewApi).mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_reload", hidden: true }));

    expect(await screen.findByText("document_library.review_stash_unresolved_error")).toBeInTheDocument();
    expect(vi.mocked(getDocumentReviewApi).mock.calls.length).toBe(reloadCallsBefore);
    expect(onResult).not.toHaveBeenCalled();
});

it("clears the undo history across a conflict reload and a stash reapply", async () => {
    const onResult = vi.fn();
    vi.mocked(saveDocumentReviewTextApi).mockRejectedValueOnce(new ApiError("The document changed", 409));
    vi.mocked(getDocumentReviewApi).mockResolvedValue({ ...snapshot, revision: "revision-2" });

    render(<ReviewHarness onResult={onResult} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "unsaved " } });

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft" }));

    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_reload", hidden: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "document_library.review_later", hidden: true })).toBeEnabled());

    const sidebar = screen.getByRole("complementary");
    const toolbarUndo = () => screen.getAllByRole("button", { name: "document_library.review_undo" }).find(button => !sidebar.contains(button))!;

    // the reload replaced the snapshot, so the pre-conflict history is already gone
    await waitFor(() => expect(toolbarUndo()).toBeDisabled());

    // a decision made against the refreshed snapshot ...
    fireEvent.click(within(sidebar).getAllByRole("button", { name: "document_library.review_redact_short" })[0]);
    expect(toolbarUndo()).toBeEnabled();

    // ... must not survive the reapply as a stale undo entry
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_reapply_edits" }));
    expect(toolbarUndo()).toBeDisabled();
});

it("requires resolving the conflict stash before saving after new decisions", async () => {
    const onResult = vi.fn();
    vi.mocked(saveDocumentReviewTextApi).mockRejectedValueOnce(new ApiError("The document changed", 409));
    vi.mocked(getDocumentReviewApi).mockResolvedValue({ ...snapshot, revision: "revision-2" });

    render(<ReviewHarness onResult={onResult} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "unsaved " } });

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft" }));

    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_reload", hidden: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "document_library.review_later", hidden: true })).toBeEnabled());

    // make a new redact decision on the refreshed snapshot instead of reapplying the stash
    const sidebar = screen.getByRole("complementary");
    fireEvent.click(within(sidebar).getAllByRole("button", { name: "document_library.review_redact_short" })[0]);

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later", hidden: true }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft", hidden: true }));

    expect(await screen.findByText("document_library.review_stash_unresolved_error")).toBeInTheDocument();
    expect(saveDocumentReviewTextApi).toHaveBeenCalledTimes(1);
    expect(onResult).not.toHaveBeenCalled();
});

it("clears decisions made after the reload when the conflict stash is reapplied", async () => {
    const onResult = vi.fn();
    vi.mocked(saveDocumentReviewTextApi)
        .mockRejectedValueOnce(new ApiError("The document changed", 409))
        .mockResolvedValueOnce({ ...snapshot, revision: "revision-3" });
    vi.mocked(getDocumentReviewApi).mockResolvedValue({ ...snapshot, revision: "revision-2" });

    render(<ReviewHarness onResult={onResult} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "unsaved " } });

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft" }));

    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_reload", hidden: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "document_library.review_later", hidden: true })).toBeEnabled());

    // decision made on the refreshed snapshot must not be applied to the re-applied stash text
    const sidebar = screen.getByRole("complementary");
    fireEvent.click(within(sidebar).getAllByRole("button", { name: "document_library.review_redact_short" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_reapply_edits" }));

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later", hidden: true }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_save_draft", hidden: true }));

    await waitFor(() => expect(onResult).toHaveBeenCalledWith({ id: "review-1", filename: "document.txt", status: "pending_review" }));
    expect(saveDocumentReviewTextApi).toHaveBeenLastCalledWith("review-1", "revision-2", "unsaved email phone");
});

it("always opens the defer dialog when finding decisions have not been submitted", async () => {
    const onResult = vi.fn();
    render(<ReviewHarness onResult={onResult} />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const sidebar = await screen.findByRole("complementary");

    fireEvent.click(within(sidebar).getAllByRole("button", { name: "document_library.review_redact_short" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_later" }));

    expect(await screen.findByText("document_library.review_defer_title")).toBeInTheDocument();
    expect(onResult).not.toHaveBeenCalled();
});

const classificationConfig = {
    ...DEFAULT_APP_CONFIG,
    classifications: {
        confidentiality: {
            levels: [
                { id: "public", value: 0, title: "Public", supported: true },
                { id: "internal", value: 1, title: "Internal", supported: true }
            ]
        },
        personal_data: { levels: [] }
    }
};
const unclassifiedSnapshot: DocumentReviewSnapshot = { ...snapshot, occurrences: [], findings: [], source_confidentiality_level_id: null };

it("offers a reload instead of a stale retry after a revision conflict during classification", async () => {
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(unclassifiedSnapshot);
    vi.mocked(confirmDocumentReviewApi).mockRejectedValueOnce(new ApiError("The document changed while it was being reviewed.", 409));
    vi.mocked(getDocumentReviewApi).mockResolvedValueOnce({
        ...unclassifiedSnapshot,
        revision: "revision-2",
        occurrences: [snapshot.occurrences[2]]
    });

    render(
        <ConfigContext.Provider value={classificationConfig}>
            <ReviewHarness />
        </ConfigContext.Provider>
    );
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    fireEvent.click(await screen.findByRole("radio", { name: /Internal/ }));
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));

    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_reload" }));
    await waitFor(() => expect(getDocumentReviewApi).toHaveBeenCalledWith("review-1"));
    expect(confirmDocumentReviewApi).toHaveBeenCalledTimes(1);

    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_and_edit" }));
    expect(await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" })).toBeInTheDocument();
    expect(confirmDocumentReviewApi).toHaveBeenCalledTimes(1);
});

it("blocks cancelling a classification-only review while publication is pending", async () => {
    const onResult = vi.fn();
    let publish!: (document: DocumentMetadata) => void;
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(unclassifiedSnapshot);
    vi.mocked(confirmDocumentReviewApi).mockReturnValueOnce(new Promise(resolve => (publish = resolve)));

    render(
        <ConfigContext.Provider value={classificationConfig}>
            <ReviewHarness onResult={onResult} />
        </ConfigContext.Provider>
    );
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    fireEvent.click(await screen.findByRole("radio", { name: /Internal/ }));
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));

    const cancel = await screen.findByRole("button", { name: "common.cancel" });
    expect(cancel).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onResult).not.toHaveBeenCalled();

    await act(async () => publish({ id: "review-1" } as DocumentMetadata));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith({ id: "review-1" }));
});

it("preserves whitespace from native edits when rescanning", async () => {
    vi.mocked(startDocumentReviewApi).mockResolvedValue({ ...snapshot, text: "plain text", occurrences: [] });
    vi.mocked(saveDocumentReviewTextApi).mockResolvedValue({ ...snapshot, text: "  plain\n  text", occurrences: [], revision: "new" });
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    editor.firstChild!.nodeValue = "  plain\n  text";
    fireEvent.input(editor, { inputType: "insertText" });
    await screen.findByText("document_library.review_subtitle_chars_edited");
    vi.mocked(confirmDocumentReviewApi).mockResolvedValueOnce({ id: "review-1" } as DocumentMetadata);
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));
    await waitFor(() => expect(saveDocumentReviewTextApi).toHaveBeenCalledWith("review-1", "revision-1", "  plain\n  text"));
});

it("keeps the draft when rescanning fails and stays retryable", async () => {
    vi.mocked(startDocumentReviewApi).mockResolvedValue({ ...snapshot, occurrences: [] });
    vi.mocked(saveDocumentReviewTextApi).mockRejectedValue(new Error("scan failed"));
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "new " } });
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));

    expect(await screen.findByText("document_library.review_dirty_error")).toBeInTheDocument();
    expect(editor).toHaveTextContent("new email phone");
    expect(screen.queryByRole("button", { name: "document_library.review_reload" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "document_library.review_confirm" })).toBeEnabled();
});

it("keeps busy-document errors retryable instead of treating them as revision conflicts", async () => {
    const cleanSnapshot = { ...snapshot, occurrences: [] };
    const savedSnapshot = { ...cleanSnapshot, text: "new email phone", revision: "revision-2", edited: true };
    vi.mocked(startDocumentReviewApi).mockResolvedValue(cleanSnapshot);
    vi.mocked(saveDocumentReviewTextApi).mockRejectedValueOnce(new ApiError("Document is busy. Retry review.", 409)).mockResolvedValueOnce(savedSnapshot);
    vi.mocked(confirmDocumentReviewApi).mockResolvedValueOnce({ id: "review-1" } as DocumentMetadata);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "new " } });
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));

    expect(await screen.findByText("document_library.review_busy_notice")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "document_library.review_edit_text_label" })).toHaveTextContent("new email phone");
    expect(screen.queryByRole("button", { name: "document_library.review_reload" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));

    await waitFor(() => expect(saveDocumentReviewTextApi).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(confirmDocumentReviewApi).toHaveBeenCalledWith("review-1", "revision-2"));
});

it("loads a conflicting revision without misapplying findings and allows reapplying the local draft", async () => {
    const initialClean = { ...snapshot, occurrences: [] };
    const currentSnapshot = {
        ...snapshot,
        text: "newer email phone",
        occurrences: [{ ...snapshot.occurrences[0], start: 6, end: 11 }],
        revision: "revision-2"
    };
    const savedSnapshot = {
        ...currentSnapshot,
        text: "unsaved email phone",
        occurrences: [],
        revision: "revision-3"
    };
    vi.mocked(startDocumentReviewApi).mockResolvedValue(initialClean);
    vi.mocked(saveDocumentReviewTextApi).mockRejectedValueOnce(new ApiError("The document changed", 409)).mockResolvedValueOnce(savedSnapshot);
    vi.mocked(getDocumentReviewApi).mockResolvedValue(currentSnapshot);
    vi.mocked(confirmDocumentReviewApi).mockResolvedValueOnce({ id: "review-1" } as DocumentMetadata);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "unsaved " } });
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));

    const reload = await screen.findByRole("button", { name: "document_library.review_reload" });
    expect(screen.getByRole("button", { name: "document_library.review_confirm" })).toBeDisabled();
    fireEvent.click(reload);

    await waitFor(() => expect(screen.getByRole("textbox", { name: "document_library.review_edit_text_label" })).toHaveTextContent("newer email phone"));
    const reapplyBtn = screen.getByRole("button", { name: "document_library.review_reapply_edits" });
    fireEvent.click(reapplyBtn);

    await waitFor(() => expect(screen.getByRole("textbox", { name: "document_library.review_edit_text_label" })).toHaveTextContent("unsaved email phone"));
    expect(screen.getByRole("textbox", { name: "document_library.review_edit_text_label" }).querySelector("mark")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));
    await waitFor(() => expect(saveDocumentReviewTextApi).toHaveBeenLastCalledWith("review-1", "revision-2", "unsaved email phone"));
    await waitFor(() => expect(confirmDocumentReviewApi).toHaveBeenCalledWith("review-1", "revision-3"));
});

it("warns before leaving or refreshing while a conflicted draft is available to reapply", async () => {
    const initialClean = { ...snapshot, occurrences: [] };
    const currentSnapshot = {
        ...snapshot,
        text: "newer email phone",
        occurrences: [{ ...snapshot.occurrences[0], start: 6, end: 11 }],
        revision: "revision-2"
    };
    vi.mocked(startDocumentReviewApi).mockResolvedValue(initialClean);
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
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_reload" }));

    const reapplyButton = await screen.findByRole("button", { name: "document_library.review_reapply_edits" });
    const beforeUnload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);

    await act(async () => {
        await router.navigate(-1);
    });
    expect(await screen.findByText("document_library.review_leave_title")).toBeInTheDocument();
    expect(reapplyButton).toBeInTheDocument();
});

it("does not carry an aborted review's conflict draft into the next queued review", async () => {
    const controller = new AbortController();
    const firstSnapshot = { ...snapshot, id: "document-a", filename: "A.txt", occurrences: [] };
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
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));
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
    fireEvent.paste(editor, { clipboardData: { getData: () => "new " } });

    await act(async () => {
        await router.navigate(-1);
    });
    expect(await screen.findByText("document_library.review_leave_title")).toBeInTheDocument();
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
    const savedSnapshot = { ...snapshot, text: "updated email phone", occurrences: [], revision: "revision-2" };
    let finishSave!: (value: DocumentReviewSnapshot) => void;
    let finishCancel!: () => void;
    vi.mocked(startDocumentReviewApi).mockResolvedValue({ ...snapshot, id: "document-a", text: "email phone", occurrences: [] });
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
    vi.mocked(confirmDocumentReviewApi).mockResolvedValueOnce({ id: "document-a" } as DocumentMetadata);
    render(<QueuedReviewHarness scope="first" queuedSignal={controller.signal} />);

    fireEvent.click(screen.getByRole("button", { name: "Open A" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    fireEvent.paste(editor, { clipboardData: { getData: () => "updated " } });
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));
    await waitFor(() => expect(editor).toHaveAttribute("aria-readonly", "true"));

    fireEvent.click(screen.getByTestId("queue-document-b"));
    await waitFor(() => expect(startDocumentReviewApi).toHaveBeenCalledTimes(2));
    controller.abort();
    await waitFor(() => expect(cancelDocumentReviewApi).toHaveBeenCalledWith("document-b"));
    await act(async () => finishCancel());
    expect(editor).toHaveAttribute("aria-readonly", "true");

    await act(async () => finishSave(savedSnapshot));
    await waitFor(() => expect(confirmDocumentReviewApi).toHaveBeenCalledWith("document-a", "revision-2"));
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

it("confirms valid source classifications in one click and renders inline controls only when replacement or final personal-data confirmation is required", async () => {
    const classifiedConfig = {
        ...DEFAULT_APP_CONFIG,
        classifications: {
            confidentiality: {
                levels: [
                    { id: "public", value: 0, title: "Public", supported: true },
                    { id: "internal", value: 1, title: "Internal", supported: true },
                    { id: "confidential", value: 2, title: "Confidential", supported: false }
                ]
            },
            personal_data: {
                levels: [
                    { id: "none", value: 0, title: "No personal data", supported: true },
                    { id: "personal", value: 1, title: "Personal data", supported: false }
                ]
            }
        }
    };

    // Standard upload where source confidentiality and personal data are already supported -> zero extra classification UI
    const readySnapshot: DocumentReviewSnapshot = {
        ...snapshot,
        occurrences: [],
        findings: [],
        source_confidentiality_level_id: "internal",
        source_confidentiality_usable: true,
        source_personal_data_level_id: "none"
    };
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(readySnapshot);
    vi.mocked(confirmDocumentReviewApi).mockResolvedValueOnce({ id: readySnapshot.id } as DocumentMetadata);

    const firstRender = render(
        <ConfigContext.Provider value={classifiedConfig}>
            <ReviewHarness />
        </ConfigContext.Provider>
    );
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const directConfirm = await screen.findByRole("button", { name: "document_library.review_confirm" });
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(directConfirm).toBeEnabled();
    fireEvent.click(directConfirm);
    await waitFor(() =>
        expect(confirmDocumentReviewApi).toHaveBeenCalledWith(readySnapshot.id, readySnapshot.revision, {
            source_confidentiality_level_id: "internal",
            confidentiality_level_id: "internal",
            source_personal_data_level_id: "none",
            personal_data_level_id: "none"
        })
    );
    firstRender.unmount();

    // Unsupported source personal data -> prompts inline in sidebar only for final personal data
    const remediationSnapshot: DocumentReviewSnapshot = {
        ...snapshot,
        occurrences: [],
        findings: [],
        source_confidentiality_level_id: "internal",
        source_confidentiality_usable: true,
        source_personal_data_level_id: "personal"
    };
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(remediationSnapshot);
    vi.mocked(confirmDocumentReviewApi).mockResolvedValueOnce({ id: remediationSnapshot.id } as DocumentMetadata);

    const secondRender = render(
        <ConfigContext.Provider value={classifiedConfig}>
            <ReviewHarness />
        </ConfigContext.Provider>
    );
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const remediationConfirm = await screen.findByRole("button", { name: "document_library.review_confirm" });
    expect(screen.queryByRole("textbox", { name: "document_library.review_edit_text_label" })).not.toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /Internal/ })).not.toBeInTheDocument();
    expect(remediationConfirm).toBeDisabled();

    fireEvent.click(screen.getByRole("radio", { name: /No personal data/ }));
    expect(remediationConfirm).toBeEnabled();
    fireEvent.click(remediationConfirm);
    await waitFor(() =>
        expect(confirmDocumentReviewApi).toHaveBeenLastCalledWith(remediationSnapshot.id, remediationSnapshot.revision, {
            source_confidentiality_level_id: "internal",
            confidentiality_level_id: "internal",
            source_personal_data_level_id: "personal",
            personal_data_level_id: "none"
        })
    );
    secondRender.unmount();

    // Unusable source confidentiality without findings -> confirms directly via the classification dialog without opening the editor
    const unusableSnapshot: DocumentReviewSnapshot = {
        ...snapshot,
        occurrences: [],
        findings: [],
        source_confidentiality_level_id: "removed-level",
        source_confidentiality_usable: false
    };
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(unusableSnapshot);
    vi.mocked(confirmDocumentReviewApi).mockResolvedValueOnce({ id: unusableSnapshot.id } as DocumentMetadata);

    const thirdRender = render(
        <ConfigContext.Provider
            value={{
                ...classifiedConfig,
                classifications: { ...classifiedConfig.classifications, personal_data: { levels: [] } }
            }}
        >
            <ReviewHarness />
        </ConfigContext.Provider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const replaceConfirm = await screen.findByRole("button", { name: "document_library.review_confirm" });
    expect(screen.queryByRole("textbox", { name: "document_library.review_edit_text_label" })).not.toBeInTheDocument();
    expect(replaceConfirm).toBeDisabled();

    // Unsupported level stays visible with "Not allowed" and blocks confirmation when selected
    fireEvent.click(screen.getByRole("radio", { name: /Confidential/ }));
    expect(screen.getByText("document_library.classification_blocked")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "document_library.review_confirm" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: /Internal/ }));
    const enabledReplaceConfirm = screen.getByRole("button", { name: "document_library.review_confirm" });
    expect(enabledReplaceConfirm).toBeEnabled();
    fireEvent.click(enabledReplaceConfirm);

    await waitFor(() =>
        expect(confirmDocumentReviewApi).toHaveBeenLastCalledWith(unusableSnapshot.id, unusableSnapshot.revision, {
            source_confidentiality_level_id: "internal"
        })
    );
    thirdRender.unmount();

    // Unusable source confidentiality WITH findings -> classification dialog first, then hands off to pure review editor
    const unusableWithFindings: DocumentReviewSnapshot = {
        ...snapshot,
        occurrences: [snapshot.occurrences[2]],
        source_confidentiality_level_id: "removed-level",
        source_confidentiality_usable: false
    };
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(unusableWithFindings);
    vi.mocked(submitDocumentReviewDecisionsApi).mockResolvedValueOnce({ ...unusableWithFindings, revision: "revision-2" });
    vi.mocked(confirmDocumentReviewApi).mockResolvedValueOnce({ id: unusableWithFindings.id } as DocumentMetadata);

    render(
        <ConfigContext.Provider
            value={{
                ...classifiedConfig,
                classifications: { ...classifiedConfig.classifications, personal_data: { levels: [] } }
            }}
        >
            <ReviewHarness />
        </ConfigContext.Provider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const continueToReview = await screen.findByRole("button", { name: "document_library.review_and_edit" });
    expect(continueToReview).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: /Internal/ }));
    expect(continueToReview).toBeEnabled();
    fireEvent.click(continueToReview);

    await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_accept_short" }));
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));

    await waitFor(() =>
        expect(confirmDocumentReviewApi).toHaveBeenLastCalledWith(unusableWithFindings.id, "revision-2", {
            source_confidentiality_level_id: "internal"
        })
    );
});

it("clears a prior classification error message when a subsequent reload fails", async () => {
    const cleanSnapshot: DocumentReviewSnapshot = { ...snapshot, occurrences: [], findings: [] };
    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(cleanSnapshot);
    vi.mocked(confirmDocumentReviewApi).mockRejectedValueOnce(new ApiError("Retired level", 422, undefined, undefined, "retired"));
    vi.mocked(getDocumentReviewApi).mockRejectedValueOnce(new Error("network down"));

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    fireEvent.click(await screen.findByRole("button", { name: "document_library.review_confirm" }));
    await waitFor(() => expect(screen.getByTestId("document-review-status")).toHaveTextContent("document_library.classification_issue_retired"));

    fireEvent.click(screen.getByRole("button", { name: "document_library.review_reload" }));
    await waitFor(() => expect(screen.getByTestId("document-review-status")).toHaveTextContent("document_library.review_error"));
});

it("undoes and redoes sidebar finding decisions interleaved with editor edits", async () => {
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    const sidebar = screen.getByRole("complementary");

    const undoButton = screen.getByRole("button", { name: "document_library.review_undo" });
    const redoButton = screen.getByRole("button", { name: "document_library.review_redo" });
    expect(undoButton).toBeDisabled();
    expect(redoButton).toBeDisabled();

    // 1. Redact a finding via the sidebar list
    const thirdRow = within(sidebar).getAllByRole("button", { name: "document_library.review_redact_short" }).at(-1)!;
    fireEvent.click(thirdRow);
    expect(thirdRow).toHaveAttribute("aria-pressed", "true");
    expect(undoButton).toBeEnabled();

    // 2. Make a manual text edit in the editor
    fireEvent.paste(editor, { clipboardData: { getData: () => "note " } });
    expect(editor).toHaveTextContent("note email phone");

    // 3. Undo once -> reverts the manual text edit while keeping the sidebar decision
    fireEvent.click(undoButton);
    expect(editor).toHaveTextContent("email phone");
    expect(thirdRow).toHaveAttribute("aria-pressed", "true");
    expect(redoButton).toBeEnabled();

    // 4. Undo again -> reverts the sidebar redaction decision
    fireEvent.click(undoButton);
    expect(thirdRow).toHaveAttribute("aria-pressed", "false");
    expect(undoButton).toBeDisabled();

    // 5. Redo twice -> restores sidebar decision and then the manual text edit
    fireEvent.click(redoButton);
    expect(thirdRow).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(redoButton);
    expect(editor).toHaveTextContent("note email phone");
    expect(redoButton).toBeDisabled();
});

it("adopts the redacted revision before the accept-only POST and retries only the accept POST after a busy error", async () => {
    const redactedSnapshot: DocumentReviewSnapshot = {
        ...snapshot,
        revision: "revision-2",
        text: "[REDACTED: EMAIL, PHONE] phone",
        occurrences: [{ ...snapshot.occurrences[2], start: 25, end: 30 }]
    };
    const acceptedSnapshot: DocumentReviewSnapshot = { ...redactedSnapshot, revision: "revision-3" };

    vi.mocked(submitDocumentReviewDecisionsApi)
        .mockResolvedValueOnce(redactedSnapshot)
        .mockRejectedValueOnce(new ApiError("Document is busy.", 409))
        .mockResolvedValueOnce(acceptedSnapshot);
    vi.mocked(confirmDocumentReviewApi).mockResolvedValueOnce({ id: snapshot.id } as DocumentMetadata);

    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const sidebar = await screen.findByRole("complementary");

    // Redact the two overlapping findings on "email", accept "phone"
    const redactButtons = within(sidebar).getAllByRole("button", { name: "document_library.review_redact_short" });
    const acceptButtons = within(sidebar).getAllByRole("button", { name: "document_library.review_accept_short" });
    fireEvent.click(redactButtons[0]);
    fireEvent.click(redactButtons[1]);
    fireEvent.click(acceptButtons[2]);
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));

    // 2nd POST fails with 409 busy -> shows busy notice, keeps Confirm enabled on adopted revision-2
    expect(await screen.findByText("document_library.review_busy_notice")).toBeInTheDocument();
    expect(submitDocumentReviewDecisionsApi).toHaveBeenCalledTimes(2);
    expect(submitDocumentReviewDecisionsApi).toHaveBeenNthCalledWith(2, snapshot.id, "revision-2", [{ occurrence_index: 0, decision: "accept" }]);

    // Retrying submits ONLY the accept-only POST against revision-2 (does not repeat revision-1 redaction)
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));
    await waitFor(() => expect(confirmDocumentReviewApi).toHaveBeenCalledWith(snapshot.id, "revision-3"));
    expect(submitDocumentReviewDecisionsApi).toHaveBeenCalledTimes(3);
    expect(submitDocumentReviewDecisionsApi).toHaveBeenNthCalledWith(3, snapshot.id, "revision-2", [{ occurrence_index: 0, decision: "accept" }]);
});

it("preserves locally selected source classifications across rescans when server values are still empty", async () => {
    const classifiedConfig = {
        ...DEFAULT_APP_CONFIG,
        classifications: {
            confidentiality: {
                levels: [
                    { id: "public", value: 0, title: "Public", supported: true },
                    { id: "internal", value: 1, title: "Internal", supported: true }
                ]
            },
            personal_data: {
                levels: [{ id: "none", value: 0, title: "No personal data", supported: true }]
            }
        }
    };
    const unclassifiedSnapshot: DocumentReviewSnapshot = {
        ...snapshot,
        source_confidentiality_level_id: null,
        source_personal_data_level_id: null
    };
    const rescannedSnapshot: DocumentReviewSnapshot = {
        ...unclassifiedSnapshot,
        revision: "revision-2",
        text: "x [REDACTED: EMAIL, PHONE] phone",
        occurrences: [{ ...snapshot.occurrences[2], start: 27, end: 32 }]
    };

    vi.mocked(startDocumentReviewApi).mockResolvedValueOnce(unclassifiedSnapshot);
    vi.mocked(saveDocumentReviewTextApi).mockResolvedValueOnce(rescannedSnapshot);
    vi.mocked(cancelDocumentReviewApi).mockResolvedValueOnce(undefined);
    vi.mocked(submitDocumentReviewDecisionsApi).mockResolvedValueOnce({ ...rescannedSnapshot, revision: "revision-3" });
    vi.mocked(confirmDocumentReviewApi).mockResolvedValueOnce({ id: snapshot.id } as DocumentMetadata);

    render(
        <ConfigContext.Provider value={classifiedConfig}>
            <ReviewHarness />
        </ConfigContext.Provider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    fireEvent.click(await screen.findByRole("radio", { name: /Internal/ }));
    fireEvent.click(screen.getByRole("radio", { name: /No personal data/ }));
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_and_edit" }));

    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    const sidebar = screen.getByRole("complementary");
    fireEvent.paste(editor, { clipboardData: { getData: () => "x " } });
    for (const button of within(sidebar).getAllByRole("button", { name: "document_library.review_redact_short" })) {
        fireEvent.click(button);
    }
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));

    // Rescan returned an unreviewed finding while server classification is still null:
    // local classifications must stay preserved so the user can confirm after reviewing the remaining finding.
    expect(await screen.findByText("document_library.review_new_findings_notice")).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("complementary")).getByRole("button", { name: "document_library.review_accept_short" }));
    const confirmBtn = screen.getByRole("button", { name: "document_library.review_confirm" });
    expect(confirmBtn).toBeEnabled();
    fireEvent.click(confirmBtn);

    await waitFor(() =>
        expect(confirmDocumentReviewApi).toHaveBeenCalledWith(snapshot.id, "revision-3", {
            source_confidentiality_level_id: "internal",
            confidentiality_level_id: "internal",
            source_personal_data_level_id: "none",
            personal_data_level_id: "none"
        })
    );
});

it("does not offer upload cancellation when editing an existing document and lets bulk decisions be reset", async () => {
    function ExistingDocHarness() {
        const { reviewDocument, dialog } = useDocumentReview();
        return (
            <>
                <button onClick={() => void reviewDocument("document-1")}>Edit existing</button>
                {dialog}
            </>
        );
    }

    render(<ExistingDocHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Edit existing" }));
    const sidebar = await screen.findByRole("complementary");

    // Existing ready documents must not offer "Cancel upload"
    expect(screen.queryByRole("button", { name: "document_library.review_discard_upload" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "document_library.review_later" })).toBeInTheDocument();

    // Bulk redact -> switches bulk bar to "Reset all" -> clicking resets all decisions
    fireEvent.click(within(sidebar).getByRole("button", { name: "document_library.review_redact_all_open" }));
    const resetAll = within(sidebar).getByRole("button", { name: "document_library.review_reset_all_decisions" });
    expect(screen.getByRole("button", { name: "document_library.review_confirm" })).toBeEnabled();

    fireEvent.click(resetAll);
    expect(within(sidebar).getByRole("button", { name: "document_library.review_redact_all_open" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "document_library.review_confirm" })).toBeDisabled();
});

it("aborts and cancels review even after a saved edit adopts a new snapshot with findings", async () => {
    const controller = new AbortController();
    const onResult = vi.fn();
    const rescannedSnapshot: DocumentReviewSnapshot = {
        ...snapshot,
        revision: "revision-2",
        text: "x [REDACTED: EMAIL, PHONE] phone",
        occurrences: [{ ...snapshot.occurrences[2], start: 27, end: 32 }]
    };
    vi.mocked(saveDocumentReviewTextApi).mockResolvedValueOnce(rescannedSnapshot);
    vi.mocked(cancelDocumentReviewApi).mockResolvedValueOnce(undefined);

    function AbortAfterSaveHarness() {
        const { reviewDocument, dialog } = useDocumentReview();
        return (
            <>
                <button onClick={() => void reviewDocument("document-1", controller.signal).then(onResult)}>Open review</button>
                {dialog}
            </>
        );
    }

    render(<AbortAfterSaveHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    const editor = await screen.findByRole("textbox", { name: "document_library.review_edit_text_label" });
    const sidebar = screen.getByRole("complementary");

    fireEvent.paste(editor, { clipboardData: { getData: () => "x " } });
    fireEvent.click(within(sidebar).getByRole("button", { name: "document_library.review_redact_all_open" }));
    fireEvent.click(screen.getByRole("button", { name: "document_library.review_confirm" }));

    // Save adopted revision-2 and surfaced new findings
    expect(await screen.findByText("document_library.review_new_findings_notice")).toBeInTheDocument();

    // Aborting must still find the adopted task by resolve identity, cancel on server, and resolve to null
    controller.abort();
    await waitFor(() => expect(cancelDocumentReviewApi).toHaveBeenCalledWith("document-1"));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(null));
});
