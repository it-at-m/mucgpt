import { useCallback, useEffect, useRef, useState } from "react";
import {
    AriaLiveAnnouncer,
    Body1,
    Caption1,
    Caption1Strong,
    Dialog,
    DialogActions,
    DialogBody,
    DialogContent,
    DialogSurface,
    DialogTitle,
    MessageBar,
    MessageBarActions,
    MessageBarBody,
    ProgressBar,
    Skeleton,
    SkeletonItem,
    Title2,
    Title3,
    mergeClasses,
    useAnnounce
} from "@fluentui/react-components";
import { ArrowClockwise16Regular, ArrowUpload20Regular, ArrowUpload32Regular, Dismiss20Regular } from "@fluentui/react-icons";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { deleteDocumentApi, isPendingDocumentReviewReference, listDocumentsApi, uploadDocumentApi } from "../../api/documents-client";
import { ApiError } from "../../api/fetch-utils";
import type { DocumentLibraryEntry } from "../../api/models";
import { DOCUMENT_LIBRARY_LIMIT } from "../../components/ChatDocuments/documentSelection";
import { getUploadErrorKey } from "../../components/ChatDocuments/uploadErrors";
import { useFileDropZone } from "../../components/ChatDocuments/useFileDropZone";
import { useFilePicker } from "../../components/ChatDocuments/useFilePicker";
import { useDocumentReview } from "../../components/ChatDocuments/useDocumentReview";
import { useDocumentUploadDialog, type UploadDialogOutcome } from "../../components/ChatDocuments/useDocumentUploadDialog";
import { useConfigContext } from "../../context/ConfigContext";
import {
    clearStoredParsedDocumentPendingReviewId,
    getStoredParsedDocuments,
    removeStoredParsedDocument,
    setStoredParsedDocumentPendingReviewId,
    type StoredParsedDocument
} from "../../service/parsedDocumentStorage";
import { Button } from "../../ui/Button";
import { isClassificationConfigured } from "../../utils/classification";
import { toIntlLocale } from "../../utils/locale";
import { LegacyDocumentRow, LibraryDocumentRow, UploadRow, type PendingUpload } from "./DocumentRows";
import styles from "./Documents.module.css";

const SKELETON_ROW_COUNT = 4;
const SEGMENTED_METER_MAX_SLOTS = 12;

const DELETE_ERROR_KEYS: Record<number, string> = {
    409: "document_library.delete_error_busy",
    429: "document_library.upload_error_busy"
};

const DocumentsSkeleton = ({ hasClassifications, label }: { hasClassifications: boolean; label: string }) => (
    <div className={styles.listSurface} role="status" aria-label={label}>
        <Skeleton className={styles.skeletonList}>
            {Array.from({ length: SKELETON_ROW_COUNT }, (_, index) => (
                <div key={index} className={mergeClasses(styles.row, hasClassifications ? styles.rowWithTags : styles.rowCompact)}>
                    <div className={styles.rowMain}>
                        <SkeletonItem shape="rectangle" className={styles.skeletonIcon} />
                        <div className={styles.skeletonCopy}>
                            <SkeletonItem shape="rectangle" className={styles.skeletonTitle} />
                            <SkeletonItem shape="rectangle" className={styles.skeletonMeta} />
                        </div>
                    </div>
                    {hasClassifications && (
                        <div className={styles.rowTags}>
                            <SkeletonItem shape="rectangle" className={styles.skeletonBadge} />
                            <SkeletonItem shape="rectangle" className={styles.skeletonBadgeWide} />
                        </div>
                    )}
                    <div className={styles.rowActions}>
                        <SkeletonItem shape="rectangle" className={styles.skeletonAction} />
                    </div>
                </div>
            ))}
        </Skeleton>
    </div>
);

