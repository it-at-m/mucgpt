import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { isPendingDocumentReviewReference, uploadDocumentApi } from "../../api/documents-client";
import type { ApplicationConfig, DocumentClassifications, DocumentMetadata, PendingDocumentReviewReference } from "../../api/models";
import { useConfigContext } from "../../context/ConfigContext";
import { classificationLevels } from "../../utils/classification";
import { DocumentUploadDialog, type UploadDialogPhase } from "./DocumentUploadDialog";
import { getUploadErrorKey } from "./uploadErrors";

export type UploadDialogItem = {
    file: File;
    /** Optional hook run as soon as the server stages a pending review (e.g. to persist legacy migration state). */
    onPendingReview?: (documentId: string) => void;
};

export type UploadDialogOutcome =
    | { status: "ready"; file: File; document: DocumentMetadata }
    | { status: "deferred"; file: File; document: PendingDocumentReviewReference }
    | { status: "skipped"; file: File }
    | { status: "cancelled"; file: File };

type Session = {
    items: UploadDialogItem[];
    index: number;
    outcomes: UploadDialogOutcome[];
    resolve: (outcomes: UploadDialogOutcome[]) => void;
};

type Options = {
    /** Resets and aborts any active upload session when the surrounding scope (e.g. chat) changes. */
    scope?: string;
    reviewDocument: (documentId: string, signal?: AbortSignal) => Promise<DocumentMetadata | PendingDocumentReviewReference | null>;
    /** True while DocumentReviewDialog is open, allowing a seamless handoff with zero flicker. */
    isReviewOpen: boolean;
    onItemFinished?: (outcome: UploadDialogOutcome) => void | Promise<void>;
};

const needsClassification = (config: ApplicationConfig) =>
    classificationLevels(config, "confidentiality").length > 0 || classificationLevels(config, "personal_data").length > 0;

/**
 * Orchestrates the sequential upload dialog when document classifications are configured:
 * classify -> upload & check (with spinner in the same dialog) -> seamless handoff to DocumentReviewDialog.
 */
