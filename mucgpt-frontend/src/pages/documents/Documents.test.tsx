// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import { deleteDocumentApi, listDocumentsApi, uploadDocumentApi } from "../../api/documents-client";
import { ApiError } from "../../api/fetch-utils";
import type { DocumentLibraryEntry, DocumentMetadata } from "../../api/models";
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
vi.mock("../../api/documents-client", () => ({ listDocumentsApi: vi.fn(), deleteDocumentApi: vi.fn(), uploadDocumentApi: vi.fn() }));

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
});

it("allows deleting stale processing documents so a crash cannot block the quota", async () => {
    // The backend distinguishes stale from active workers via the document lock
    // (409 while busy), so the delete button must stay available for processing rows.
    vi.mocked(listDocumentsApi).mockResolvedValue([entry({ id: "stuck", status: "processing" })]);
    renderPage();

    expect(await screen.findByRole("button", { name: "document_library.delete" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "document_library.new_chat_aria" })).not.toBeInTheDocument();
});

it("deletes a document only after the confirmation", async () => {
    vi.mocked(listDocumentsApi).mockResolvedValue([entry()]);
    vi.mocked(deleteDocumentApi).mockResolvedValue();
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "document_library.delete" }));
    expect(screen.getByText("document_library.delete_confirm_message")).toBeInTheDocument();
    expect(deleteDocumentApi).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "document_library.delete_confirm_action" }));
    await waitFor(() => expect(deleteDocumentApi).toHaveBeenCalledWith("ready"));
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
    expect(screen.getByText("B.txt")).toBeInTheDocument();
});

it("cancels only the selected upload and ignores its late result", async () => {
    const completed = entry({ id: "b", filename: "B.txt" });
    vi.mocked(listDocumentsApi).mockResolvedValueOnce([]).mockResolvedValueOnce([completed]);
    const finish: Record<string, (document: DocumentMetadata) => void> = {};
    const signals: Record<string, AbortSignal> = {};
    vi.mocked(uploadDocumentApi).mockImplementation(
        (file, _confirm, signal) =>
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
    const firstSignal = vi.mocked(uploadDocumentApi).mock.calls[0][2];
    const retrySignal = vi.mocked(uploadDocumentApi).mock.calls[1][2];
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

it("keeps focus in a queued confirmation and restores it after declining the last one", async () => {
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
    const findings = [{ category: "phone", kind: "pii", confidence: "likely", count: 1 }] as const;
    vi.mocked(uploadDocumentApi).mockImplementation(async (file, confirm) => {
        if (!(await confirm!(file.name, [...findings]))) throw new DOMException("Cancelled", "AbortError");
        return entry({ id: file.name, filename: file.name }) as DocumentMetadata;
    });
    renderPage();
    await screen.findByText("document_library.empty_title");
    fireEvent.change(screen.getByLabelText("document_library.upload", { selector: "input" }), {
        target: { files: [new File(["a"], "A.txt"), new File(["b"], "B.txt")] }
    });

    const firstDialog = await screen.findByRole("dialog");
    expect(within(firstDialog).getByText(/A\.txt/)).toBeInTheDocument();
    fireEvent.click(within(firstDialog).getByRole("button", { name: "common.cancel" }));

    const secondDialog = await screen.findByRole("dialog");
    expect(within(secondDialog).getByText(/B\.txt/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("A.txt")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "document_library.upload" })).not.toHaveFocus();

    fireEvent.click(within(secondDialog).getByRole("button", { name: "common.cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: "document_library.upload" })).toHaveFocus());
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

it.each(["upload", "legacy"])("keeps a flagged %s unsaved on cancel and saves only on confirmation", async source => {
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
    if (source === "legacy") localStorage.setItem(key, JSON.stringify([legacy]));
    const saved: DocumentLibraryEntry[] = [];
    vi.mocked(listDocumentsApi).mockImplementation(async () => [...saved]);
    vi.mocked(uploadDocumentApi).mockImplementation(async (file, confirm) => {
        const findings = [{ category: "phone", kind: "pii", confidence: "likely", count: 1 }] as const;
        if (file.name === legacy.name && !(await confirm!(file.name, [...findings]))) throw new DOMException("Cancelled", "AbortError");
        const item = entry({
            id: file.name,
            filename: file.name,
            guardrails: { sensitive_content: { findings: file.name === legacy.name ? [...findings] : [], occurrences: [], confirmed_at: null } }
        });
        saved.push(item);
        return item as DocumentMetadata;
    });
    renderPage();
    await screen.findByText("document_library.empty_title");
    const start = async (mixed: boolean) => {
        if (source === "legacy") fireEvent.click(await screen.findByRole("button", { name: "document_library.legacy_migrate_aria" }));
        else {
            const files = [new File(["text"], legacy.name)];
            if (mixed) files.push(new File(["hi"], "Clean.txt"));
            fireEvent.change(screen.getByLabelText("document_library.upload", { selector: "input" }), { target: { files } });
        }
    };
    await start(true);
    fireEvent.click(await screen.findByRole("button", { name: "common.cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(saved.map(item => item.filename)).toEqual(source === "legacy" ? [] : ["Clean.txt"]);
    if (source === "legacy") expect(JSON.parse(localStorage.getItem(key)!)).toEqual([legacy]);
    await start(false);
    fireEvent.click(await screen.findByRole("button", { name: "document_library.save_document" }));
    await waitFor(() => expect(saved.filter(item => item.filename === legacy.name)).toHaveLength(1));
    if (source === "legacy") expect(JSON.parse(localStorage.getItem(key) ?? "[]")).toEqual([]);
});