const DocumentsContent = () => {
    const { t, i18n } = useTranslation();
    const { announce } = useAnnounce();
    const navigate = useNavigate();
    const config = useConfigContext();
    const isDocumentProcessingEnabled = config.document_processing_enabled;
    const hasClassifications = isClassificationConfigured(config, "confidentiality") || isClassificationConfigured(config, "personal_data");
    const [documents, setDocuments] = useState<DocumentLibraryEntry[] | null>(null);
    const [hasLoadError, setHasLoadError] = useState(false);
    const [uploads, setUploads] = useState<PendingUpload[]>([]);
    const [actionError, setActionError] = useState<string>();
    const [documentToDelete, setDocumentToDelete] = useState<DocumentLibraryEntry | null>(null);
    const [busyIds, setBusyIds] = useState<string[]>([]);
    const [isLegacyMigrationActive, setIsLegacyMigrationActive] = useState(false);
    const [legacyDocuments, setLegacyDocuments] = useState<StoredParsedDocument[]>(getStoredParsedDocuments);

    const loadRequestIdRef = useRef(0);
    const uploadControllersRef = useRef(new Map<string, AbortController>());
    const legacyMigrationActiveRef = useRef(false);
    const uploadButtonRef = useRef<HTMLButtonElement>(null);
    const restoreFocusRef = useRef(false);

    // Parallel uploads each reload the list; only the latest request reflects every finished upload.
    const loadDocuments = useCallback(async () => {
        const requestId = ++loadRequestIdRef.current;
        try {
            const nextDocuments = await listDocumentsApi();
            if (requestId !== loadRequestIdRef.current) return;
            setDocuments(nextDocuments);
            setHasLoadError(false);
            setUploads(current => current.filter(upload => !upload.documentId || !nextDocuments.some(document => document.id === upload.documentId)));
        } catch (error) {
            if (requestId !== loadRequestIdRef.current) return;
            console.error("Failed to load the document library:", error);
            setHasLoadError(true);
        }
    }, []);

    const handleReviewCancelled = useCallback(
        (documentId: string) => {
            if (clearStoredParsedDocumentPendingReviewId(documentId)) {
                setLegacyDocuments(getStoredParsedDocuments());
            }
            void loadDocuments();
        },
        [loadDocuments]
    );

    const { reviewDocument, dialog, isOpen: isReviewOpen } = useDocumentReview(undefined, handleReviewCancelled);

    useEffect(() => {
        if (!restoreFocusRef.current || isReviewOpen) return;
        restoreFocusRef.current = false;
        if (uploadButtonRef.current && !uploadButtonRef.current.disabled) uploadButtonRef.current.focus();
        else document.getElementById("document-library-title")?.focus();
    }, [isReviewOpen, uploads]);

    const restoreUploadFocusIfNeeded = useCallback((id: string) => {
        if (document.activeElement?.closest("[data-upload-id]")?.getAttribute("data-upload-id") === id) restoreFocusRef.current = true;
    }, []);

    useEffect(() => {
        if (isDocumentProcessingEnabled) void loadDocuments();
    }, [isDocumentProcessingEnabled, loadDocuments]);

    const handleDialogItemFinished = useCallback(
        async (outcome: UploadDialogOutcome) => {
            if (outcome.status === "ready" || outcome.status === "deferred") {
                await loadDocuments();
            } else if (outcome.status === "cancelled") {
                void loadDocuments();
            }
        },
        [loadDocuments]
    );

    const { classificationRequired, uploadFilesWithDialog, uploadDialog } = useDocumentUploadDialog({
        reviewDocument,
        isReviewOpen,
        onItemFinished: handleDialogItemFinished
    });

    const runUpload = useCallback(
        async (upload: PendingUpload, uploadController?: AbortController) => {
            const controller = uploadController ?? new AbortController();
            uploadControllersRef.current.set(upload.id, controller);
            let pendingReviewDocumentId = upload.pendingReviewDocumentId;
            try {
                const uploaded = pendingReviewDocumentId
                    ? { id: pendingReviewDocumentId, filename: upload.file.name, status: "pending_review" as const }
                    : await uploadDocumentApi(upload.file, controller.signal);
                if (controller.signal.aborted || uploadControllersRef.current.get(upload.id) !== controller) return;
                if (isPendingDocumentReviewReference(uploaded)) pendingReviewDocumentId = uploaded.id;
                const document = isPendingDocumentReviewReference(uploaded) ? await reviewDocument(uploaded.id, controller.signal) : uploaded;
                if (!document) {
                    setUploads(current => current.filter(entry => entry.id !== upload.id));
                    await loadDocuments();
                    return;
                }
                // The row stays until the reloaded list contains the document, so it never disappears in between.
                restoreUploadFocusIfNeeded(upload.id);
                setUploads(current => current.map(entry => (entry.id === upload.id ? { ...entry, documentId: uploaded.id } : entry)));
            } catch (error) {
                if (controller.signal.aborted || uploadControllersRef.current.get(upload.id) !== controller) return;
                if (error instanceof DOMException && error.name === "AbortError") {
                    restoreFocusRef.current = true;
                    setUploads(current => current.filter(entry => entry.id !== upload.id));
                    return;
                }
                console.error("Failed to upload document:", error);
                setUploads(current =>
                    current.map(entry => (entry.id === upload.id ? { ...entry, pendingReviewDocumentId, errorMessage: t(getUploadErrorKey(error)) } : entry))
                );
            } finally {
                if (uploadControllersRef.current.get(upload.id) === controller) uploadControllersRef.current.delete(upload.id);
            }
            await loadDocuments();
        },
        [loadDocuments, reviewDocument, restoreUploadFocusIfNeeded, t]
    );

    const uploadFiles = useCallback(
        (files: File[]) => {
            if (classificationRequired) {
                void uploadFilesWithDialog(files.map(file => ({ file })));
                return;
            }
            const newUploads = files.map(file => ({ id: crypto.randomUUID(), file }));
            setUploads(current => [...current, ...newUploads]);
            newUploads.forEach(upload => void runUpload(upload));
        },
        [classificationRequired, runUpload, uploadFilesWithDialog]
    );

    const retryUpload = (upload: PendingUpload) => {
        const retried = { ...upload, errorMessage: undefined };
        restoreUploadFocusIfNeeded(upload.id);
        setUploads(current => current.map(entry => (entry.id === upload.id ? retried : entry)));
        void runUpload(retried);
    };

    const removeUpload = (upload: PendingUpload) => {
        const controller = uploadControllersRef.current.get(upload.id);
        // A successful upload waiting for the list to refresh can no longer be cancelled.
        if (!upload.errorMessage && !controller) return;
        if (controller) {
            uploadControllersRef.current.delete(upload.id);
            controller.abort();
            announce(t("document_library.announce_upload_cancelled", { name: upload.file.name }), { polite: true });
        }
        restoreUploadFocusIfNeeded(upload.id);
        setUploads(current => current.filter(entry => entry.id !== upload.id));
    };

    const { openFilePicker, inputProps: fileInputProps } = useFilePicker(uploadFiles);

    const withBusy = async (id: string, action: () => Promise<void>) => {
        setBusyIds(current => [...current, id]);
        try {
            await action();
        } finally {
            setBusyIds(current => current.filter(busyId => busyId !== id));
        }
    };

    const deleteDocument = (document: DocumentLibraryEntry) => {
        setActionError(undefined);
        return withBusy(document.id, async () => {
            try {
                await deleteDocumentApi(document.id);
            } catch (error) {
                console.error("Failed to delete document:", error);
                const status = error instanceof ApiError ? error.status : undefined;
                setActionError(t((status && DELETE_ERROR_KEYS[status]) || "document_library.error"));
            }
            await loadDocuments();
        });
    };

    const reviewLibraryDocument = (document: DocumentLibraryEntry) => {
        setActionError(undefined);
        return withBusy(document.id, async () => {
            try {
                await reviewDocument(document.id);
            } catch (error) {
                console.error("Failed to review document:", error);
                const isBusy = error instanceof ApiError && error.status === 429;
                setActionError(t(isBusy ? "document_library.upload_error_busy" : "document_library.review_error"));
            }
            await loadDocuments();
        });
    };

    const migrateLegacyDocument = async (document: StoredParsedDocument) => {
        if (legacyMigrationActiveRef.current) return;
        legacyMigrationActiveRef.current = true;
        setIsLegacyMigrationActive(true);
        setActionError(undefined);
        try {
            await withBusy(document.id, async () => {
                // Only the extracted text was kept in the browser, so it is stored as a text file.
                const filename = document.name.toLowerCase().endsWith(".txt") ? document.name : `${document.name}.txt`;
                try {
                    if (!document.pendingReviewDocumentId && classificationRequired) {
                        const file = new File([document.content], filename, { type: "text/plain" });
                        const [outcome] = await uploadFilesWithDialog([
                            {
                                file,
                                onPendingReview: documentId => {
                                    if (!setStoredParsedDocumentPendingReviewId(document.id, documentId)) {
                                        throw new Error("Could not persist the pending document migration state");
                                    }
                                }
                            }
                        ]);
                        if (outcome?.status === "ready") removeStoredParsedDocument(document.id);
                        setLegacyDocuments(getStoredParsedDocuments());
                        return;
                    }
                    const uploaded = document.pendingReviewDocumentId
                        ? { id: document.pendingReviewDocumentId, filename, status: "pending_review" as const }
                        : await uploadDocumentApi(new File([document.content], filename, { type: "text/plain" }));
                    const isPending = isPendingDocumentReviewReference(uploaded);
                    if (isPending && !document.pendingReviewDocumentId && !setStoredParsedDocumentPendingReviewId(document.id, uploaded.id)) {
                        throw new Error("Could not persist the pending document migration state");
                    }
                    const result = isPending ? await reviewDocument(uploaded.id) : uploaded;
                    if (result && !isPendingDocumentReviewReference(result)) removeStoredParsedDocument(document.id);
                    setLegacyDocuments(getStoredParsedDocuments());
                } catch (error) {
                    console.error("Failed to move the browser document to the library:", error);
                    setActionError(t("document_library.upload_failed_named", { name: document.name, reason: t(getUploadErrorKey(error)) }));
                }
                await loadDocuments();
            });
        } finally {
            legacyMigrationActiveRef.current = false;
            setIsLegacyMigrationActive(false);
        }
    };

    const deleteLegacyDocument = (document: StoredParsedDocument) => {
        removeStoredParsedDocument(document.id);
        setLegacyDocuments(getStoredParsedDocuments());
    };

    const storedCount = documents?.length ?? 0;
    const activeUploadCount = uploads.filter(upload => !upload.errorMessage).length;
    const usedSlots = storedCount + activeUploadCount;
    const isLibraryFull = documents !== null && usedSlots >= DOCUMENT_LIBRARY_LIMIT;
    const canUpload = isDocumentProcessingEnabled && documents !== null && !isLibraryFull;
    const { isDragActive, dropZoneProps } = useFileDropZone(uploadFiles, canUpload);
    const usage = { used: storedCount, limit: DOCUMENT_LIBRARY_LIMIT };
    const dateFormatter = new Intl.DateTimeFormat(toIntlLocale(i18n.resolvedLanguage || i18n.language), { dateStyle: "medium" });
    const formatDate = (value: string) => {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? value : dateFormatter.format(date);
    };
    const isEmpty = documents?.length === 0 && uploads.length === 0;

    if (!isDocumentProcessingEnabled) {
        return (
            <main className={styles.page}>
                <div className={styles.content}>
                    <MessageBar intent="warning">
                        <MessageBarBody>{t("document_library.upload_error_disabled")}</MessageBarBody>
                    </MessageBar>
                </div>
            </main>
        );
    }

    return (
        <main className={styles.page} {...dropZoneProps}>
            <div className={styles.content}>
                <header className={styles.header}>
                    <div className={styles.headerCopy}>
                        <Title2 as="h1" className={styles.title} id="document-library-title" tabIndex={-1}>
                            {t("document_library.page_title")}
                        </Title2>
                        {documents !== null && !isEmpty && (
                            <div className={styles.quotaRow}>
                                <Caption1 className={styles.quotaLabel}>{t("document_library.quota", usage)}</Caption1>
                                {DOCUMENT_LIBRARY_LIMIT <= SEGMENTED_METER_MAX_SLOTS ? (
                                    <div className={styles.slotMeter} aria-hidden="true">
                                        {Array.from({ length: DOCUMENT_LIBRARY_LIMIT }, (_, index) => {
                                            const isFilled = index < storedCount;
                                            const isUploadingSlot = !isFilled && index < usedSlots;
                                            return (
                                                <span
                                                    key={index}
                                                    className={mergeClasses(
                                                        styles.slotSegment,
                                                        isFilled && (isLibraryFull ? styles.slotSegmentFull : styles.slotSegmentFilled),
                                                        isUploadingSlot && styles.slotSegmentPending
                                                    )}
                                                />
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <ProgressBar
                                        className={styles.quotaBar}
                                        value={Math.min(1, usedSlots / DOCUMENT_LIBRARY_LIMIT)}
                                        thickness="medium"
                                        color={isLibraryFull ? "warning" : "brand"}
                                        aria-hidden="true"
                                    />
                                )}
                            </div>
                        )}
                    </div>
                    {documents !== null && !isEmpty && (
                        <div className={styles.headerActions}>
                            <Button ref={uploadButtonRef} appearance="primary" icon={<ArrowUpload20Regular />} disabled={!canUpload} onClick={openFilePicker}>
                                {t("document_library.upload")}
                            </Button>
                        </div>
                    )}
                    <input {...fileInputProps} aria-label={t("document_library.upload")} />
                </header>

                {isLibraryFull && (
                    <MessageBar intent="warning" className={styles.message}>
                        <MessageBarBody>{t("document_library.library_full", usage)}</MessageBarBody>
                    </MessageBar>
                )}
                {actionError && (
                    <MessageBar intent="error" className={styles.message}>
                        <MessageBarBody>{actionError}</MessageBarBody>
                        <MessageBarActions
                            containerAction={
                                <Button
                                    appearance="subtle"
                                    icon={<Dismiss20Regular />}
                                    aria-label={t("document_library.dismiss")}
                                    onClick={() => setActionError(undefined)}
                                />
                            }
                        />
                    </MessageBar>
                )}
                {hasLoadError && (
                    <MessageBar intent="error" className={styles.message}>
                        <MessageBarBody>{t("document_library.error")}</MessageBarBody>
                        <MessageBarActions>
                            <Button icon={<ArrowClockwise16Regular />} onClick={() => void loadDocuments()}>
                                {t("document_library.refresh")}
                            </Button>
                        </MessageBarActions>
                    </MessageBar>
                )}

                {documents === null && !hasLoadError && (
                    <DocumentsSkeleton hasClassifications={hasClassifications} label={t("document_library.menu_loading")} />
                )}

                {isEmpty && (
                    <section className={mergeClasses(styles.emptyState, isDragActive && styles.emptyStateDragActive)}>
                        <span className={styles.emptyIcon} aria-hidden="true">
                            <ArrowUpload32Regular />
                        </span>
                        <Title3 as="h2" className={styles.emptyTitle}>
                            {t("document_library.empty_title")}
                        </Title3>
                        <Body1 className={styles.emptyDescription}>{t("document_library.empty_message")}</Body1>
                        <Button
                            ref={uploadButtonRef}
                            appearance="primary"
                            icon={<ArrowUpload20Regular />}
                            disabled={!canUpload}
                            onClick={openFilePicker}
                            className={styles.emptyAction}
                        >
                            {t("document_library.upload")}
                        </Button>
                        {legacyDocuments.length > 0 && <Caption1 className={styles.emptyHint}>{t("document_library.empty_browser_hint")}</Caption1>}
                    </section>
                )}

                {documents !== null && !isEmpty && (
                    <div className={mergeClasses(styles.listSurface, isDragActive && styles.listSurfaceDragActive)}>
                        {isDragActive && (
                            <div className={styles.dropBanner} role="status">
                                <ArrowUpload20Regular aria-hidden="true" />
                                <Caption1Strong>{t("document_library.drop_active")}</Caption1Strong>
                            </div>
                        )}
                        <ul className={styles.list} aria-label={t("document_library.page_title")}>
                            {uploads.map(upload => (
                                <UploadRow
                                    key={upload.id}
                                    upload={upload}
                                    showClassificationColumn={hasClassifications}
                                    onRetry={() => retryUpload(upload)}
                                    onRemove={() => removeUpload(upload)}
                                />
                            ))}
                            {documents.map(document => (
                                <LibraryDocumentRow
                                    key={document.id}
                                    document={document}
                                    isBusy={busyIds.includes(document.id)}
                                    showClassificationColumn={hasClassifications}
                                    formatDate={formatDate}
                                    onStartChat={() => navigate(`/chat?new=${Date.now()}&documents=${encodeURIComponent(document.id)}`)}
                                    onReview={() => void reviewLibraryDocument(document)}
                                    onDelete={() => setDocumentToDelete(document)}
                                />
                            ))}
                        </ul>
                    </div>
                )}

                {legacyDocuments.length > 0 && (
                    <section className={styles.legacy} aria-labelledby="legacy-documents-title">
                        <div className={styles.legacyHeader}>
                            <Title3 as="h2" id="legacy-documents-title" className={styles.legacyTitle}>
                                {t("document_library.legacy_title")}
                            </Title3>
                            <Body1 className={styles.legacyDescription}>{t("document_library.legacy_description")}</Body1>
                        </div>
                        <div className={styles.listSurface}>
                            <ul className={styles.list} aria-labelledby="legacy-documents-title">
                                {legacyDocuments.map(document => (
                                    <LegacyDocumentRow
                                        key={document.id}
                                        document={document}
                                        isBusy={busyIds.includes(document.id)}
                                        canMigrate={canUpload && !isLegacyMigrationActive}
                                        formatDate={formatDate}
                                        onMigrate={() => void migrateLegacyDocument(document)}
                                        onDelete={() => deleteLegacyDocument(document)}
                                    />
                                ))}
                            </ul>
                        </div>
                    </section>
                )}
            </div>

            {dialog}
            {uploadDialog}
            <Dialog open={documentToDelete !== null} onOpenChange={(_, data) => !data.open && setDocumentToDelete(null)}>
                <DialogSurface>
                    <DialogBody>
                        <DialogTitle>{t("document_library.delete_confirm_title")}</DialogTitle>
                        <DialogContent>{t("document_library.delete_confirm_message", { name: documentToDelete?.filename })}</DialogContent>
                        <DialogActions>
                            <Button appearance="secondary" onClick={() => setDocumentToDelete(null)}>
                                {t("common.cancel")}
                            </Button>
                            <Button
                                appearance="secondary"
                                tone="danger"
                                onClick={() => {
                                    if (documentToDelete) void deleteDocument(documentToDelete);
                                    setDocumentToDelete(null);
                                }}
                            >
                                {t("common.delete")}
                            </Button>
                        </DialogActions>
                    </DialogBody>
                </DialogSurface>
            </Dialog>
        </main>
    );
};

const Documents = () => (
    <AriaLiveAnnouncer>
        <DocumentsContent />
    </AriaLiveAnnouncer>
);

export default Documents;
