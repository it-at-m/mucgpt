import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setupServer } from "msw/node";

import type { AdminMCPSourceListResponse, DocumentReviewSnapshot } from "../api/models";
import {
    cancelMockDocumentReview,
    confirmMockDocumentReview,
    getAdminMcpSourcesMock,
    saveMockDocumentReviewText,
    startMockDocumentReview,
    submitMockDocumentReview,
    updateAdminMcpSourceToolsMock,
    handlers,
    uploadDocumentHandler
} from "./handlers";
import { resetMockMcpToolPolicies } from "./data/mcp-tool-policy-store";

const mockStorage = new Map<string, string>();

beforeEach(() => {
    mockStorage.clear();
    vi.stubGlobal("location", new URL(`${apiOrigin}/`));
    vi.stubGlobal("window", {
        localStorage: {
            getItem: (key: string) => mockStorage.get(key) ?? null,
            setItem: (key: string, value: string) => mockStorage.set(key, value),
            removeItem: (key: string) => mockStorage.delete(key)
        } as unknown as Storage
    });
});

afterEach(() => {
    server.resetHandlers();
    resetMockMcpToolPolicies();
    vi.unstubAllGlobals();
});

const server = setupServer(...handlers);
const apiOrigin = "http://localhost";

const postJson = (path: string, body: Record<string, unknown>) =>
    fetch(new URL(path, apiOrigin), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
    });

beforeAll(() => {
    server.listen();
});
afterAll(() => server.close());

function deferredJsonRequest<T>() {
    let resolve!: (value: T) => void;
    const json = new Promise<T>(done => (resolve = done));
    return { request: { json: () => json } as unknown as Request, resolve };
}

it("returns MCP inventory with absent policy, deployment restriction, empty and unavailable states", async () => {
    const response = getAdminMcpSourcesMock();
    const body = (await response.json()) as AdminMCPSourceListResponse;
    const knowledge = body.sources.find(source => source.id === "knowledge")!;
    const records = body.sources.find(source => source.id === "records")!;
    const unavailable = body.sources.find(source => source.id === "unavailable")!;

    expect(knowledge).toMatchObject({ admin_policy_configured: false, admin_allowed_tools: null });
    expect(records).toMatchObject({
        admin_policy_configured: true,
        admin_allowed_tools: ["records_export", "records_read", "records_retired"],
        missing_admin_allowed_tools: ["records_retired"]
    });
    expect(records.tools.find(tool => tool.name === "records_export")).toMatchObject({
        deployment_permitted: false,
        permitted: false
    });
    expect(unavailable).toMatchObject({ discovery_status: "unavailable", admin_policy_configured: true, admin_allowed_tools: [] });
});

it("returns configured MCP groups, per-tool overrides and the source id as fallback", async () => {
    const body = (await getAdminMcpSourcesMock().json()) as AdminMCPSourceListResponse;
    const knowledge = body.sources.find(source => source.id === "knowledge")!;
    const records = body.sources.find(source => source.id === "records")!;

    expect(knowledge.group).toBe("Wissensdatenbank");
    expect(new Set(knowledge.tools.map(tool => tool.group))).toEqual(new Set(["Wissensdatenbank", "Persönliches Wissen"]));
    expect(records.group).toBe("records");
    expect(records.tools.every(tool => tool.group === "records")).toBe(true);
});

it("persists whole MCP selections, including empty policy, across inventory reloads", async () => {
    const put = await updateAdminMcpSourceToolsMock(
        new Request("http://mucgpt.test", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ allowed_tools: ["knowledge_read", "knowledge_search", "knowledge_read"] })
        }),
        "knowledge"
    );
    expect(put.status).toBe(204);

    const afterPut = (await getAdminMcpSourcesMock().json()) as AdminMCPSourceListResponse;
    expect(afterPut.sources.find(source => source.id === "knowledge")).toMatchObject({
        admin_policy_configured: true,
        admin_allowed_tools: ["knowledge_read", "knowledge_search"]
    });
    const savedTimestamp = afterPut.sources.find(source => source.id === "knowledge")?.policy_updated_at;

    const repeatedPut = await updateAdminMcpSourceToolsMock(
        new Request("http://mucgpt.test", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ allowed_tools: ["knowledge_search", "knowledge_read", "knowledge_search"] })
        }),
        "knowledge"
    );
    expect(repeatedPut.status).toBe(204);
    const unchanged = (await getAdminMcpSourcesMock().json()) as AdminMCPSourceListResponse;
    expect(unchanged.sources.find(source => source.id === "knowledge")?.policy_updated_at).toBe(savedTimestamp);

    const emptyPut = await updateAdminMcpSourceToolsMock(
        new Request("http://mucgpt.test", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ allowed_tools: [] })
        }),
        "knowledge"
    );
    expect(emptyPut.status).toBe(204);

    const reloaded = (await getAdminMcpSourcesMock().json()) as AdminMCPSourceListResponse;
    expect(reloaded.sources.find(source => source.id === "knowledge")).toMatchObject({ admin_policy_configured: true, admin_allowed_tools: [] });
});

