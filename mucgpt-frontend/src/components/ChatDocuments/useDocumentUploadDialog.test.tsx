// @vitest-environment jsdom
import { useEffect, useState } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { uploadDocumentApi } from "../../api/documents-client";
import { ApiError } from "../../api/fetch-utils";
import type { ApplicationConfig, DocumentMetadata, PendingDocumentReviewReference } from "../../api/models";
import { DEFAULT_APP_CONFIG } from "../../constants";
import { ConfigContext } from "../../context/ConfigContext";
import { useDocumentUploadDialog, type UploadDialogOutcome } from "./useDocumentUploadDialog";

vi.mock("../../api/documents-client", () => ({
    uploadDocumentApi: vi.fn(),
    isPendingDocumentReviewReference: (result: { status?: string }) => result.status === "pending_review"
}));

const config: ApplicationConfig = {
    ...DEFAULT_APP_CONFIG,
    classifications: {
        confidentiality: {
            levels: [
                {
                    id: "public",
                    value: 0,
                    title: "Public",
                    description: "Approved for publication.",
                    info_url: "https://intranet.example.org/classification#public",
                    supported: true
                },
                {
                    id: "internal",
                    value: 1,
                    title: "Internal",
                    info_url: "https://intranet.example.org/classification#internal",
                    supported: true
                },
                { id: "confidential", value: 2, title: "Confidential", supported: false }
            ]
        },
        personal_data: { levels: [] }
    }
};

const readyDocument = (id: string, filename: string): DocumentMetadata => ({
    id,
    filename,
    mime_type: "text/plain",
    original_size: 4,
    text_length: 4,
    preview: "text",
    preview_kind: "initial_excerpt",
    path: `/documents/${id}.txt`,
    created_at: "2026-12-08",
    guardrails: { sensitive_content: { findings: [], occurrences: [], confirmed_at: null } }
});

type ReviewFn = (id: string, signal?: AbortSignal) => Promise<DocumentMetadata | PendingDocumentReviewReference | null>;

type HarnessProps = {
    files: File[];
    reviewDocument: ReviewFn;
    isReviewOpen?: boolean;
    onItemFinished?: (outcome: UploadDialogOutcome) => void | Promise<void>;
};

const Harness = ({ files, reviewDocument, isReviewOpen = false, onItemFinished }: HarnessProps) => {
    const [outcomes, setOutcomes] = useState<UploadDialogOutcome[] | null>(null);
    const { uploadFilesWithDialog, uploadDialog } = useDocumentUploadDialog({
        reviewDocument,
        isReviewOpen,
        onItemFinished
    });

    useEffect(() => {
        void uploadFilesWithDialog(files.map(file => ({ file }))).then(setOutcomes);
    }, [files, uploadFilesWithDialog]);

    return (
        <>
            {uploadDialog}
            <output aria-label="outcomes">{outcomes ? outcomes.map(entry => `${entry.file.name}:${entry.status}`).join(",") : "pending"}</output>
        </>
    );
};

beforeEach(() => {
    vi.clearAllMocks();
});

