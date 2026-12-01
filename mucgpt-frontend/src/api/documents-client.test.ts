// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "./fetch-utils";
import { deleteDocumentApi, listDocumentsApi, uploadDocumentApi } from "./documents-client";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
});

afterEach(() => {
    vi.unstubAllGlobals();
});

it("lists documents with a GET request", async () => {
    const entries = [{ document_id: "doc-1", filename: "a.pdf" }];
    fetchMock.mockResolvedValue(new Response(JSON.stringify(entries), { status: 200 }));

    await expect(listDocumentsApi()).resolves.toEqual(entries);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/backend/v1/documents", expect.objectContaining({ redirect: "manual" }));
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

it("passes the abort signal to the upload request", async () => {
    const controller = new AbortController();
    fetchMock.mockImplementation(
        (_url, init) =>
            new Promise((_resolve, reject) => {
                init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
            })
    );

    const upload = uploadDocumentApi(new File(["text"], "report.txt"), undefined, controller.signal);
    expect(fetchMock.mock.calls[0][1]?.signal).toBe(controller.signal);
    controller.abort();
    await expect(upload).rejects.toMatchObject({ name: "AbortError" });
});

it("does not start an already cancelled upload", async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(uploadDocumentApi(new File(["text"], "report.txt"), undefined, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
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

    await expect(uploadDocumentApi(new File(["text"], "report.txt"), undefined, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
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

it.each([true, false])("resubmits a flagged file only when confirmed (save=%s)", async save => {
    const file = new File(["text"], "report.txt");
    const findings = [{ category: "phone", kind: "pii", confidence: "likely", count: 1 }];
    fetchMock.mockResolvedValueOnce(
        Response.json(
            { detail: { code: "guardrail_confirmation_required", guardrail: "sensitive_content", fingerprint: "v1-review", findings } },
            { status: 409 }
        )
    );
    fetchMock.mockResolvedValueOnce(Response.json({ id: "saved" }));
    const confirm = vi.fn().mockResolvedValue(save);
    const controller = new AbortController();
    const upload = uploadDocumentApi(file, confirm, controller.signal);
    if (save) {
        await expect(upload).resolves.toEqual({ id: "saved" });
        expect(fetchMock.mock.calls.map(([, init]) => init?.signal)).toEqual([controller.signal, controller.signal]);
        const body = fetchMock.mock.calls[1][1]?.body as FormData;
        expect(body.get("file")).toBe(file);
        expect(body.get("confirmation_fingerprint")).toBe("v1-review");
    } else {
        await expect(upload).rejects.toMatchObject({ name: "AbortError" });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    }
    expect(confirm).toHaveBeenCalledExactlyOnceWith(file.name, findings);
});

it("does not resubmit if cancelled during confirmation", async () => {
    const controller = new AbortController();
    fetchMock.mockResolvedValueOnce(
        Response.json(
            { detail: { code: "guardrail_confirmation_required", guardrail: "sensitive_content", fingerprint: "v1-review", findings: [] } },
            { status: 409 }
        )
    );
    const confirm = vi.fn(async () => {
        controller.abort();
        return true;
    });

    await expect(uploadDocumentApi(new File(["text"], "report.txt"), confirm, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(confirm).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledOnce();
});

it("ignores a sensitive-content warning that arrives after cancellation", async () => {
    const controller = new AbortController();
    let resolveFetch!: (response: Response) => void;
    fetchMock.mockImplementation(() => new Promise(resolve => (resolveFetch = resolve)));
    const confirm = vi.fn();
    const upload = uploadDocumentApi(new File(["text"], "report.txt"), confirm, controller.signal);

    controller.abort();
    resolveFetch(
        Response.json(
            {
                detail: {
                    code: "guardrail_confirmation_required",
                    guardrail: "sensitive_content",
                    fingerprint: "v2-review",
                    findings: [{ category: "email", kind: "pii", confidence: "certain", count: 1 }]
                }
            },
            { status: 409 }
        )
    );

    await expect(upload).rejects.toMatchObject({ name: "AbortError" });
    expect(confirm).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledOnce();
});

it("passes quota conflicts through without prompting", async () => {
    const confirm = vi.fn();
    fetchMock.mockResolvedValueOnce(Response.json({ detail: "Library full" }, { status: 409 }));
    await expect(uploadDocumentApi(new File(["x"], "x.txt"), confirm)).rejects.toMatchObject({ status: 409, message: "Library full" });
    expect(confirm).not.toHaveBeenCalled();
});