it("reflects administrative MCP policy changes in the user-facing tool inventory", async () => {
    const putPolicy = (allowed_tools: string[]) =>
        updateAdminMcpSourceToolsMock(
            new Request("http://mucgpt.test", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ allowed_tools })
            }),
            "knowledge"
        );

    await putPolicy([]);
    const adminInventory = (await getAdminMcpSourcesMock().json()) as AdminMCPSourceListResponse;
    const adminKnowledge = adminInventory.sources.find(source => source.id === "knowledge")!;
    expect(adminKnowledge.tools.map(tool => tool.name)).toContain("knowledge_search");
    expect(adminKnowledge.tools.find(tool => tool.name === "knowledge_search")?.permitted).toBe(false);

    const allDisabledResponse = await fetch(new URL("/api/backend/v1/tools?lang=deutsch", apiOrigin));
    const allDisabled = (await allDisabledResponse.json()) as { tools: Array<{ id: string; mcp_group: string | null }> };
    expect(allDisabled.tools.some(tool => tool.mcp_group === "Wissensdatenbank")).toBe(false);

    await putPolicy(["knowledge_create_article"]);
    const partiallyPermittedResponse = await fetch(new URL("/api/backend/v1/tools?lang=deutsch", apiOrigin));
    const partiallyPermitted = (await partiallyPermittedResponse.json()) as { tools: Array<{ id: string; mcp_group: string | null }> };
    expect(partiallyPermitted.tools.filter(tool => tool.mcp_group === "Wissensdatenbank").map(tool => tool.id)).toEqual(["knowledge_create_article"]);
});

it("rejects malformed policy values and unknown configured sources", async () => {
    const invalid = await updateAdminMcpSourceToolsMock(
        new Request("http://mucgpt.test", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ allowed_tools: [" padded "] })
        }),
        "knowledge"
    );
    const missing = await updateAdminMcpSourceToolsMock(
        new Request("http://mucgpt.test", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ allowed_tools: [] })
        }),
        "unknown"
    );

    expect(invalid.status).toBe(422);
    expect(missing.status).toBe(404);
});

it("rejects uploads whose original level is missing or not allowed", async () => {
    const cases = [
        [undefined, "none", "unclassified"],
        ["level-3", "none", "retired"],
        ["level-2", undefined, "unclassified"],
        ["level-2", "personal", "retired"]
    ] as const;
    const responses = await Promise.all(
        cases.map(([confidentiality, personalData]) => {
            const form = new FormData();
            form.append("file", new File(["Body"], "secret.txt", { type: "text/plain" }));
            if (confidentiality) form.append("source_confidentiality_level_id", confidentiality);
            if (personalData) form.append("source_personal_data_level_id", personalData);
            return uploadDocumentHandler({ request: new Request("http://mucgpt.test", { method: "POST", body: form }) });
        })
    );

    for (const [index, upload] of responses.entries()) {
        expect(upload.status).toBe(422);
        const body = (await upload.json()) as { detail: { message: string; reason: string } };
        expect(body.detail.reason).toBe(cases[index][2]);
        expect(body.detail.message).toBeTruthy();
    }
});