describe("useDocumentUploadDialog", () => {
    it("classifies, shows the in-dialog spinner during upload, and hands off seamlessly to review", async () => {
        let resolveUpload: (value: PendingDocumentReviewReference) => void = () => {};
        let resolveReview: (value: DocumentMetadata) => void = () => {};
        vi.mocked(uploadDocumentApi).mockReturnValue(new Promise(resolve => (resolveUpload = resolve)));
        const reviewDocument = vi.fn<ReviewFn>(() => new Promise(resolve => (resolveReview = resolve)));
        const files = [new File(["hello"], "report.pdf", { type: "application/pdf" })];

        const { rerender } = render(
            <ConfigContext.Provider value={config}>
                <Harness files={files} reviewDocument={reviewDocument} isReviewOpen={false} />
            </ConfigContext.Provider>
        );

        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByText("report.pdf")).toBeInTheDocument();
        expect(within(dialog).getByRole("link", { name: "document_library.classification_help" })).toHaveAttribute(
            "href",
            "https://intranet.example.org/classification"
        );
        expect(within(dialog).getByRole("button", { name: "document_library.classification_upload" })).toBeDisabled();

        fireEvent.click(within(dialog).getByRole("radio", { name: /^Internal/ }));
        fireEvent.click(within(dialog).getByRole("button", { name: "document_library.classification_upload" }));

        expect(await within(dialog).findByText("document_library.upload_checking")).toBeInTheDocument();
        expect(uploadDocumentApi).toHaveBeenCalledWith(files[0], expect.any(AbortSignal), { source_confidentiality_level_id: "internal" });

        // Upload finishes and review initialization runs while the spinner dialog stays open.
        await act(async () => resolveUpload({ id: "doc-1", filename: "report.pdf", status: "pending_review" }));
        expect(reviewDocument).toHaveBeenCalledWith("doc-1", expect.any(AbortSignal));
        expect(screen.getByRole("dialog")).toBeInTheDocument();

        // Once DocumentReviewDialog opens, the upload dialog closes cleanly in the same render.
        rerender(
            <ConfigContext.Provider value={config}>
                <Harness files={files} reviewDocument={reviewDocument} isReviewOpen />
            </ConfigContext.Provider>
        );
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

        // Review finishes -> outcome resolves without flashing the upload dialog back.
        rerender(
            <ConfigContext.Provider value={config}>
                <Harness files={files} reviewDocument={reviewDocument} isReviewOpen={false} />
            </ConfigContext.Provider>
        );
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

        await act(async () => resolveReview(readyDocument("doc-1", "report.pdf")));
        // Tabster's jsdom modalizer keeps aria-hidden on the test root when a modal unmounts without another focus target.
        await waitFor(() => expect(screen.getByRole("status", { name: "outcomes", hidden: true })).toHaveTextContent("report.pdf:ready"));
    });

    it("steps through multiple files one by one, skips blocked files, and uploads allowed ones", async () => {
        vi.mocked(uploadDocumentApi).mockResolvedValue(readyDocument("doc-2", "contract.pdf"));
        const reviewDocument = vi.fn<ReviewFn>();
        const files = [new File(["secret"], "personnel.pdf"), new File(["ok"], "contract.pdf")];

        render(
            <ConfigContext.Provider value={config}>
                <Harness files={files} reviewDocument={reviewDocument} />
            </ConfigContext.Provider>
        );

        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByText("personnel.pdf")).toBeInTheDocument();
        expect(within(dialog).getByText("document_library.classification_step")).toBeInTheDocument();

        fireEvent.click(within(dialog).getByRole("radio", { name: /^Confidential/ }));
        expect(within(dialog).getByText("document_library.classification_blocked")).toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole("button", { name: "document_library.classification_skip" }));

        expect(await within(dialog).findByText("contract.pdf")).toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole("radio", { name: /^Public/ }));
        fireEvent.click(within(dialog).getByRole("button", { name: "document_library.classification_upload" }));

        await waitFor(() => expect(screen.getByRole("status", { name: "outcomes" })).toHaveTextContent("personnel.pdf:skipped,contract.pdf:ready"));
        expect(uploadDocumentApi).toHaveBeenCalledTimes(1);
        expect(uploadDocumentApi).toHaveBeenCalledWith(files[1], expect.any(AbortSignal), { source_confidentiality_level_id: "public" });
    });

    it("shows upload errors in the dialog and retries without re-asking for classification", async () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        vi.mocked(uploadDocumentApi).mockRejectedValueOnce(new ApiError("Unsupported", 415)).mockResolvedValueOnce(readyDocument("doc-1", "report.pdf"));
        const reviewDocument = vi.fn<ReviewFn>();
        const files = [new File(["hello"], "report.pdf")];

        render(
            <ConfigContext.Provider value={config}>
                <Harness files={files} reviewDocument={reviewDocument} />
            </ConfigContext.Provider>
        );

        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByRole("radio", { name: /^Internal/ }));
        fireEvent.click(within(dialog).getByRole("button", { name: "document_library.classification_upload" }));

        expect(await within(dialog).findByText("document_library.upload_error_unsupported")).toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole("button", { name: "document_library.upload_retry" }));

        await waitFor(() => expect(screen.getByRole("status", { name: "outcomes" })).toHaveTextContent("report.pdf:ready"));
        expect(uploadDocumentApi).toHaveBeenCalledTimes(2);
        expect(uploadDocumentApi).toHaveBeenNthCalledWith(2, files[0], expect.any(AbortSignal), { source_confidentiality_level_id: "internal" });
        log.mockRestore();
    });

    it("retries review initialization without uploading a duplicate file", async () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        vi.mocked(uploadDocumentApi).mockResolvedValue({ id: "staged-1", filename: "report.pdf", status: "pending_review" });
        const reviewDocument = vi
            .fn<ReviewFn>()
            .mockRejectedValueOnce(new Error("temporary review init error"))
            .mockResolvedValueOnce(readyDocument("staged-1", "report.pdf"));
        const files = [new File(["hello"], "report.pdf")];

        render(
            <ConfigContext.Provider value={config}>
                <Harness files={files} reviewDocument={reviewDocument} />
            </ConfigContext.Provider>
        );

        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByRole("radio", { name: /^Internal/ }));
        fireEvent.click(within(dialog).getByRole("button", { name: "document_library.classification_upload" }));

        expect(await within(dialog).findByRole("button", { name: "document_library.upload_retry" })).toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole("button", { name: "document_library.upload_retry" }));

        await waitFor(() => expect(screen.getByRole("status", { name: "outcomes" })).toHaveTextContent("report.pdf:ready"));
        expect(uploadDocumentApi).toHaveBeenCalledTimes(1);
        expect(reviewDocument).toHaveBeenCalledTimes(2);
        log.mockRestore();
    });

    it("aborts the active upload when cancelled during checking", async () => {
        let capturedSignal: AbortSignal | undefined;
        vi.mocked(uploadDocumentApi).mockImplementation((_file, signal) => {
            capturedSignal = signal;
            return new Promise(() => {});
        });
        const reviewDocument = vi.fn<ReviewFn>();
        const files = [new File(["hello"], "report.pdf")];

        render(
            <ConfigContext.Provider value={config}>
                <Harness files={files} reviewDocument={reviewDocument} />
            </ConfigContext.Provider>
        );

        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByRole("radio", { name: /^Internal/ }));
        fireEvent.click(within(dialog).getByRole("button", { name: "document_library.classification_upload" }));
        await within(dialog).findByText("document_library.upload_checking");

        fireEvent.click(within(dialog).getByRole("button", { name: "common.cancel" }));

        expect(capturedSignal?.aborted).toBe(true);
        await waitFor(() => expect(screen.getByRole("status", { name: "outcomes" })).toHaveTextContent("report.pdf:cancelled"));
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("skips only the current file when its upload is aborted in a batch", async () => {
        let capturedSignal: AbortSignal | undefined;
        vi.mocked(uploadDocumentApi)
            .mockImplementationOnce((_file, signal) => {
                capturedSignal = signal;
                return new Promise(() => {});
            })
            .mockResolvedValueOnce(readyDocument("doc-2", "contract.pdf"));
        const reviewDocument = vi.fn<ReviewFn>();
        const files = [new File(["hello"], "report.pdf"), new File(["ok"], "contract.pdf")];

        render(
            <ConfigContext.Provider value={config}>
                <Harness files={files} reviewDocument={reviewDocument} />
            </ConfigContext.Provider>
        );

        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByRole("radio", { name: /^Internal/ }));
        fireEvent.click(within(dialog).getByRole("button", { name: "document_library.classification_upload" }));
        await within(dialog).findByText("document_library.upload_checking");

        fireEvent.click(within(dialog).getByRole("button", { name: "document_library.classification_skip" }));

        expect(capturedSignal?.aborted).toBe(true);
        expect(await within(dialog).findByText("contract.pdf")).toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole("radio", { name: /^Public/ }));
        fireEvent.click(within(dialog).getByRole("button", { name: "document_library.classification_upload" }));

        await waitFor(() => expect(screen.getByRole("status", { name: "outcomes" })).toHaveTextContent("report.pdf:skipped,contract.pdf:ready"));
    });

    it("requires personal-data confirmation and blocks personal data in the frontend", async () => {
        vi.mocked(uploadDocumentApi).mockResolvedValue(readyDocument("doc-pd", "report.pdf"));
        const reviewDocument = vi.fn<ReviewFn>();
        const files = [new File(["hello"], "report.pdf")];
        const twoDimConfig: ApplicationConfig = {
            ...config,
            classifications: {
                confidentiality: config.classifications!.confidentiality,
                personal_data: {
                    levels: [
                        { id: "none", value: 0, title: "None", description: "No personal data.", supported: true },
                        { id: "personal", value: 1, title: "Contains personal data", description: "Relates to persons.", supported: false }
                    ]
                }
            }
        };

        render(
            <ConfigContext.Provider value={twoDimConfig}>
                <Harness files={files} reviewDocument={reviewDocument} />
            </ConfigContext.Provider>
        );

        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByText("document_library.classification_personal_data_question")).toBeInTheDocument();

        // Choosing only confidentiality is not enough to upload.
        fireEvent.click(within(dialog).getByRole("radio", { name: /^Internal/ }));
        expect(within(dialog).getByRole("button", { name: "document_library.classification_upload" })).toBeDisabled();

        // Choosing blocked personal data shows the personal-data warning and prevents uploading.
        fireEvent.click(within(dialog).getByRole("radio", { name: /^Contains personal data/ }));
        expect(within(dialog).getByText("document_library.classification_blocked_personal_data")).toBeInTheDocument();
        expect(within(dialog).queryByRole("button", { name: "document_library.classification_upload" })).not.toBeInTheDocument();

        // Switching to "None" enables upload and sends both source dimensions.
        fireEvent.click(within(dialog).getByRole("radio", { name: /^None/ }));
        const uploadBtn = within(dialog).getByRole("button", { name: "document_library.classification_upload" });
        expect(uploadBtn).toBeEnabled();
        fireEvent.click(uploadBtn);

        await waitFor(() => expect(screen.getByRole("status", { name: "outcomes" })).toHaveTextContent("report.pdf:ready"));
        expect(uploadDocumentApi).toHaveBeenCalledWith(files[0], expect.any(AbortSignal), {
            source_confidentiality_level_id: "internal",
            source_personal_data_level_id: "none"
        });
    });

    it("lets users return to classification after a 422 classification error", async () => {
        vi.mocked(uploadDocumentApi)
            .mockRejectedValueOnce(new ApiError("Retired level", 422, undefined, undefined, "retired"))
            .mockResolvedValueOnce(readyDocument("doc-ok", "report.pdf"));
        const reviewDocument = vi.fn<ReviewFn>();
        const files = [new File(["hello"], "report.pdf")];

        render(
            <ConfigContext.Provider value={config}>
                <Harness files={files} reviewDocument={reviewDocument} />
            </ConfigContext.Provider>
        );

        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByRole("radio", { name: /^Internal/ }));
        fireEvent.click(within(dialog).getByRole("button", { name: "document_library.classification_upload" }));

        expect(await within(dialog).findByText("document_library.upload_error_classification")).toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole("button", { name: "document_library.classification_change" }));

        fireEvent.click(within(dialog).getByRole("radio", { name: /^Public/ }));
        fireEvent.click(within(dialog).getByRole("button", { name: "document_library.classification_upload" }));

        await waitFor(() => expect(screen.getByRole("status", { name: "outcomes" })).toHaveTextContent("report.pdf:ready"));
        expect(uploadDocumentApi).toHaveBeenLastCalledWith(files[0], expect.any(AbortSignal), {
            source_confidentiality_level_id: "public"
        });
    });

    it("ignores Skip while an already-finished item is awaiting onItemFinished", async () => {
        vi.mocked(uploadDocumentApi).mockResolvedValueOnce(readyDocument("doc-1", "first.pdf")).mockResolvedValueOnce(readyDocument("doc-2", "second.pdf"));
        let finishFirstCallback!: () => void;
        const onItemFinished = vi.fn<NonNullable<HarnessProps["onItemFinished"]>>().mockImplementationOnce(
            () =>
                new Promise<void>(resolve => {
                    finishFirstCallback = resolve;
                })
        );
        const reviewDocument = vi.fn<ReviewFn>();
        const files = [new File(["one"], "first.pdf"), new File(["two"], "second.pdf")];

        render(
            <ConfigContext.Provider value={config}>
                <Harness files={files} reviewDocument={reviewDocument} onItemFinished={onItemFinished} />
            </ConfigContext.Provider>
        );

        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByRole("radio", { name: /^Public/ }));
        fireEvent.click(within(dialog).getByRole("button", { name: "document_library.classification_upload" }));
        await waitFor(() => expect(onItemFinished).toHaveBeenCalledTimes(1));

        // Clicking Skip while onItemFinished for first.pdf is pending must not double-advance or skip second.pdf.
        fireEvent.click(within(dialog).getByRole("button", { name: "document_library.classification_skip" }));
        expect(onItemFinished).toHaveBeenCalledTimes(1);

        finishFirstCallback();
        expect(await within(dialog).findByText("second.pdf")).toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole("radio", { name: /^Public/ }));
        fireEvent.click(within(dialog).getByRole("button", { name: "document_library.classification_upload" }));

        await waitFor(() => expect(screen.getByRole("status", { name: "outcomes" })).toHaveTextContent("first.pdf:ready,second.pdf:ready"));
    });
});