export const useDocumentUploadDialog = ({ scope, reviewDocument, isReviewOpen, onItemFinished }: Options) => {
    const { t } = useTranslation();
    const config = useConfigContext();
    const classificationRequired = needsClassification(config);

    const sessionsRef = useRef<Session[]>([]);
    const activeControllerRef = useRef<AbortController | null>(null);
    const advancingItemRef = useRef<UploadDialogItem | null>(null);
    const generationRef = useRef(0);
    const onItemFinishedRef = useRef(onItemFinished);

    useEffect(() => {
        onItemFinishedRef.current = onItemFinished;
    }, [onItemFinished]);

    const [activeFile, setActiveFile] = useState<{ filename: string; step: number; total: number } | null>(null);
    const [phase, setPhase] = useState<UploadDialogPhase>("classify");
    const [selection, setSelection] = useState<DocumentClassifications>({});
    const [errorMessage, setErrorMessage] = useState<string>();
    const [canChangeClassification, setCanChangeClassification] = useState(false);
    const [pendingReviewDocumentId, setPendingReviewDocumentId] = useState<string>();
    // Keeps the upload dialog hidden during the single commit between review closing and the review promise settling.
    const [reviewEntered, setReviewEntered] = useState(false);

    useEffect(() => {
        if (phase === "uploading" && isReviewOpen) {
            setReviewEntered(true);
        }
    }, [isReviewOpen, phase]);

    const syncCurrentView = useCallback(() => {
        const session = sessionsRef.current[0];
        if (!session) {
            setActiveFile(null);
            setPhase("classify");
            setSelection({});
            setErrorMessage(undefined);
            setCanChangeClassification(false);
            setPendingReviewDocumentId(undefined);
            setReviewEntered(false);
            return;
        }
        const item = session.items[session.index];
        setActiveFile({ filename: item.file.name, step: session.index + 1, total: session.items.length });
        setPhase("classify");
        setSelection({});
        setErrorMessage(undefined);
        setCanChangeClassification(false);
        setPendingReviewDocumentId(undefined);
        setReviewEntered(false);
    }, []);

    // Abort and clear queued uploads when switching chats or unmounting.
    useEffect(() => {
        generationRef.current += 1;
        return () => {
            generationRef.current += 1;
            activeControllerRef.current?.abort();
            activeControllerRef.current = null;
            advancingItemRef.current = null;
            sessionsRef.current.splice(0).forEach(session => {
                const remaining = session.items.slice(session.outcomes.length).map(item => ({ status: "cancelled" as const, file: item.file }));
                session.resolve([...session.outcomes, ...remaining]);
            });
            setActiveFile(null);
            setPhase("classify");
            setSelection({});
            setErrorMessage(undefined);
            setCanChangeClassification(false);
            setPendingReviewDocumentId(undefined);
            setReviewEntered(false);
        };
    }, [scope]);

    const advanceCurrentItem = useCallback(
        async (outcome: UploadDialogOutcome, expectedSession?: Session, expectedItem?: UploadDialogItem) => {
            const session = sessionsRef.current[0];
            if (!session || (expectedSession && session !== expectedSession)) return;
            const item = session.items[session.index];
            if (!item || (expectedItem && item !== expectedItem) || advancingItemRef.current === item) return;
            advancingItemRef.current = item;
            try {
                session.outcomes.push(outcome);
                await onItemFinishedRef.current?.(outcome);
                if (sessionsRef.current[0] !== session || session.items[session.index] !== item) return;

                if (session.index + 1 < session.items.length) {
                    session.index += 1;
                    syncCurrentView();
                    return;
                }
                sessionsRef.current.shift();
                session.resolve(session.outcomes);
                syncCurrentView();
            } finally {
                if (advancingItemRef.current === item) advancingItemRef.current = null;
            }
        },
        [syncCurrentView]
    );

    const runCurrentUpload = useCallback(
        (classifications: DocumentClassifications, existingReviewId?: string) => {
            const session = sessionsRef.current[0];
            if (!session) return;
            const item = session.items[session.index];
            const generation = generationRef.current;

            activeControllerRef.current?.abort();
            const controller = new AbortController();
            activeControllerRef.current = controller;

            setPhase("uploading");
            setErrorMessage(undefined);
            setCanChangeClassification(false);
            setReviewEntered(false);

            void (async () => {
                let stagedReviewId = existingReviewId;
                try {
                    const uploaded = stagedReviewId
                        ? { id: stagedReviewId, filename: item.file.name, status: "pending_review" as const }
                        : await uploadDocumentApi(item.file, controller.signal, classifications);

                    if (controller.signal.aborted || generation !== generationRef.current || activeControllerRef.current !== controller) return;

                    let result: DocumentMetadata | PendingDocumentReviewReference | null = uploaded;
                    if (isPendingDocumentReviewReference(uploaded)) {
                        stagedReviewId = uploaded.id;
                        setPendingReviewDocumentId(uploaded.id);
                        item.onPendingReview?.(uploaded.id);
                        result = await reviewDocument(uploaded.id, controller.signal);
                    }

                    if (controller.signal.aborted || generation !== generationRef.current || activeControllerRef.current !== controller) return;
                    activeControllerRef.current = null;

                    if (!result) {
                        await advanceCurrentItem({ status: "cancelled", file: item.file }, session, item);
                    } else if (isPendingDocumentReviewReference(result)) {
                        await advanceCurrentItem({ status: "deferred", file: item.file, document: result }, session, item);
                    } else {
                        await advanceCurrentItem({ status: "ready", file: item.file, document: result }, session, item);
                    }
                } catch (error) {
                    if (controller.signal.aborted || generation !== generationRef.current || activeControllerRef.current !== controller) return;
                    activeControllerRef.current = null;
                    if (error instanceof DOMException && error.name === "AbortError") {
                        await advanceCurrentItem({ status: "cancelled", file: item.file }, session, item);
                        return;
                    }
                    console.error("Failed to upload document:", error);
                    const errorKey = getUploadErrorKey(error);
                    setPendingReviewDocumentId(stagedReviewId);
                    setErrorMessage(t(errorKey));
                    setCanChangeClassification(!stagedReviewId && errorKey === "document_library.upload_error_classification");
                    setReviewEntered(false);
                    setPhase("error");
                }
            })();
        },
        [advanceCurrentItem, reviewDocument, t]
    );

    const uploadFilesWithDialog = useCallback(
        (items: UploadDialogItem[]): Promise<UploadDialogOutcome[]> => {
            if (items.length === 0) return Promise.resolve([]);
            return new Promise(resolve => {
                const wasEmpty = sessionsRef.current.length === 0;
                sessionsRef.current.push({ items, index: 0, outcomes: [], resolve });
                if (wasEmpty) syncCurrentView();
            });
        },
        [syncCurrentView]
    );

    const handleChangeClassification = useCallback(() => {
        setPhase("classify");
        setErrorMessage(undefined);
        setCanChangeClassification(false);
    }, []);

    const handleSkip = useCallback(() => {
        const session = sessionsRef.current[0];
        if (!session) return;
        const item = session.items[session.index];
        if (!item || advancingItemRef.current === item) return;
        activeControllerRef.current?.abort();
        activeControllerRef.current = null;
        void advanceCurrentItem({ status: "skipped", file: item.file }, session, item);
    }, [advanceCurrentItem]);

    const handleCancel = useCallback(() => {
        const session = sessionsRef.current.shift();
        if (!session) return;
        activeControllerRef.current?.abort();
        activeControllerRef.current = null;
        advancingItemRef.current = null;
        const remaining = session.items.slice(session.outcomes.length).map(item => ({ status: "cancelled" as const, file: item.file }));
        session.resolve([...session.outcomes, ...remaining]);
        syncCurrentView();
    }, [syncCurrentView]);

    const uploadDialog = activeFile && !isReviewOpen && !reviewEntered && (
        <DocumentUploadDialog
            filename={activeFile.filename}
            step={activeFile.step}
            total={activeFile.total}
            phase={phase}
            selection={selection}
            errorMessage={errorMessage}
            onSelectionChange={setSelection}
            onUpload={() => runCurrentUpload(selection, pendingReviewDocumentId)}
            onRetry={() => runCurrentUpload(selection, pendingReviewDocumentId)}
            onChangeClassification={canChangeClassification ? handleChangeClassification : undefined}
            onSkip={handleSkip}
            onCancel={handleCancel}
        />
    );

    return {
        classificationRequired,
        uploadFilesWithDialog,
        uploadDialog
    };
};