it("redacts multiple findings in one code-point pass", async () => {
    const text = "🙂 mail a@example.com; password=secret123";
    const form = new FormData();
    form.append("file", new File([text], "flagged.txt", { type: "text/plain" }));
    form.append("source_confidentiality_level_id", "level-2");
    form.append("source_personal_data_level_id", "none");

    const upload = await uploadDocumentHandler({
        request: new Request("http://mucgpt.test", { method: "POST", body: form })
    });
    expect(upload.status).toBe(202);
    const pending = (await upload.json()) as { id: string };
    const reviewResponse = await startMockDocumentReview(pending.id);
    const review = (await reviewResponse.json()) as DocumentReviewSnapshot;

    const decisions = review.occurrences.map((_, occurrence_index) => ({ occurrence_index, decision: "redact" as const }));
    const submitted = await submitMockDocumentReview({
        request: new Request("http://mucgpt.test", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ revision: review.revision, decisions })
        }),
        params: { documentId: pending.id }
    });

    expect(submitted.status).toBe(200);
    const updated = (await submitted.json()) as DocumentReviewSnapshot;
    expect(updated.text).toBe("🙂 mail [REDACTED: EMAIL]; [REDACTED: CREDENTIAL_ASSIGNMENT]");
    expect(updated.occurrences).toEqual([]);
});

it("does not let stale review requests confirm or submit against a newer review", async () => {
    const form = new FormData();
    form.append("file", new File(["Safe document body"], "safe.txt", { type: "text/plain" }));
    form.append("source_confidentiality_level_id", "level-2");
    form.append("source_personal_data_level_id", "none");
    const upload = await uploadDocumentHandler({
        request: new Request("http://mucgpt.test", { method: "POST", body: form })
    });
    expect(upload.status).toBe(202);
    const document = (await upload.json()) as { id: string };

    const initialReviewResponse = await startMockDocumentReview(document.id);
    const initialReview = (await initialReviewResponse.json()) as DocumentReviewSnapshot;
    const missingFinal = await confirmMockDocumentReview({
        request: new Request("http://mucgpt.test", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ revision: initialReview.revision })
        }),
        params: { documentId: document.id }
    });
    expect(missingFinal.status).toBe(422);
    const confirmed = await confirmMockDocumentReview({
        request: new Request("http://mucgpt.test", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                revision: initialReview.revision,
                confidentiality_level_id: "level-2",
                personal_data_level_id: "none"
            })
        }),
        params: { documentId: document.id }
    });
    expect(confirmed.status).toBe(200);

    const firstResponse = await startMockDocumentReview(document.id);
    const firstReview = (await firstResponse.json()) as DocumentReviewSnapshot;
    const confirmRequest = deferredJsonRequest<{ revision: string }>();
    const staleConfirm = confirmMockDocumentReview({
        request: confirmRequest.request,
        params: { documentId: document.id }
    });

    await cancelMockDocumentReview({ params: { documentId: document.id } });
    const secondResponse = await startMockDocumentReview(document.id);
    const secondReview = (await secondResponse.json()) as DocumentReviewSnapshot;
    confirmRequest.resolve({ revision: firstReview.revision });

    expect((await staleConfirm).status).toBe(409);
    const stillActiveResponse = await startMockDocumentReview(document.id);
    const stillActive = (await stillActiveResponse.json()) as DocumentReviewSnapshot;
    expect(stillActive.revision).toBe(secondReview.revision);

    const submitRequest = deferredJsonRequest<{ revision: string; decisions: [] }>();
    const staleSubmit = submitMockDocumentReview({
        request: submitRequest.request,
        params: { documentId: document.id }
    });
    await cancelMockDocumentReview({ params: { documentId: document.id } });
    const thirdResponse = await startMockDocumentReview(document.id);
    const thirdReview = (await thirdResponse.json()) as DocumentReviewSnapshot;
    submitRequest.resolve({ revision: secondReview.revision, decisions: [] });

    expect((await staleSubmit).status).toBe(409);
    const currentResponse = await startMockDocumentReview(document.id);
    const currentReview = (await currentResponse.json()) as DocumentReviewSnapshot;
    expect(currentReview.revision).toBe(thirdReview.revision);
});

it("rejects malformed Unicode and keeps an unchanged review revision", async () => {
    const form = new FormData();
    form.append("file", new File(["Safe document body"], "safe-unicode.txt", { type: "text/plain" }));
    form.append("source_confidentiality_level_id", "level-2");
    form.append("source_personal_data_level_id", "none");
    const upload = await uploadDocumentHandler({
        request: new Request("http://mucgpt.test", { method: "POST", body: form })
    });
    const { id } = (await upload.json()) as { id: string };
    const response = await startMockDocumentReview(id);
    const review = (await response.json()) as DocumentReviewSnapshot;

    const validPair = await saveMockDocumentReviewText({
        request: new Request("http://mucgpt.test", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ revision: review.revision, text: "Safe 😀 document body" })
        }),
        params: { documentId: id }
    });
    const updated = (await validPair.json()) as DocumentReviewSnapshot;
    expect(validPair.status).toBe(200);

    const unchanged = await saveMockDocumentReviewText({
        request: new Request("http://mucgpt.test", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ revision: updated.revision, text: updated.text })
        }),
        params: { documentId: id }
    });
    expect(((await unchanged.json()) as DocumentReviewSnapshot).revision).toBe(updated.revision);

    const malformed = await saveMockDocumentReviewText({
        request: new Request("http://mucgpt.test", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ revision: updated.revision, text: `unpaired \ud800` })
        }),
        params: { documentId: id }
    });
    expect(malformed.status).toBe(422);
});

