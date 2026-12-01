import { ApiError, deleteConfig, getConfig, handleApiRequest, handleRedirect, postFormDataConfig } from "./fetch-utils";
import type { DocumentLibraryEntry, DocumentMetadata, SensitiveContentFinding } from "./models";

const DOCUMENTS_URL = "/api/backend/v1/documents";

export function listDocumentsApi(): Promise<DocumentLibraryEntry[]> {
    return handleApiRequest(() => fetch(DOCUMENTS_URL, getConfig()), "Failed to load documents");
}

export async function uploadDocumentApi(
    file: File,
    confirm?: (name: string, findings: SensitiveContentFinding[]) => Promise<boolean>,
    signal?: AbortSignal
): Promise<DocumentMetadata> {
    const body = new FormData();
    body.append("file", file);
    try {
        for (;;) {
            signal?.throwIfAborted();
            const response = await fetch(DOCUMENTS_URL, { ...postFormDataConfig(body), signal });
            signal?.throwIfAborted();
            handleRedirect(response, true);
            if (response.status === 409 && confirm) {
                const { detail } = await response
                    .clone()
                    .json()
                    .catch(() => ({}));
                signal?.throwIfAborted();
                if (
                    detail?.code === "guardrail_confirmation_required" &&
                    detail?.guardrail === "sensitive_content" &&
                    typeof detail.fingerprint === "string" &&
                    Array.isArray(detail.findings)
                ) {
                    const confirmed = await confirm(file.name, detail.findings);
                    signal?.throwIfAborted();
                    if (!confirmed) throw new DOMException("Upload cancelled", "AbortError");
                    body.set("confirmation_fingerprint", detail.fingerprint);
                    continue;
                }
            }
            const document = await handleApiRequest<DocumentMetadata>(() => Promise.resolve(response), "Failed to upload document");
            signal?.throwIfAborted();
            return document;
        }
    } catch (error) {
        // Response helpers may turn an aborted body read into a generic parse error.
        signal?.throwIfAborted();
        throw error;
    }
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
