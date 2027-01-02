import { expect, test, type Page } from "@playwright/test";

import { DOCUMENTS_URL, uploadAndConfirmDocument } from "./helpers";

for (const failingStage of ["review", "confirm"] as const) {
  test(`deletes a pending document when ${failingStage} fails`, async () => {
    const pendingId = "pending-document-id";
    const deletedUrls: string[] = [];
    const page = {
      context: () => ({ cookies: async () => [] }),
      request: {
        post: async (url: string) => {
          if (url === DOCUMENTS_URL) return apiResponse(202, { id: pendingId });
          if (url.endsWith("/review")) {
            if (failingStage === "review") return apiResponse(503, undefined, "review unavailable");
            return apiResponse(200, { revision: "revision" });
          }
          if (failingStage === "confirm") return apiResponse(503, undefined, "confirmation unavailable");
          return apiResponse(200);
        },
        delete: async (url: string) => {
          deletedUrls.push(url);
          return apiResponse(204);
        }
      }
    } as unknown as Page;

    const failureMessage = failingStage === "review" ? "review unavailable" : "confirmation unavailable";
    await expect(uploadAndConfirmDocument(page, "document.txt", "contents")).rejects.toThrow(
      `Expected API status 200, got 503: ${failureMessage}`
    );
    expect(deletedUrls).toEqual([`${DOCUMENTS_URL}/${pendingId}`]);
  });
}

function apiResponse(status: number, body?: unknown, text = "") {
  return {
    status: () => status,
    json: async () => body,
    text: async () => text
  };
}