it("accepts retries only for the revision that was published", async () => {
    const form = new FormData();
    form.append("file", new File(["Safe document body"], "revision.txt", { type: "text/plain" }));
    form.append("source_confidentiality_level_id", "level-2");
    form.append("source_personal_data_level_id", "none");
    const upload = await uploadDocumentHandler({
        request: new Request("http://mucgpt.test", { method: "POST", body: form })
    });
    const { id } = (await upload.json()) as { id: string };
    const firstResponse = await startMockDocumentReview(id);
    const first = (await firstResponse.json()) as DocumentReviewSnapshot;
    const save = await saveMockDocumentReviewText({
        request: new Request("http://mucgpt.test", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ revision: first.revision, text: "Updated document body" })
        }),
        params: { documentId: id }
    });
    const publishedRevision = ((await save.json()) as DocumentReviewSnapshot).revision;
    const confirmed = await confirmMockDocumentReview({
        request: new Request("http://mucgpt.test", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                revision: publishedRevision,
                confidentiality_level_id: "level-2",
                personal_data_level_id: "none"
            })
        }),
        params: { documentId: id }
    });
    expect(confirmed.status).toBe(200);

    const staleRetry = await confirmMockDocumentReview({
        request: new Request("http://mucgpt.test", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ revision: first.revision })
        }),
        params: { documentId: id }
    });
    const currentRetry = await confirmMockDocumentReview({
        request: new Request("http://mucgpt.test", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ revision: publishedRevision })
        }),
        params: { documentId: id }
    });
    expect(staleRetry.status).toBe(409);
    expect(currentRetry.status).toBe(200);
});

describe("assistant info-link mock API", () => {
    it("preserves the info link on the seeded research assistant", async () => {
        const response = await fetch(new URL("/api/assistant/assistant-with-default-model", apiOrigin));

        expect(response.status).toBe(200);
        const assistant = await response.json();
        expect(assistant.latest_version.info_link).toBe("https://wiki.example.com/research-assistant");
    });

    it("persists created and updated links, preserves omission, and clears explicitly", async () => {
        const createResponse = await postJson("/api/assistant/create", {
            name: "Info-link test assistant",
            description: "Test description",
            info_link: "https://wiki.example.com/created",
            system_prompt: "Test prompt",
            is_visible: true
        });
        expect(createResponse.status).toBe(200);
        const created = await createResponse.json();
        const assistantId = created.id as string;
        expect(created.latest_version.info_link).toBe("https://wiki.example.com/created");

        const replacement = await postJson(`/api/assistant/${assistantId}/update`, {
            version: 2,
            info_link: "https://wiki.example.com/replaced"
        });
        expect(replacement.status).toBe(200);
        expect((await replacement.json()).latest_version.info_link).toBe("https://wiki.example.com/replaced");

        const omitted = await postJson(`/api/assistant/${assistantId}/update`, { version: 3, name: "Renamed" });
        expect(omitted.status).toBe(200);
        expect((await omitted.json()).latest_version.info_link).toBe("https://wiki.example.com/replaced");

        const subscribed = await postJson(`/api/user/subscriptions/${assistantId}`, {});
        expect(subscribed.status).toBe(200);
        const subscriptionsResponse = await fetch(new URL("/api/user/subscriptions", apiOrigin));
        expect(subscriptionsResponse.status).toBe(200);
        const subscriptions = await subscriptionsResponse.json();
        expect(subscriptions.find((item: { id: string }) => item.id === assistantId).info_link).toBe("https://wiki.example.com/replaced");

        const cleared = await postJson(`/api/assistant/${assistantId}/update`, { version: 4, info_link: "" });
        expect(cleared.status).toBe(200);
        expect((await cleared.json()).latest_version.info_link).toBeUndefined();
    });
});
