import { describe, expect, it } from "vitest";

import { ApiError } from "../../api/fetch-utils";
import { getClassificationIssueKey, getUploadErrorKey } from "./uploadErrors";

describe("getUploadErrorKey", () => {
    it("translates known rejections and never exposes other server or network messages", () => {
        expect(getUploadErrorKey(new ApiError("Document library limit of 10 reached", 409))).toBe("document_library.upload_error_full");
        expect(getUploadErrorKey(new ApiError("Parser service timed out.", 504))).toBe("document_library.upload_error_generic");
        expect(getUploadErrorKey(new ApiError("Document work-lock queue timed out.", 429))).toBe("document_library.upload_error_busy");
        expect(getUploadErrorKey(new Error("offline"))).toBe("document_library.upload_error_generic");
    });

    it("uses structured 422 classification reasons and message fallback without showing server text", () => {
        expect(getUploadErrorKey(new ApiError("Rejected by policy.", 422, undefined, undefined, "retired"))).toBe(
            "document_library.upload_error_classification"
        );
        expect(getUploadErrorKey(new ApiError("Rejected by policy.", 422, undefined, undefined, "unknown"))).toBe(
            "document_library.upload_error_classification"
        );
        expect(getUploadErrorKey(new ApiError("The source confidentiality classification is not supported.", 422))).toBe(
            "document_library.upload_error_classification"
        );
        expect(getUploadErrorKey(new ApiError("Document extraction returned no usable text.", 422))).toBe("document_library.upload_error_no_text");
    });
});

describe("getClassificationIssueKey", () => {
    it("maps backend classification issues and falls back cleanly for unknown or missing values", () => {
        expect(getClassificationIssueKey("removed")).toBe("document_library.classification_issue_removed");
        expect(getClassificationIssueKey("retired")).toBe("document_library.classification_issue_retired");
        expect(getClassificationIssueKey("reranked")).toBe("document_library.classification_issue_reranked");
        expect(getClassificationIssueKey("unclassified")).toBe("document_library.classification_required");
        expect(getClassificationIssueKey("unknown")).toBe("document_library.classification_required");
        expect(getClassificationIssueKey(null)).toBe("document_library.classification_required");
    });
});
