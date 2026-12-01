// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type { DocumentMetadata, DocumentReviewSnapshot } from "../../api/models";
import { useDocumentReview } from "./useDocumentReview";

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
    startDocumentReviewApi: vi.fn(),
    submitDocumentReviewDecisionsApi: vi.fn()
}));

import { confirmDocumentReviewApi, startDocumentReviewApi } from "../../api/documents-client";

const snapshot: DocumentReviewSnapshot = {
    id: "review-1",
    filename: "document.txt",
    text: "email phone",
    occurrences: [
        { category: "email", kind: "pii", confidence: "certain", start: 0, end: 5, provenance: { guardrail: "sensitive_content", detector: "email" } },
        { category: "phone", kind: "pii", confidence: "likely", start: 0, end: 5, provenance: { guardrail: "sensitive_content", detector: "phone" } },
        { category: "phone", kind: "pii", confidence: "certain", start: 6, end: 11, provenance: { guardrail: "sensitive_content", detector: "phone" } }
    ],
    findings: [],
    revision: "revision-1",
    redacted: false
};

function ReviewHarness() {
    const { reviewDocument, dialog } = useDocumentReview();
    return (
        <>
            <button onClick={() => void reviewDocument("document-1")}>Open review</button>
            {dialog}
        </>
    );
}

function QueuedReviewHarness({ scope }: { scope: string }) {
    const { reviewDocument, dialog } = useDocumentReview(scope);
    return (
        <>
            <button onClick={() => void reviewDocument("document-a")}>Open A</button>
            <button onClick={() => void reviewDocument("document-b")}>Open B</button>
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

    const overlappingHighlight = await screen.findByRole("button", { name: "Finding 1: email, Finding 2: phone" });
    fireEvent.click(overlappingHighlight);

    expect(screen.getByRole("button", { name: "Finding 2: phone" })).toHaveAttribute("aria-current", "location");

    const thirdFinding = document.querySelector<HTMLElement>('[data-finding-index="2"] button');
    expect(thirdFinding).not.toBeNull();
    fireEvent.click(thirdFinding!);

    expect(thirdFinding).toHaveAttribute("aria-current", "location");
    expect(document.querySelector('[data-occurrence-indices="2"]')).toHaveAttribute("aria-current", "location");
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalled();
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
    fireEvent.click(screen.getByRole("button", { name: "Open B" }));
    await screen.findByText("B review");

    await act(async () => finishConfirmation({ id: "document-a" } as DocumentMetadata));

    expect(screen.getByText("B review")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "document_library.review_confirm" })).toBeEnabled();
});

it("moves directly to the next unreviewed finding and wraps around reviewed items", async () => {
    render(<ReviewHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    await screen.findByRole("button", { name: "Finding 1: email, Finding 2: phone" });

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
