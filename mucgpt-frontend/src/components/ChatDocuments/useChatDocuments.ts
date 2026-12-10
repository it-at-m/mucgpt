import { useAnnounce } from "@fluentui/react-components";
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useTranslation } from "react-i18next";

import { isPendingDocumentReviewReference, listDocumentsApi, uploadDocumentApi } from "../../api/documents-client";
import type { DocumentLibraryEntry } from "../../api/models";
import {
    createPendingUpload,
    findLibraryDuplicate,
    getDocumentSignature,
    getFileSignature,
    isLibraryDocument,
    isSendBlockedByDocuments,
    toChatDocument,
    type ChatDocument,
    type UploadingChatDocument
} from "./documentSelection";
import { getUploadErrorKey } from "./uploadErrors";

import { useDocumentReview } from "./useDocumentReview";
import { useDocumentUploadDialog, type UploadDialogOutcome } from "./useDocumentUploadDialog";

export interface DuplicateUpload {
    file: File;
    documentId: string;
    /** The existing document was attached because of this upload, so "upload anyway" detaches it again. */
    attachedByUpload: boolean;
}

/**
 * Attachment state of the chat composer: uploads, library selection and duplicate handling.
 * `conversationKey` identifies the chat; the composer stays mounted when switching chats, so duplicate notices are scoped by it.
 */
