// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "./fetch-utils";
import {
    cancelDocumentReviewApi,
    confirmDocumentReviewApi,
    deleteDocumentApi,
    getDocumentReviewApi,
    listDocumentsApi,
    saveDocumentReviewTextApi,
    startDocumentReviewApi,
    submitDocumentReviewDecisionsApi,
    uploadDocumentApi
} from "./documents-client";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

it("lists documents with a GET request", async () => {
    const entries = [{ document_id: "doc-1", filename: "a.pdf" }];
    fetchMock.mockResolvedValue(new Response(JSON.stringify(entries), { status: 200 }));

    await expect(listDocumentsApi()).resolves.toEqual(entries);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/backend/v1/documents", expect.objectContaining({ redirect: "manual" }));
});

it("retries a busy document library listing and succeeds afterwards", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 429 })).mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));

    const promise = listDocumentsApi();
    await vi.advanceTimersByTimeAsync(30_000);

    await expect(promise).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("uploads a file as multipart FormData without a manual Content-Type", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ document_id: "doc-1" }), { status: 200 }));
    const file = new File(["hello"], "hello.pdf", { type: "application/pdf" });

    await uploadDocumentApi(file);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/backend/v1/documents");
    expect(init?.method).toBe("POST");
    const body = init?.body as FormData;
    expect(body).toBeInstanceOf(FormData);
    expect(body.get("file")).toBe(file);
    expect((init?.headers as Headers).get("Content-Type")).toBeNull();
});

it("sends source classifications with the file before parsing", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: "doc-1" }), { status: 202 }));

    await uploadDocumentApi(new File(["hello"], "hello.pdf"), undefined, {
        source_confidentiality_level_id: "internal",
        source_personal_data_level_id: "personal"
    });

    const body = fetchMock.mock.calls[0][1]?.body as FormData;
    expect(body.get("source_confidentiality_level_id")).toBe("internal");
    expect(body.get("source_personal_data_level_id")).toBe("personal");
});

it("passes the abort signal to the upload request", async () => {
    const controller = new AbortController();
    fetchMock.mockImplementation(
        (_url, init) =>
            new Promise((_resolve, reject) => {
                init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
            })
    );

    const upload = uploadDocumentApi(new File(["text"], "report.txt"), controller.signal);
    expect(fetchMock.mock.calls[0][1]?.signal).toBe(controller.signal);
    controller.abort();
    await expect(upload).rejects.toMatchObject({ name: "AbortError" });
});

it("does not start an already cancelled upload", async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(uploadDocumentApi(new File(["text"], "report.txt"), controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).not.toHaveBeenCalled();
});

it("preserves cancellation when response parsing fails after abort", async () => {
    const controller = new AbortController();
    const response = new Response("{}", { status: 200 });
    vi.spyOn(response, "json").mockImplementation(async () => {
        controller.abort();
        throw controller.signal.reason;
    });
    fetchMock.mockResolvedValue(response);

    await expect(uploadDocumentApi(new File(["text"], "report.txt"), controller.signal)).rejects.toMatchObject({ name: "AbortError" });
});

it("deletes a document with an encoded id and tolerates any ok response", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(deleteDocumentApi("doc/1")).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/backend/v1/documents/doc%2F1", expect.objectContaining({ method: "DELETE" }));

    fetchMock.mockResolvedValue(new Response(null, { status: 200 }));
    await expect(deleteDocumentApi("doc-2")).resolves.toBeUndefined();
});

it("throws an ApiError with the API detail for failed deletes", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ detail: "Document locked" }), { status: 409 }));

    const error = await deleteDocumentApi("doc-1").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, message: "Document locked" });
});

it("falls back to the default message when the error body has no string detail", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ detail: { complex: true } }), { status: 500 }));
    fetchMock.mockResolvedValueOnce(new Response("<html>", { status: 500 }));

    await expect(deleteDocumentApi("doc-1")).rejects.toMatchObject({ message: "Failed to delete document", status: 500 });
    await expect(deleteDocumentApi("doc-1")).rejects.toMatchObject({ message: "Failed to delete document", status: 500 });
});

it("returns a pending-review reference for a flagged upload instead of resubmitting the file", async () => {
    const file = new File(["text"], "report.txt");
    const pending = { id: "pending", filename: file.name, status: "pending_review" };
    fetchMock.mockResolvedValueOnce(Response.json(pending, { status: 202 }));
    await expect(uploadDocumentApi(file)).resolves.toEqual(pending);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((fetchMock.mock.calls[0][1]?.body as FormData).get("file")).toBe(file);
});

it("ignores a completed response that arrives after cancellation", async () => {
    const controller = new AbortController();
    let resolveFetch!: (response: Response) => void;
    fetchMock.mockImplementation(() => new Promise(resolve => (resolveFetch = resolve)));
    const upload = uploadDocumentApi(new File(["text"], "report.txt"), controller.signal);

    controller.abort();
    resolveFetch(Response.json({ id: "doc-1", filename: "report.txt", status: "pending_review" }, { status: 202 }));

    await expect(upload).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).toHaveBeenCalledOnce();
});

it("passes quota conflicts through without prompting", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ detail: "Library full" }, { status: 409 }));
    await expect(uploadDocumentApi(new File(["x"], "x.txt"))).rejects.toMatchObject({ status: 409, message: "Library full" });
});

it("uses owner review endpoints and sends revision-bound decisions", async () => {
    const snapshot = {
        id: "doc-1",
        filename: "x.txt",
        original_text: "safe",
        text: "safe",
        occurrences: [],
        findings: [],
        revision: "r1",
        redacted: false,
        edited: false,
        edited_by: null,
        edited_at: null
    };
    fetchMock.mockResolvedValueOnce(Response.json(snapshot));
    await expect(startDocumentReviewApi("doc-1")).resolves.toEqual(snapshot);
    fetchMock.mockResolvedValueOnce(Response.json(snapshot));
    await expect(getDocumentReviewApi("doc-1")).resolves.toEqual(snapshot);
    fetchMock.mockResolvedValueOnce(Response.json(snapshot));
    await expect(submitDocumentReviewDecisionsApi("doc-1", "r1", [])).resolves.toEqual(snapshot);
    expect(fetchMock.mock.calls[2][1]?.body).toBe(JSON.stringify({ revision: "r1", decisions: [] }));
    fetchMock.mockResolvedValueOnce(Response.json(snapshot));
    await saveDocumentReviewTextApi("doc-1", "r1", "edited\ntext");
    expect(fetchMock.mock.calls[3][0]).toBe("/api/backend/v1/documents/doc-1/review/text");
    expect(fetchMock.mock.calls[3][1]).toMatchObject({
        method: "PUT",
        body: JSON.stringify({ revision: "r1", text: "edited\ntext" })
    });
    fetchMock.mockResolvedValueOnce(Response.json({ id: "doc-1" }));
    await confirmDocumentReviewApi("doc-1", "r1");
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await cancelDocumentReviewApi("doc-1");
});
