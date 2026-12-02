import { expect, it } from "vitest";

import type { DocumentReviewSnapshot } from "../api/models";
import { startMockDocumentReview, submitMockDocumentReview, uploadDocumentHandler } from "./handlers";

it("redacts multiple findings in one code-point pass", async () => {
    const text = "🙂 mail a@example.com; password=secret123";
    const form = new FormData();
    form.append("file", new File([text], "flagged.txt", { type: "text/plain" }));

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
    expect(updated.text).toBe("🙂 mail [REDACTED]; [REDACTED]");
    expect(updated.occurrences).toEqual([]);
});
