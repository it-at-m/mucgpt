import {
    ApiError,
    deleteConfig,
    getConfig,
    handleApiRequest,
    handleApiRequestWithRetry,
    handleRedirect,
    postConfig,
    postFormDataConfig,
    putConfig
} from "./fetch-utils";
import type {
    DocumentClassifications,
    DocumentLibraryEntry,
    DocumentMetadata,
    DocumentReviewDecision,
    DocumentReviewSnapshot,
    PendingDocumentReviewReference
} from "./models";

const DOCUMENTS_URL = "/api/backend/v1/documents";

export function listDocumentsApi(): Promise<DocumentLibraryEntry[]> {
    return handleApiRequestWithRetry(() => fetch(DOCUMENTS_URL, getConfig()), "Failed to load documents");
}

export function isPendingDocumentReviewReference(result: DocumentMetadata | PendingDocumentReviewReference): result is PendingDocumentReviewReference {
    return "status" in result && result.status === "pending_review";
}

export async function uploadDocumentApi(
    file: File,
    signal?: AbortSignal,
    classifications: DocumentClassifications = {}
): Promise<DocumentMetadata | PendingDocumentReviewReference> {
    const body = new FormData();
    body.append("file", file);
    if (classifications.source_confidentiality_level_id) body.append("source_confidentiality_level_id", classifications.source_confidentiality_level_id);
    if (classifications.source_personal_data_level_id) body.append("source_personal_data_level_id", classifications.source_personal_data_level_id);
    try {
        signal?.throwIfAborted();
        const response = await fetch(DOCUMENTS_URL, { ...postFormDataConfig(body), signal });
        signal?.throwIfAborted();
        const uploaded = await handleApiRequest<DocumentMetadata | PendingDocumentReviewReference>(
            () => Promise.resolve(response),
            "Failed to upload document"
        );
        signal?.throwIfAborted();
        return uploaded;
    } catch (error) {
        // Preserve cancellation when response parsing fails after the request is aborted.
        signal?.throwIfAborted();
        throw error;
    }
}

export async function startDocumentReviewApi(documentId: string): Promise<DocumentReviewSnapshot> {
    const response = await fetch(`${DOCUMENTS_URL}/${encodeURIComponent(documentId)}/review`, postConfig());
    return handleApiRequest(() => Promise.resolve(response), "Failed to start document review");
}

export async function getDocumentReviewApi(documentId: string): Promise<DocumentReviewSnapshot> {
    const response = await fetch(`${DOCUMENTS_URL}/${encodeURIComponent(documentId)}/review`, getConfig());
    return handleApiRequest(() => Promise.resolve(response), "Failed to load document review");
}

export async function submitDocumentReviewDecisionsApi(
    documentId: string,
    revision: string,
    decisions: DocumentReviewDecision[]
): Promise<DocumentReviewSnapshot> {
    const response = await fetch(`${DOCUMENTS_URL}/${encodeURIComponent(documentId)}/review/decisions`, postConfig({ revision, decisions }));
    return handleApiRequest(() => Promise.resolve(response), "Failed to save document review");
}

export async function saveDocumentReviewTextApi(documentId: string, revision: string, text: string): Promise<DocumentReviewSnapshot> {
    const response = await fetch(`${DOCUMENTS_URL}/${encodeURIComponent(documentId)}/review/text`, putConfig({ revision, text }));
    return handleApiRequest(() => Promise.resolve(response), "Failed to save edited document text");
}

export async function confirmDocumentReviewApi(documentId: string, revision: string, classifications: DocumentClassifications = {}): Promise<DocumentMetadata> {
    const response = await fetch(`${DOCUMENTS_URL}/${encodeURIComponent(documentId)}/review/confirm`, postConfig({ revision, ...classifications }));
    return handleApiRequest(() => Promise.resolve(response), "Failed to publish document");
}

export async function cancelDocumentReviewApi(documentId: string): Promise<void> {
    const response = await fetch(`${DOCUMENTS_URL}/${encodeURIComponent(documentId)}/review`, deleteConfig());
    await throwOnError(response, "Failed to cancel document review");
}

async function throwOnError(response: Response, fallbackMessage: string) {
    handleRedirect(response);
    if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new ApiError(typeof error.detail === "string" ? error.detail : fallbackMessage, response.status);
    }
}

export async function deleteDocumentApi(documentId: string): Promise<void> {
    const response = await fetch(`${DOCUMENTS_URL}/${encodeURIComponent(documentId)}`, deleteConfig());
    await throwOnError(response, "Failed to delete document");
}