export const useChatDocuments = (documents: ChatDocument[], setDocuments: Dispatch<SetStateAction<ChatDocument[]>>, conversationKey?: string) => {
    const { t } = useTranslation();
    const { announce } = useAnnounce();
    const [duplicateUploads, setDuplicateUploads] = useState<DuplicateUpload[]>([]);
    const [pendingDuplicateChecks, setPendingDuplicateChecks] = useState(0);
    const { reviewDocument, dialog: reviewDialog, isOpen: isReviewOpen } = useDocumentReview(conversationKey);

    const handleDialogItemFinished = useCallback(
        (outcome: UploadDialogOutcome) => {
            if (outcome.status === "ready") {
                const chatDocument = toChatDocument(outcome.document);
                setDocuments(current => [...current.filter(entry => !(isLibraryDocument(entry) && entry.id === chatDocument.id)), chatDocument]);
                announce(t("document_library.announce_ready", { name: outcome.file.name }), { polite: true });
            } else if (outcome.status === "deferred") {
                announce(t("document_library.review_deferred_to_library", { name: outcome.file.name }), { polite: true });
            }
        },
        [announce, setDocuments, t]
    );

    const { classificationRequired, uploadFilesWithDialog, uploadDialog } = useDocumentUploadDialog({
        scope: conversationKey,
        reviewDocument,
        isReviewOpen,
        onItemFinished: handleDialogItemFinished
    });

    // Uploads finish independently of renders, so state changes always go through updater functions;
    // this ref is only read for decisions that tolerate a value from the last render.
    const latestDocumentsRef = useRef(documents);
    // Controllers exist from placeholder creation, including the duplicate-check phase.
    const uploadControllersRef = useRef(new Map<string, AbortController>());
    // Bumped on every chat switch so a duplicate check that started in the previous chat is discarded.
    const conversationGenerationRef = useRef(0);

    useEffect(() => {
        latestDocumentsRef.current = documents;
    }, [documents]);

    useEffect(() => {
        conversationGenerationRef.current += 1;
        setPendingDuplicateChecks(0);
        setDuplicateUploads(current => (current.length === 0 ? current : []));
    }, [conversationKey]);

    const hasUnavailableDocuments = documents.some(document => document.status === "unavailable");
    const isSendBlocked = isSendBlockedByDocuments(documents) || pendingDuplicateChecks > 0;

    const upload = useCallback(
        (pending: UploadingChatDocument, controller: AbortController) => {
            const uploadGeneration = conversationGenerationRef.current;
            void (async () => {
                let pendingReviewDocumentId = pending.pendingReviewDocumentId;
                try {
                    const uploaded = pendingReviewDocumentId
                        ? { id: pendingReviewDocumentId, filename: pending.name, status: "pending_review" as const }
                        : await uploadDocumentApi(pending.file, controller.signal);
                    if (controller.signal.aborted || uploadControllersRef.current.get(pending.id) !== controller) return;
                    if (isPendingDocumentReviewReference(uploaded)) pendingReviewDocumentId = uploaded.id;
                    if (isPendingDocumentReviewReference(uploaded) && uploadGeneration !== conversationGenerationRef.current) return;
                    const document = isPendingDocumentReviewReference(uploaded) ? await reviewDocument(uploaded.id, controller.signal) : uploaded;
                    if (!document) {
                        setDocuments(current => current.filter(entry => entry.id !== pending.id));
                        return;
                    }
                    if (controller.signal.aborted || uploadGeneration !== conversationGenerationRef.current) return;
                    if (isPendingDocumentReviewReference(document)) {
                        setDocuments(current => current.filter(entry => entry.id !== pending.id));
                        announce(t("document_library.review_deferred_to_library", { name: pending.name }), { polite: true });
                        return;
                    }
                    setDocuments(current => current.map(entry => (entry.id === pending.id ? toChatDocument(document) : entry)));
                    announce(t("document_library.announce_ready", { name: pending.name }), { polite: true });
                } catch (error) {
                    if (controller.signal.aborted || uploadControllersRef.current.get(pending.id) !== controller) return;
                    if (error instanceof DOMException && error.name === "AbortError") {
                        setDocuments(current => current.filter(entry => entry.id !== pending.id));
                        return;
                    }
                    console.error("Failed to upload document:", error);
                    const errorMessage = t(getUploadErrorKey(error));
                    const failed: ChatDocument = { ...pending, pendingReviewDocumentId, status: "failed", errorMessage };
                    setDocuments(current => current.map(entry => (entry.id === pending.id ? failed : entry)));
                    announce(t("document_library.upload_failed_named", { name: pending.name, reason: errorMessage }), { alert: true });
                } finally {
                    if (uploadControllersRef.current.get(pending.id) === controller) uploadControllersRef.current.delete(pending.id);
                }
            })();
        },
        [announce, reviewDocument, setDocuments, t]
    );

    const attachFiles = useCallback(
        async (files: File[], { skipDuplicateCheck = false } = {}) => {
            const knownSignatures = new Set(latestDocumentsRef.current.map(getDocumentSignature));
            const uniqueFiles: File[] = [];
            for (const file of files) {
                const signature = getFileSignature(file);
                if (knownSignatures.has(signature)) continue;
                knownSignatures.add(signature);
                uniqueFiles.push(file);
            }
            if (uniqueFiles.length === 0) return;

            const generation = conversationGenerationRef.current;

            if (classificationRequired) {
                let library: DocumentLibraryEntry[] = [];
                if (!skipDuplicateCheck) {
                    setPendingDuplicateChecks(count => count + 1);
                    try {
                        library = await listDocumentsApi();
                    } catch (error) {
                        console.error("Failed to check the library for duplicates:", error);
                    } finally {
                        if (generation === conversationGenerationRef.current) {
                            setPendingDuplicateChecks(count => Math.max(0, count - 1));
                        }
                    }
                }
                if (generation !== conversationGenerationRef.current) return;

                const duplicates: DuplicateUpload[] = [];
                const filesToUpload: File[] = [];
                for (const file of uniqueFiles) {
                    const duplicate = findLibraryDuplicate(file, library);
                    if (!duplicate) {
                        filesToUpload.push(file);
                        continue;
                    }
                    const isDuplicate = (document: ChatDocument) => isLibraryDocument(document) && document.id === duplicate.id;
                    const alreadyAttached = latestDocumentsRef.current.some(isDuplicate);
                    if (!alreadyAttached) {
                        setDocuments(current => (current.some(isDuplicate) ? current : [...current, toChatDocument(duplicate)]));
                    }
                    duplicates.push({ file, documentId: duplicate.id, attachedByUpload: !alreadyAttached });
                }
                if (duplicates.length > 0) {
                    setDuplicateUploads(current => {
                        const known = new Set(current.map(duplicate => getFileSignature(duplicate.file)));
                        return [...current, ...duplicates.filter(duplicate => !known.has(getFileSignature(duplicate.file)))];
                    });
                }
                if (filesToUpload.length > 0) {
                    void uploadFilesWithDialog(filesToUpload.map(file => ({ file })));
                }
                return;
            }

            // Without pre-upload classification, chips appear immediately so background uploads stay visible.
            const pendingUploads = uniqueFiles.map(createPendingUpload);
            const controllers = new Map(pendingUploads.map(pending => [pending.id, new AbortController()]));
            controllers.forEach((controller, id) => uploadControllersRef.current.set(id, controller));
            setDocuments(current => [...current, ...pendingUploads]);

            let library: DocumentLibraryEntry[] = [];
            if (!skipDuplicateCheck) {
                try {
                    library = await listDocumentsApi();
                } catch (error) {
                    // Duplicate detection is a convenience; a real library problem surfaces through the upload itself.
                    console.error("Failed to check the library for duplicates:", error);
                }
            }
            // The chat was switched meanwhile: its placeholders are gone, so neither upload nor report duplicates.
            if (generation !== conversationGenerationRef.current) {
                controllers.forEach((controller, id) => {
                    if (uploadControllersRef.current.get(id) === controller) uploadControllersRef.current.delete(id);
                });
                return;
            }

            const duplicates: DuplicateUpload[] = [];
            const uploadsToStart: Array<[UploadingChatDocument, AbortController]> = [];
            for (const pending of pendingUploads) {
                const controller = controllers.get(pending.id)!;
                if (controller.signal.aborted) continue;
                const duplicate = findLibraryDuplicate(pending.file, library);
                if (!duplicate) {
                    uploadsToStart.push([pending, controller]);
                    continue;
                }
                uploadControllersRef.current.delete(pending.id);
                const isDuplicate = (document: ChatDocument) => isLibraryDocument(document) && document.id === duplicate.id;
                const alreadyAttached = latestDocumentsRef.current.some(isDuplicate);
                // The placeholder turns into the existing document unless that one is attached already.
                setDocuments(current =>
                    current.some(isDuplicate)
                        ? current.filter(document => document.id !== pending.id)
                        : current.map(document => (document.id === pending.id ? toChatDocument(duplicate) : document))
                );
                duplicates.push({ file: pending.file, documentId: duplicate.id, attachedByUpload: !alreadyAttached });
            }
            if (duplicates.length > 0) {
                // Earlier batches stay unresolved until the user decides; dropping the same file again must not list it twice.
                setDuplicateUploads(current => {
                    const known = new Set(current.map(duplicate => getFileSignature(duplicate.file)));
                    return [...current, ...duplicates.filter(duplicate => !known.has(getFileSignature(duplicate.file)))];
                });
            }

            uploadsToStart.forEach(([pending, controller]) => upload(pending, controller));
        },
        [classificationRequired, setDocuments, upload, uploadFilesWithDialog]
    );

    const uploadDuplicatesAnyway = useCallback(() => {
        const detachIds = new Set(duplicateUploads.filter(duplicate => duplicate.attachedByUpload).map(duplicate => duplicate.documentId));
        setDocuments(current => current.filter(document => !(isLibraryDocument(document) && detachIds.has(document.id))));
        setDuplicateUploads([]);
        void attachFiles(
            duplicateUploads.map(duplicate => duplicate.file),
            { skipDuplicateCheck: true }
        );
    }, [attachFiles, duplicateUploads, setDocuments]);

    const dismissDuplicates = useCallback(() => setDuplicateUploads([]), []);

    const toggleLibraryDocument = useCallback(
        (document: DocumentLibraryEntry, attach: boolean) => {
            setDocuments(current => {
                const others = current.filter(entry => !(isLibraryDocument(entry) && entry.id === document.id));
                return attach ? [...others, toChatDocument(document)] : others;
            });
        },
        [setDocuments]
    );

    const removeDocument = useCallback(
        (id: string) => {
            const removed = latestDocumentsRef.current.find(document => document.id === id);
            const controller = uploadControllersRef.current.get(id);
            if (controller) {
                uploadControllersRef.current.delete(id);
                controller.abort();
            }
            setDocuments(current => current.filter(document => document.id !== id));
            if (removed)
                announce(t(controller ? "document_library.announce_upload_cancelled" : "document_library.announce_removed", { name: removed.name }), {
                    polite: true
                });
        },
        [announce, setDocuments, t]
    );

    const retryUpload = useCallback(
        (id: string) => {
            const document = latestDocumentsRef.current.find(entry => entry.id === id);
            if (document?.status !== "failed") return;
            const retried: UploadingChatDocument = {
                status: "uploading",
                id,
                file: document.file,
                name: document.name,
                size: document.size,
                pendingReviewDocumentId: document.pendingReviewDocumentId
            };
            const controller = new AbortController();
            uploadControllersRef.current.set(id, controller);
            setDocuments(current => current.map(entry => (entry.id === id ? retried : entry)));
            upload(retried, controller);
        },
        [setDocuments, upload]
    );

    /** Documents sent with a turn may have been read by the agent, which changes what removing them means. */
    const markReadyDocumentsAsUsed = useCallback(() => {
        if (!latestDocumentsRef.current.some(document => document.status === "ready" && !document.usedInChat)) return;
        setDocuments(current => current.map(document => (document.status === "ready" ? { ...document, usedInChat: true } : document)));
    }, [setDocuments]);

    return {
        hasUnavailableDocuments,
        isSendBlocked,
        dialog: reviewDialog,
        uploadDialog,
        duplicateUploads,
        attachFiles,
        uploadDuplicatesAnyway,
        dismissDuplicates,
        toggleLibraryDocument,
        removeDocument,
        retryUpload,
        markReadyDocumentsAsUsed
    };
};
