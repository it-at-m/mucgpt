import { ApiError } from "../../api/fetch-utils";
import type { DocumentClassificationIssue } from "../../api/models";

const STATUS_ERROR_KEYS: Record<number, string> = {
    409: "document_library.upload_error_full",
    413: "document_library.upload_error_too_large",
    415: "document_library.upload_error_unsupported",
    422: "document_library.upload_error_no_text",
    429: "document_library.upload_error_busy",
    503: "document_library.upload_error_disabled"
};

const CLASSIFICATION_ISSUE_KEYS: Record<DocumentClassificationIssue, string> = {
    unclassified: "document_library.classification_required",
    removed: "document_library.classification_issue_removed",
    retired: "document_library.classification_issue_retired",
    reranked: "document_library.classification_issue_reranked",
    unknown: "document_library.classification_required"
};

const isClassificationIssue = (reason?: string | null): reason is DocumentClassificationIssue => Boolean(reason && reason in CLASSIFICATION_ISSUE_KEYS);

/** Maps a backend classification issue reason to a localized user message key. */
export const getClassificationIssueKey = (issue?: string | null): string =>
    isClassificationIssue(issue) ? CLASSIFICATION_ISSUE_KEYS[issue] : "document_library.classification_required";

/** Maps an upload failure to a translation key; raw server messages never reach the UI. */
export const getUploadErrorKey = (error: unknown): string => {
    if (error instanceof ApiError && error.status === 422) {
        if (isClassificationIssue(error.reason) || /classif|confidential|personal-data/i.test(error.message)) {
            return "document_library.upload_error_classification";
        }
    }
    return (error instanceof ApiError ? STATUS_ERROR_KEYS[error.status] : undefined) ?? "document_library.upload_error_generic";
};
