import {
    Caption1,
    Caption1Strong,
    Dialog,
    DialogBody,
    DialogContent,
    DialogSurface,
    MessageBar,
    MessageBarActions,
    MessageBarBody,
    ProgressBar,
    Subtitle2,
    Tab,
    TabList,
    Tooltip,
    makeStyles,
    mergeClasses,
    shorthands,
    tokens
} from "@fluentui/react-components";
import {
    ArrowDown16Regular,
    ArrowLeft20Regular,
    ArrowRedo20Regular,
    ArrowSync20Regular,
    ArrowUndo20Regular,
    ArrowUp16Regular,
    Checkmark12Regular,
    Checkmark20Regular,
    CheckmarkCircle16Regular,
    CheckmarkCircle20Regular,
    Dismiss20Regular
} from "@fluentui/react-icons";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
    cancelDocumentReviewApi,
    confirmDocumentReviewApi,
    getDocumentReviewApi,
    saveDocumentReviewTextApi,
    startDocumentReviewApi,
    submitDocumentReviewDecisionsApi
} from "../../api/documents-client";
import { ApiError } from "../../api/fetch-utils";
import type {
    ClassificationDimension,
    ClassificationLevel,
    DocumentClassifications,
    DocumentMetadata,
    DocumentReviewDecision,
    DocumentReviewSnapshot,
    PendingDocumentReviewReference
} from "../../api/models";
import { useConfigContext } from "../../context/ConfigContext";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { SearchBox } from "../../ui/SearchBox";
import { classificationLevels, findClassificationLevel } from "../../utils/classification";
import { EdelweissSpinner } from "../EdelweissSpinner";
import { hasRequiredClassifications } from "./DocumentClassificationFields";
import styles from "./DocumentReviewDialog.module.css";
import { DocumentTypeIcon } from "./DocumentTypeIcon";
import { DocumentUploadDialog } from "./DocumentUploadDialog";
import {
    applyReviewTextChanges,
    findTextMatches,
    GENERIC_REDACTION_TEXT,
    getOccurrenceText,
    groupFindings,
    preserveAcceptedDecisions,
    preserveAcceptedDecisionsAfterEdit,
    shouldUseReviewEditorSeed,
    type ReviewDecision
} from "./reviewRedaction";
import { ReviewNavigationGuard } from "./ReviewNavigationGuard";
import {
    ReviewTextEditor,
    type ReviewEditorFindingClick,
    type ReviewEditorHistoryState,
    type ReviewEditorRedactedChipClick,
    type ReviewEditorSelection,
    type ReviewTextEditorHandle
} from "./ReviewTextEditor";
import { getClassificationIssueKey } from "./uploadErrors";

export { applyReviewTextChanges, preserveAcceptedDecisions, shouldUseReviewEditorSeed };

type ReviewTask = {
    snapshot: DocumentReviewSnapshot;
    resolve: (document: DocumentMetadata | PendingDocumentReviewReference | null) => void;
    signal?: AbortSignal;
    abortHandler?: () => void;
};

type MobilePane = "document" | "findings";

type ManualRedactionRecord = {
    id: string;
    originalText: string;
    count: number;
};

type ReviewUndoEntry =
    | { kind: "editor"; manualRedaction?: ManualRedactionRecord }
    | { kind: "decisions"; prev: Record<number, ReviewDecision>; next: Record<number, ReviewDecision> };

const decisionsEqual = (left: Record<number, ReviewDecision>, right: Record<number, ReviewDecision>) => {
    const leftKeys = Object.keys(left);
    if (leftKeys.length !== Object.keys(right).length) return false;
    return leftKeys.every(key => left[Number(key)] === right[Number(key)]);
};

type FloatingPopoverState =
    | { kind: "finding"; indices: number[]; rect: DOMRect }
    | { kind: "selection"; from: number; to: number; text: string; matchCount: number; rect: DOMRect }
    | { kind: "chip"; from: number; to: number; marker: string; originalText?: string; rect: DOMRect };

// Griffel styles win cleanly over Fluent DialogSurface/DialogBody/DialogContent defaults without !important or .fui-* hacks.
const useFluentDialogStyles = makeStyles({
    surface: {
        boxSizing: "border-box",
        width: "min(92vw, 68rem)",
        maxWidth: "calc(100vw - 2rem)",
        height: "min(90dvh, 50rem)",
        maxHeight: "calc(100dvh - 2rem)",
        paddingTop: 0,
        paddingBottom: 0,
        paddingLeft: 0,
        paddingRight: 0,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        ...shorthands.border(tokens.strokeWidthThin, "solid", tokens.colorNeutralStroke3),
        "@media (max-width: 600px)": {
            width: "calc(100vw - 1rem)",
            maxWidth: "calc(100vw - 1rem)",
            height: "calc(100dvh - 1rem)",
            maxHeight: "calc(100dvh - 1rem)"
        }
    },
    body: {
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        flexGrow: 1,
        height: "100%",
        minHeight: 0,
        rowGap: 0,
        columnGap: 0
    },
    content: {
        display: "flex",
        flexDirection: "column",
        flexGrow: 1,
        minHeight: 0,
        maxHeight: "none",
        marginTop: 0,
        marginBottom: 0,
        marginLeft: 0,
        marginRight: 0,
        paddingTop: 0,
        paddingBottom: 0,
        paddingLeft: 0,
        paddingRight: 0,
        overflow: "hidden"
    },
    toolbarSearch: {
        backgroundColor: tokens.colorNeutralBackground1
    },
    sidebarCountBadge: {
        backgroundColor: tokens.colorNeutralBackground3,
        color: tokens.colorNeutralForeground2,
        fontWeight: tokens.fontWeightSemibold,
        ...shorthands.borderColor("transparent")
    },
    dangerGhost: {
        color: tokens.colorStatusDangerForeground1,
        ...shorthands.borderColor("transparent"),
        ":hover": {
            color: tokens.colorStatusDangerForeground1,
            backgroundColor: tokens.colorSubtleBackgroundHover,
            ...shorthands.borderColor("transparent")
        },
        ":hover:active": {
            color: tokens.colorStatusDangerForeground1,
            backgroundColor: tokens.colorSubtleBackgroundPressed,
            ...shorthands.borderColor("transparent")
        }
    }
});

export function useDocumentReview(scope?: string, onReviewCancelled?: (documentId: string) => void) {
    const { t } = useTranslation();
    const config = useConfigContext();
    const dialogStyles = useFluentDialogStyles();

    const queue = useRef<ReviewTask[]>([]);
    const onReviewCancelledRef = useRef(onReviewCancelled);
    useEffect(() => {
        onReviewCancelledRef.current = onReviewCancelled;
    }, [onReviewCancelled]);

    const [active, setActive] = useState<ReviewTask>();
    const [mobilePane, setMobilePane] = useState<MobilePane>("document");
    const [decisions, setDecisions] = useState<Record<number, ReviewDecision>>({});
    const [activeOccurrenceIndices, setActiveOccurrenceIndices] = useState<Set<number>>(() => new Set());
    const [classifications, setClassifications] = useState<DocumentClassifications>({});
    const [classificationStepDone, setClassificationStepDone] = useState(false);
    const [submittedRevision, setSubmittedRevision] = useState<string>();
    const [activeFindingIndex, setActiveFindingIndex] = useState<number | null>(null);
    const [textDraft, setTextDraft] = useState("");
    const [editorVersion, setEditorVersion] = useState(0);
    const [editorSeed, setEditorSeed] = useState<{ documentId: string; revision: string; text: string }>();
    const [historyState, setHistoryState] = useState<ReviewEditorHistoryState>({ canUndo: false, canRedo: false, undoDepth: 0, redoDepth: 0 });
    const [undoStack, setUndoStack] = useState<ReviewUndoEntry[]>([]);
    const [redoStack, setRedoStack] = useState<ReviewUndoEntry[]>([]);
    const undoStackRef = useRef<ReviewUndoEntry[]>([]);
    const redoStackRef = useRef<ReviewUndoEntry[]>([]);
    const lastEditorUndoDepthRef = useRef(0);
    const suppressEditorHistoryPushRef = useRef(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [activeSearchIndex, setActiveSearchIndex] = useState(0);
    const [manualRedactions, setManualRedactions] = useState<ManualRedactionRecord[]>([]);
    const [manualChipOriginals, setManualChipOriginals] = useState<string[]>([]);
    const [popover, setPopover] = useState<FloatingPopoverState | null>(null);
    const [popoverPos, setPopoverPos] = useState<{ top: number; left: number } | null>(null);

    const [busy, setBusy] = useState(false);
    const [scanningTransition, setScanningTransition] = useState(false);
    const [error, setError] = useState(false);
    const [errorMessageKey, setErrorMessageKey] = useState<string>();
    const [newFindingsNotice, setNewFindingsNotice] = useState(false);
    const [documentBusy, setDocumentBusy] = useState(false);
    const [revisionConflict, setRevisionConflict] = useState(false);
    const [conflictedDraft, setConflictedDraft] = useState<string>();
    const [unsavedDeferConfirmOpen, setUnsavedDeferConfirmOpen] = useState(false);
    const [findingAnnouncement, setFindingAnnouncement] = useState("");

    const textRegion = useRef<HTMLDivElement>(null);
    const editorRef = useRef<ReviewTextEditorHandle>(null);
    const popoverRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const [searchFocusRequest, setSearchFocusRequest] = useState(0);
    const findingListRegion = useRef<HTMLDivElement>(null);
    const cancelButton = useRef<HTMLButtonElement>(null);
    const keepReviewingButton = useRef<HTMLButtonElement>(null);
    const hadCancelConfirmation = useRef(false);

    const dirty = Boolean(active) && textDraft !== active!.snapshot.text;
    const hasUnsavedWork = dirty || conflictedDraft !== undefined;
    const findingCharacters = useMemo(() => (active?.snapshot.occurrences.length ? Array.from(active.snapshot.text) : []), [active?.snapshot]);
    const editorSeedForActive =
        active && editorSeed?.documentId === active.snapshot.id && editorSeed.revision === active.snapshot.revision ? editorSeed : undefined;
    const editorUsesSeed = Boolean(active && shouldUseReviewEditorSeed(editorSeedForActive, active.snapshot, textDraft));

    const replaceSourceConfidentiality = Boolean(active?.snapshot.source_confidentiality_level_id) && active?.snapshot.source_confidentiality_usable === false;
    const lockedSource = useMemo(
        () => ({
            confidentiality: Boolean(active?.snapshot.source_confidentiality_level_id) && !replaceSourceConfidentiality,
            personal_data: Boolean(active?.snapshot.source_personal_data_level_id)
        }),
        [active?.snapshot.source_confidentiality_level_id, active?.snapshot.source_personal_data_level_id, replaceSourceConfidentiality]
    );

    const previousReviewRef = useRef<{
        resolve: ReviewTask["resolve"];
        text: string;
        sourceConfidentiality: string | null | undefined;
        sourcePersonalData: string | null | undefined;
        sourceConfidentialityUsable: boolean | undefined;
    } | null>(null);

    useEffect(() => {
        const snapshot = active?.snapshot;
        setActiveFindingIndex(null);
        setTextDraft(snapshot?.text ?? "");
        setActiveOccurrenceIndices(new Set(snapshot ? snapshot.occurrences.map((_, index) => index) : []));
        setPopover(null);
        setSearchQuery("");
        setActiveSearchIndex(0);
        setManualRedactions([]);
        setManualChipOriginals([]);
        undoStackRef.current = [];
        redoStackRef.current = [];
        lastEditorUndoDepthRef.current = 0;
        setUndoStack([]);
        setRedoStack([]);
        setErrorMessageKey(undefined);
        setFindingAnnouncement("");

        const needsReplacement = Boolean(snapshot?.source_confidentiality_level_id) && snapshot?.source_confidentiality_usable === false;
        const previous = previousReviewRef.current;
        const sameTask = Boolean(active) && previous !== null && previous.resolve === active!.resolve;
        const sameReviewContext =
            sameTask &&
            previous!.text === snapshot!.text &&
            previous!.sourceConfidentiality === snapshot!.source_confidentiality_level_id &&
            previous!.sourcePersonalData === snapshot!.source_personal_data_level_id &&
            previous!.sourceConfidentialityUsable === snapshot!.source_confidentiality_usable;

        previousReviewRef.current = active
            ? {
                resolve: active.resolve,
                text: active.snapshot.text,
                sourceConfidentiality: active.snapshot.source_confidentiality_level_id,
                sourcePersonalData: active.snapshot.source_personal_data_level_id,
                sourceConfidentialityUsable: active.snapshot.source_confidentiality_usable
            }
            : null;

        if (!sameTask) {
            setMobilePane("document");
            setClassificationStepDone(false);
            setNewFindingsNotice(false);
        }

        if (!sameReviewContext) {
            const sourceConfId = needsReplacement ? undefined : (snapshot?.source_confidentiality_level_id ?? undefined);
            const sourcePdId = snapshot?.source_personal_data_level_id ?? undefined;
            const sourcePdLevel = sourcePdId ? findClassificationLevel(config, "personal_data", sourcePdId) : undefined;
            setClassifications(current => ({
                source_confidentiality_level_id: sameTask && needsReplacement ? current.source_confidentiality_level_id : sourceConfId,
                // Auto-populate final confidentiality when the source is locked & usable.
                confidentiality_level_id: sourceConfId,
                source_personal_data_level_id: sourcePdId,
                // Preserve any already-chosen final PD within the same review session; preselect when the source is already a supported level.
                personal_data_level_id: sameTask ? current.personal_data_level_id : sourcePdLevel?.supported ? sourcePdLevel.id : undefined
            }));
        }
    }, [active, config]);

    useEffect(() => {
        if (active && editorSeedForActive && textDraft === active.snapshot.text) {
            setEditorSeed(undefined);
            setActiveOccurrenceIndices(new Set(active.snapshot.occurrences.map((_, index) => index)));
        }
    }, [active, editorSeedForActive, textDraft]);

    useEffect(() => {
        if (unsavedDeferConfirmOpen) keepReviewingButton.current?.focus();
        else if (hadCancelConfirmation.current) cancelButton.current?.focus();
        hadCancelConfirmation.current = unsavedDeferConfirmOpen;
    }, [unsavedDeferConfirmOpen]);

    useEffect(() => {
        if (!hasUnsavedWork) return;
        const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = true;
        };
        window.addEventListener("beforeunload", warnBeforeLeaving);
        return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
    }, [hasUnsavedWork]);

    // Position the floating popover relative to the scroll container without shifting layout.
    useLayoutEffect(() => {
        if (!popover || !textRegion.current) {
            setPopoverPos(null);
            return;
        }
        const container = textRegion.current;
        const containerRect = container.getBoundingClientRect();
        const popWidth = popoverRef.current?.offsetWidth ?? 260;
        const popHeight = popoverRef.current?.offsetHeight ?? 44;

        let top = popover.rect.top - containerRect.top + container.scrollTop - popHeight - 8;
        if (top < container.scrollTop + 8) {
            top = popover.rect.bottom - containerRect.top + container.scrollTop + 8;
        }
        let left = popover.rect.left - containerRect.left + popover.rect.width / 2 - popWidth / 2;
        const maxLeft = Math.max(8, container.clientWidth - popWidth - 8);
        left = Math.max(8, Math.min(left, maxLeft));

        setPopoverPos({ top: Math.round(top), left: Math.round(left) });
    }, [popover]);

    // Ctrl+F focuses inline search; Ctrl+Z / Ctrl+Y trigger unified undo/redo; Escape closes floating popover.
    useEffect(() => {
        if (!active) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            const key = event.key.toLowerCase();
            if ((event.ctrlKey || event.metaKey) && key === "f") {
                const searchInput = searchInputRef.current;
                if (!searchInput || searchInput.disabled) return;
                event.preventDefault();
                setMobilePane("document");
                setSearchFocusRequest(request => request + 1);
            } else if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === "z" || key === "y")) {
                const target = event.target as HTMLElement | null;
                if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
                if (target?.closest('[role="textbox"]')) return;
                event.preventDefault();
                if (key === "y" || event.shiftKey) {
                    handleRedoRef.current();
                } else {
                    handleUndoRef.current();
                }
            } else if (event.key === "Escape" && popover) {
                event.stopPropagation();
                setPopover(null);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [active, popover]);

    useEffect(() => {
        if (searchFocusRequest === 0) return;
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
    }, [searchFocusRequest]);

    const scopeGeneration = useRef(0);
    useEffect(() => {
        scopeGeneration.current += 1;
        return () => {
            scopeGeneration.current += 1;
            queue.current.splice(0).forEach(task => {
                if (task.signal && task.abortHandler) task.signal.removeEventListener("abort", task.abortHandler);
                task.resolve(null);
            });
            setActive(undefined);
            setEditorSeed(undefined);
            setUnsavedDeferConfirmOpen(false);
            setBusy(false);
            setScanningTransition(false);
            setConflictedDraft(undefined);
        };
    }, [scope]);

    const reviewDocument = useCallback(async (documentId: string, signal?: AbortSignal): Promise<DocumentMetadata | PendingDocumentReviewReference | null> => {
        const generation = scopeGeneration.current;
        const snapshot = await startDocumentReviewApi(documentId);
        return new Promise(resolve => {
            if (generation !== scopeGeneration.current || signal?.aborted) {
                if (signal?.aborted) {
                    void cancelDocumentReviewApi(documentId)
                        .then(() => onReviewCancelledRef.current?.(documentId))
                        .catch(error => console.error("Failed to cancel document review:", error));
                }
                resolve(null);
                return;
            }
            const task: ReviewTask = { snapshot, resolve, signal };
            if (signal) {
                task.abortHandler = () => {
                    const index = queue.current.indexOf(task);
                    if (index === -1) return;
                    queue.current.splice(index, 1);
                    signal.removeEventListener("abort", task.abortHandler!);
                    if (index === 0) {
                        setActive(queue.current[0]);
                        setUnsavedDeferConfirmOpen(false);
                        setDecisions({});
                        setSubmittedRevision(undefined);
                        setError(false);
                        setErrorMessageKey(undefined);
                        setNewFindingsNotice(false);
                        setDocumentBusy(false);
                        setRevisionConflict(false);
                        setConflictedDraft(undefined);
                        setEditorSeed(undefined);
                        setBusy(false);
                        setScanningTransition(false);
                    }
                    void cancelDocumentReviewApi(documentId)
                        .then(() => onReviewCancelledRef.current?.(documentId))
                        .catch(error => console.error("Failed to cancel document review:", error));
                    resolve(null);
                };
                signal.addEventListener("abort", task.abortHandler, { once: true });
            }
            queue.current.push(task);
            if (queue.current.length === 1) {
                setActive(task);
                setUnsavedDeferConfirmOpen(false);
                setDecisions({});
                setSubmittedRevision(undefined);
                setError(false);
                setErrorMessageKey(undefined);
                setNewFindingsNotice(false);
                setDocumentBusy(false);
                setRevisionConflict(false);
                setConflictedDraft(undefined);
            }
        });
    }, []);

    const finish = useCallback((document: DocumentMetadata | PendingDocumentReviewReference | null) => {
        const current = queue.current.shift();
        if (current?.signal && current.abortHandler) current.signal.removeEventListener("abort", current.abortHandler);
        current?.resolve(document);
        const next = queue.current[0];
        setActive(next);
        setEditorSeed(undefined);
        setUnsavedDeferConfirmOpen(false);
        setDecisions({});
        setSubmittedRevision(undefined);
        setError(false);
        setErrorMessageKey(undefined);
        setNewFindingsNotice(false);
        setBusy(false);
        setScanningTransition(false);
        setDocumentBusy(false);
        setRevisionConflict(false);
        setConflictedDraft(undefined);
        setPopover(null);
    }, []);

    const groupedFindings = useMemo(
        () => (active ? groupFindings(findingCharacters, active.snapshot.occurrences, activeOccurrenceIndices) : []),
        [active, findingCharacters, activeOccurrenceIndices]
    );

    const activeFindingList = useMemo(
        () =>
            active
                ? active.snapshot.occurrences.map((occurrence, index) => ({ occurrence, index })).filter(({ index }) => activeOccurrenceIndices.has(index))
                : [],
        [active, activeOccurrenceIndices]
    );

    const searchMatches = useMemo(() => findTextMatches(textDraft.replace(/\r\n?/g, "\n"), searchQuery), [textDraft, searchQuery]);

    const reviewedCount = useMemo(
        () =>
            active
                ? submittedRevision === active.snapshot.revision && !dirty
                    ? activeFindingList.length
                    : activeFindingList.reduce((count, { index }) => count + (decisions[index] === undefined ? 0 : 1), 0)
                : 0,
        [active, activeFindingList, decisions, dirty, submittedRevision]
    );

    const openFindingCount = Math.max(0, activeFindingList.length - reviewedCount);
    const allDecisionsMade = openFindingCount === 0;

    const autoRedactedPendingCount = useMemo(
        () => activeFindingList.reduce((count, { index }) => count + (decisions[index] === "redact" ? 1 : 0), 0),
        [activeFindingList, decisions]
    );

    const manualRedactedPendingCount = useMemo(() => manualRedactions.reduce((sum, item) => sum + item.count, 0), [manualRedactions]);
    const totalPendingRedactions = autoRedactedPendingCount + manualRedactedPendingCount;

    const syncHistoryStacks = (nextUndo: ReviewUndoEntry[], nextRedo: ReviewUndoEntry[]) => {
        undoStackRef.current = nextUndo;
        redoStackRef.current = nextRedo;
        setUndoStack(nextUndo);
        setRedoStack(nextRedo);
    };

    const applyDecisionsChange = (updater: (current: Record<number, ReviewDecision>) => Record<number, ReviewDecision>) => {
        const next = updater(decisions);
        if (decisionsEqual(decisions, next)) return;
        editorRef.current?.closeHistoryGroup();
        syncHistoryStacks([...undoStackRef.current, { kind: "decisions", prev: decisions, next }], []);
        setDecisions(next);
        setSubmittedRevision(undefined);
        setNewFindingsNotice(false);
    };

    const handleEditorHistoryChange = (next: ReviewEditorHistoryState) => {
        setHistoryState(prev =>
            prev.canUndo === next.canUndo && prev.canRedo === next.canRedo && prev.undoDepth === next.undoDepth && prev.redoDepth === next.redoDepth
                ? prev
                : next
        );
        if (!suppressEditorHistoryPushRef.current && next.undoDepth > lastEditorUndoDepthRef.current) {
            const addedCount = next.undoDepth - lastEditorUndoDepthRef.current;
            const addedEntries: ReviewUndoEntry[] = Array.from({ length: addedCount }, () => ({ kind: "editor" }));
            syncHistoryStacks([...undoStackRef.current, ...addedEntries], []);
        }
        lastEditorUndoDepthRef.current = next.undoDepth;
    };

    const handleUndo = (): boolean => {
        if (busy || undoStackRef.current.length === 0) return false;
        const nextUndo = undoStackRef.current.slice(0, -1);
        const entry = undoStackRef.current[undoStackRef.current.length - 1];
        syncHistoryStacks(nextUndo, [...redoStackRef.current, entry]);
        setPopover(null);
        if (entry.kind === "decisions") {
            setDecisions(entry.prev);
            setSubmittedRevision(undefined);
            setNewFindingsNotice(false);
        } else {
            if (entry.manualRedaction) {
                const targetId = entry.manualRedaction.id;
                setManualRedactions(current => current.filter(item => item.id !== targetId));
            }
            suppressEditorHistoryPushRef.current = true;
            try {
                editorRef.current?.undo();
            } finally {
                suppressEditorHistoryPushRef.current = false;
            }
        }
        return true;
    };

    const handleRedo = (): boolean => {
        if (busy || redoStackRef.current.length === 0) return false;
        const nextRedo = redoStackRef.current.slice(0, -1);
        const entry = redoStackRef.current[redoStackRef.current.length - 1];
        syncHistoryStacks([...undoStackRef.current, entry], nextRedo);
        setPopover(null);
        if (entry.kind === "decisions") {
            setDecisions(entry.next);
            setSubmittedRevision(undefined);
            setNewFindingsNotice(false);
        } else {
            if (entry.manualRedaction) {
                const restored = entry.manualRedaction;
                setManualRedactions(current => (current.some(item => item.id === restored.id) ? current : [...current, restored]));
            }
            suppressEditorHistoryPushRef.current = true;
            try {
                editorRef.current?.redo();
            } finally {
                suppressEditorHistoryPushRef.current = false;
            }
        }
        return true;
    };

    const handleUndoRef = useRef(handleUndo);
    const handleRedoRef = useRef(handleRedo);
    useLayoutEffect(() => {
        handleUndoRef.current = handleUndo;
        handleRedoRef.current = handleRedo;
    });

    const canUndoAny = undoStack.length > 0;
    const canRedoAny = redoStack.length > 0;

    const setDecisionForIndices = (indices: number[], decision: ReviewDecision | undefined) => {
        applyDecisionsChange(current => {
            const next = { ...current };
            for (const index of indices) {
                if (decision === undefined) delete next[index];
                else next[index] = decision;
            }
            return next;
        });
    };

    const redactAllOpen = () => {
        applyDecisionsChange(current => {
            const next = { ...current };
            for (const { index } of activeFindingList) {
                if (next[index] === undefined) next[index] = "redact";
            }
            return next;
        });
        setPopover(null);
    };

    const acceptAllOpen = () => {
        applyDecisionsChange(current => {
            const next = { ...current };
            for (const { index } of activeFindingList) {
                if (next[index] === undefined) next[index] = "accept";
            }
            return next;
        });
        setPopover(null);
    };

    const attachManualRedactionToLatestUndo = (record: ManualRedactionRecord) => {
        const current = undoStackRef.current;
        const last = current[current.length - 1];
        if (last?.kind === "editor") {
            syncHistoryStacks([...current.slice(0, -1), { ...last, manualRedaction: record }], redoStackRef.current);
        }
    };

    const handleRedactSelection = (all: boolean) => {
        if (!popover || popover.kind !== "selection") return;
        const { from, to, text } = popover;
        editorRef.current?.closeHistoryGroup();
        if (all) {
            const count = editorRef.current?.redactAllMatches(text) ?? 0;
            if (count > 0) {
                const record: ManualRedactionRecord = { id: crypto.randomUUID(), originalText: text, count };
                setManualRedactions(current => [...current, record]);
                setManualChipOriginals(current => [...current, ...Array.from({ length: count }, () => text)]);
                attachManualRedactionToLatestUndo(record);
            }
        } else {
            const replaced = editorRef.current?.redactRange(from, to);
            if (replaced) {
                const record: ManualRedactionRecord = { id: crypto.randomUUID(), originalText: replaced, count: 1 };
                setManualRedactions(current => [...current, record]);
                setManualChipOriginals(current => [...current, replaced]);
                attachManualRedactionToLatestUndo(record);
            }
        }
        setPopover(null);
    };

    const handleRedactSearchAll = () => {
        const needle = searchQuery.trim();
        if (!needle) return;
        editorRef.current?.closeHistoryGroup();
        const count = editorRef.current?.redactAllMatches(needle) ?? 0;
        if (count > 0) {
            const record: ManualRedactionRecord = { id: crypto.randomUUID(), originalText: needle, count };
            setManualRedactions(current => [...current, record]);
            setManualChipOriginals(current => [...current, ...Array.from({ length: count }, () => needle)]);
            attachManualRedactionToLatestUndo(record);
            setSearchQuery("");
            setActiveSearchIndex(0);
            setPopover(null);
        }
    };

    const classificationValidationOptions = {
        replaceSourceConfidentiality,
        recordedSourceConfidentialityId: active?.snapshot.source_confidentiality_level_id,
        recordedSourcePersonalData: lockedSource.personal_data
    };

    const hasValidClassifications =
        hasRequiredClassifications(config, classifications, true, classificationValidationOptions) &&
        hasRequiredClassifications(config, classifications, false, classificationValidationOptions);

    const confConfigured = classificationLevels(config, "confidentiality").length > 0;
    const pdConfigured = classificationLevels(config, "personal_data").length > 0;
    const sourcePdLevel = active?.snapshot.source_personal_data_level_id
        ? findClassificationLevel(config, "personal_data", active.snapshot.source_personal_data_level_id)
        : undefined;
    const confMissingSource = Boolean(active) && confConfigured && !active!.snapshot.source_confidentiality_level_id;
    const pdMissingSource = Boolean(active) && pdConfigured && !active!.snapshot.source_personal_data_level_id;
    const needsConfInput = Boolean(active) && (replaceSourceConfidentiality || confMissingSource);
    const requiresFinalPersonalDataInput = Boolean(active) && pdConfigured && !sourcePdLevel?.supported;
    const needsPdInput = pdMissingSource || requiresFinalPersonalDataInput;
    const needsClassificationInput = needsConfInput || needsPdInput;
    const showClassificationDialog = Boolean(active) && needsClassificationInput && !classificationStepDone;

    const classificationDialogDimensions: ClassificationDimension[] = [
        ...(needsConfInput ? (["confidentiality"] as const) : []),
        ...(needsPdInput ? (["personal_data"] as const) : [])
    ];
    const recordedConfLevel =
        replaceSourceConfidentiality && active?.snapshot.source_confidentiality_level_id
            ? findClassificationLevel(config, "confidentiality", active.snapshot.source_confidentiality_level_id)
            : undefined;
    const filterClassificationDialogLevel = (dimension: ClassificationDimension, level: ClassificationLevel) => {
        if (dimension === "confidentiality" && replaceSourceConfidentiality) {
            return !recordedConfLevel || level.value >= recordedConfLevel.value;
        }
        return true;
    };
    const classificationDialogSelection: DocumentClassifications = {
        source_confidentiality_level_id: classifications.source_confidentiality_level_id,
        source_personal_data_level_id:
            requiresFinalPersonalDataInput && !pdMissingSource ? classifications.personal_data_level_id : classifications.source_personal_data_level_id
    };
    const handleClassificationDialogChange = (next: DocumentClassifications) => {
        setClassifications(current => ({
            ...current,
            ...(needsConfInput
                ? {
                    source_confidentiality_level_id: next.source_confidentiality_level_id,
                    confidentiality_level_id: replaceSourceConfidentiality ? undefined : next.source_confidentiality_level_id
                }
                : {}),
            ...(needsPdInput
                ? pdMissingSource
                    ? {
                        source_personal_data_level_id: next.source_personal_data_level_id,
                        personal_data_level_id: next.source_personal_data_level_id
                    }
                    : {
                        personal_data_level_id: next.source_personal_data_level_id
                    }
                : {})
        }));
    };

    const canConfirm = Boolean(active) && allDecisionsMade && !revisionConflict && hasValidClassifications;

    /**
     * Single-click release flow:
     * Automatically saves manual edits / applies finding decisions and rescans in the background,
     * then immediately confirms & releases the document unless brand-new unreviewed findings appear.
     */
    const submitAndConfirm = async () => {
        if (!active || !canConfirm) return;
        const task = active;
        setPopover(null);
        setError(false);
        setErrorMessageKey(undefined);
        setNewFindingsNotice(false);
        setDocumentBusy(false);
        setRevisionConflict(false);

        const currentRedactionChanges = editorRef.current?.getFindingRedactionChanges(decisions) ?? [];
        const hasPendingDecisionEdits = currentRedactionChanges.length > 0;
        const hasUnconfirmedFindings = active.snapshot.occurrences.length > 0 && submittedRevision !== active.snapshot.revision;

        setBusy(true);
        setScanningTransition(dirty || hasUnconfirmedFindings);
        try {
            let snapshotToConfirm = task.snapshot;

            if (dirty) {
                // Combine any pending finding redactions with manual edits while preserving mixed line endings
                const finalText = hasPendingDecisionEdits ? applyReviewTextChanges(textDraft, currentRedactionChanges) : textDraft;
                const next = await saveDocumentReviewTextApi(task.snapshot.id, task.snapshot.revision, finalText);
                if (queue.current[0]?.resolve !== task.resolve) return;

                if (next.occurrences.length === 0) {
                    snapshotToConfirm = next;
                    setActive({ ...task, snapshot: next });
                    setTextDraft(next.text);
                    setActiveOccurrenceIndices(new Set());
                    setDecisions({});
                    setSubmittedRevision(next.revision);
                } else {
                    const preserved = preserveAcceptedDecisionsAfterEdit(task.snapshot, next, decisions);
                    const allRemainingAccepted = next.occurrences.every((_, index) => preserved[index] === "accept");
                    if (!allRemainingAccepted) {
                        // Unexpected new findings surfaced after editing: stay in review and highlight them
                        setActive({ ...task, snapshot: next });
                        setTextDraft(next.text);
                        setActiveOccurrenceIndices(new Set(next.occurrences.map((_, index) => index)));
                        setDecisions(preserved);
                        setSubmittedRevision(undefined);
                        setNewFindingsNotice(true);
                        return;
                    }
                    const acceptPayload: DocumentReviewDecision[] = next.occurrences.map((_, index) => ({
                        occurrence_index: index,
                        decision: "accept"
                    }));
                    const confirmedNext = await submitDocumentReviewDecisionsApi(task.snapshot.id, next.revision, acceptPayload);
                    if (queue.current[0]?.resolve !== task.resolve) return;
                    snapshotToConfirm = confirmedNext;
                    setActive({ ...task, snapshot: confirmedNext });
                    setTextDraft(confirmedNext.text);
                    setActiveOccurrenceIndices(new Set(confirmedNext.occurrences.map((_, index) => index)));
                    setDecisions(preserved);
                    setSubmittedRevision(confirmedNext.revision);
                }
            } else if (hasUnconfirmedFindings) {
                // Pure finding triage without manual edits -> POST /review/decisions
                const reviewDecisions: DocumentReviewDecision[] = task.snapshot.occurrences.map((_, index) => ({
                    occurrence_index: index,
                    decision: decisions[index] ?? "accept"
                }));
                const redactedCount = reviewDecisions.filter(item => item.decision === "redact").length;
                const next = await submitDocumentReviewDecisionsApi(task.snapshot.id, task.snapshot.revision, reviewDecisions);
                if (queue.current[0]?.resolve !== task.resolve) return;

                if (redactedCount === 0 || next.occurrences.length === 0) {
                    snapshotToConfirm = next;
                    setActive({ ...task, snapshot: next });
                    setTextDraft(next.text);
                    setActiveOccurrenceIndices(new Set(next.occurrences.map((_, index) => index)));
                    setDecisions(redactedCount === 0 ? decisions : {});
                    setSubmittedRevision(next.revision);
                } else {
                    const preserved = preserveAcceptedDecisions(task.snapshot, next, decisions);
                    const allRemainingAccepted = next.occurrences.every((_, index) => preserved[index] === "accept");
                    if (!allRemainingAccepted) {
                        setActive({ ...task, snapshot: next });
                        setTextDraft(next.text);
                        setActiveOccurrenceIndices(new Set(next.occurrences.map((_, index) => index)));
                        setDecisions(preserved);
                        setSubmittedRevision(undefined);
                        setNewFindingsNotice(true);
                        return;
                    }
                    const acceptPayload: DocumentReviewDecision[] = next.occurrences.map((_, index) => ({
                        occurrence_index: index,
                        decision: "accept"
                    }));
                    const confirmedNext = await submitDocumentReviewDecisionsApi(task.snapshot.id, next.revision, acceptPayload);
                    if (queue.current[0]?.resolve !== task.resolve) return;
                    snapshotToConfirm = confirmedNext;
                    setActive({ ...task, snapshot: confirmedNext });
                    setTextDraft(confirmedNext.text);
                    setActiveOccurrenceIndices(new Set(confirmedNext.occurrences.map((_, index) => index)));
                    setDecisions(preserved);
                    setSubmittedRevision(confirmedNext.revision);
                }
            }

            const selectedClassifications = Object.fromEntries(
                Object.entries(classifications).filter(
                    ([key, levelId]) => Boolean(levelId) && !(replaceSourceConfidentiality && key === "confidentiality_level_id")
                )
            ) as DocumentClassifications;
            const document = Object.keys(selectedClassifications).length
                ? await confirmDocumentReviewApi(task.snapshot.id, snapshotToConfirm.revision, selectedClassifications)
                : await confirmDocumentReviewApi(task.snapshot.id, snapshotToConfirm.revision);
            if (queue.current[0]?.resolve === task.resolve) finish(document);
        } catch (err) {
            if (queue.current[0]?.resolve === task.resolve) {
                setError(true);
                if (err instanceof ApiError && err.status === 422 && err.reason) {
                    setErrorMessageKey(getClassificationIssueKey(err.reason));
                }
                const isBusy = err instanceof ApiError && err.status === 409 && err.message.startsWith("Document is busy.");
                setDocumentBusy(isBusy);
                setRevisionConflict(err instanceof ApiError && err.status === 409 && err.message.startsWith("The document changed"));
            }
        } finally {
            if (queue.current[0]?.resolve === task.resolve) {
                setBusy(false);
                setScanningTransition(false);
            }
        }
    };

    const reload = async () => {
        if (!active) return;
        const task = active;
        setBusy(true);
        setErrorMessageKey(undefined);
        try {
            const snapshot = await getDocumentReviewApi(task.snapshot.id);
            if (queue.current[0]?.resolve !== task.resolve) return;
            setActive(current => (current?.resolve === task.resolve ? { ...current, snapshot } : current));
            setTextDraft(snapshot.text);
            setActiveOccurrenceIndices(new Set(snapshot.occurrences.map((_, index) => index)));
            setDecisions({});
            setSubmittedRevision(undefined);
            setError(false);
            setNewFindingsNotice(false);
            setDocumentBusy(false);
            setRevisionConflict(false);
        } catch {
            if (queue.current[0]?.resolve === task.resolve) setError(true);
        } finally {
            if (queue.current[0]?.resolve === task.resolve) setBusy(false);
        }
    };

    const reapplyConflictedDraft = () => {
        if (!active || conflictedDraft === undefined) return;
        setEditorSeed({
            documentId: active.snapshot.id,
            revision: active.snapshot.revision,
            text: conflictedDraft
        });
        setEditorVersion(value => value + 1);
        setTextDraft(conflictedDraft);
        setActiveOccurrenceIndices(new Set());
        setConflictedDraft(undefined);
        setError(false);
        setErrorMessageKey(undefined);
        setRevisionConflict(false);
    };

    const deferReview = () => {
        if (!active) return;
        finish({ id: active.snapshot.id, filename: active.snapshot.filename, status: "pending_review" });
    };

    const requestDeferReview = () => {
        if (hasUnsavedWork) {
            setUnsavedDeferConfirmOpen(true);
        } else {
            deferReview();
        }
    };

    const discardUpload = async () => {
        if (!active) return;
        const task = active;
        setBusy(true);
        setError(false);
        setErrorMessageKey(undefined);
        try {
            await cancelDocumentReviewApi(task.snapshot.id);
            onReviewCancelledRef.current?.(task.snapshot.id);
            if (queue.current[0]?.resolve === task.resolve) finish(null);
        } catch {
            if (queue.current[0]?.resolve === task.resolve) {
                setError(true);
                setUnsavedDeferConfirmOpen(false);
            }
        } finally {
            if (queue.current[0]?.resolve === task.resolve) setBusy(false);
        }
    };

    const findingExcerpt = (index: number) => {
        const occurrence = active?.snapshot.occurrences[index];
        if (!active || !occurrence) return "";
        const text = getOccurrenceText(findingCharacters, occurrence);
        return text.length > 160 ? `${text.slice(0, 160)}…` : text;
    };

    const scrollSidebarFindingIntoView = (index: number) => {
        const group = groupedFindings.find(item => item.indices.includes(index));
        const rowIndex = group ? group.indices[0] : index;
        const row = findingListRegion.current?.querySelector<HTMLElement>(`[data-finding-index="${rowIndex}"]`);
        row?.scrollIntoView?.({ block: "nearest", behavior: "auto" });
    };

    const focusFinding = (index: number, openPopover = true) => {
        setActiveFindingIndex(index);
        if (mobilePane === "findings") {
            setMobilePane("document");
        }
        if (active && active.snapshot.occurrences[index]) {
            const category = t(`document_library.guardrails_category_${active.snapshot.occurrences[index].category}`);
            const label = t("document_library.review_occurrence", { number: index + 1, category });
            setFindingAnnouncement(`${label}: ${findingExcerpt(index)}`);
        }
        scrollSidebarFindingIntoView(index);
        window.requestAnimationFrame(() => {
            const rect = editorRef.current?.focusFinding(index);
            if (openPopover && rect && (rect.width > 0 || rect.height > 0)) {
                setPopover({ kind: "finding", indices: [index], rect });
            }
        });
    };

    const stepFinding = (direction: 1 | -1) => {
        if (!active || activeFindingList.length === 0) return;
        const pool = openFindingCount > 0 ? activeFindingList.filter(item => decisions[item.index] === undefined) : activeFindingList;
        if (pool.length === 0) return;
        const currentPos = activeFindingIndex === null ? -1 : pool.findIndex(item => item.index === activeFindingIndex);
        const nextPos = currentPos === -1 ? (direction === 1 ? 0 : pool.length - 1) : (currentPos + direction + pool.length) % pool.length;
        focusFinding(pool[nextPos].index, true);
    };

    const focusNextUnreviewedFinding = () => stepFinding(1);
    const focusPreviousUnreviewedFinding = () => stepFinding(-1);

    const handleFindingClick = ({ indices, rect }: ReviewEditorFindingClick) => {
        const unresolved = indices.filter(index => decisions[index] === undefined);
        const candidates = unresolved.length > 0 ? unresolved : indices;
        const chosen = (activeFindingIndex !== null ? candidates.find(index => index > activeFindingIndex) : undefined) ?? candidates[0];
        if (chosen !== undefined) {
            setActiveFindingIndex(chosen);
            scrollSidebarFindingIntoView(chosen);
        }
        setPopover({ kind: "finding", indices, rect });
    };

    const handleSelectionChange = (selection: ReviewEditorSelection | null) => {
        if (!selection) {
            setPopover(current => (current?.kind === "selection" ? null : current));
            return;
        }
        setPopover({
            kind: "selection",
            from: selection.from,
            to: selection.to,
            text: selection.text,
            matchCount: selection.matchCount,
            rect: selection.rect
        });
    };

    const handleRedactedChipClick = ({ from, to, marker, rect }: ReviewEditorRedactedChipClick) => {
        const originalText = marker === GENERIC_REDACTION_TEXT ? manualChipOriginals.at(-1) : undefined;
        setPopover({ kind: "chip", from, to, marker, originalText, rect });
    };

    const formatRedactionLabel = useCallback(
        (categories: string[]) => {
            const unique = [...new Set(categories.map(category => category.toLowerCase()).filter(Boolean))];
            if (unique.length === 0) return t("document_library.review_redacted_chip");
            const labels = unique.map(category => {
                const key = `document_library.guardrails_category_${category}`;
                const translated = t(key);
                return translated === key ? category : translated;
            });
            return t("document_library.review_redacted_chip_typed", { categories: labels.join(", ") });
        },
        [t]
    );

    const activeIndicesForHighlight = useMemo(() => {
        if (activeFindingIndex === null) return [];
        const group = groupedFindings.find(item => item.indices.includes(activeFindingIndex));
        return group ? group.indices : [activeFindingIndex];
    }, [groupedFindings, activeFindingIndex]);

    const renderAlertStrip = () => {
        if (documentBusy && dirty) {
            return (
                <div className={styles.alertStrip} data-testid="document-review-status">
                    <MessageBar intent="warning" layout="multiline" role="status" aria-live="polite" className={styles.alertMessageBar}>
                        <MessageBarBody>{t("document_library.review_busy_notice")}</MessageBarBody>
                    </MessageBar>
                </div>
            );
        }
        if (revisionConflict) {
            return (
                <div className={styles.alertStrip} data-testid="document-review-status">
                    <MessageBar intent="warning" layout="multiline" role="status" aria-live="polite" className={styles.alertMessageBar}>
                        <MessageBarBody>{t("document_library.review_revision_conflict_notice")}</MessageBarBody>
                        <MessageBarActions>
                            <Button
                                size="small"
                                appearance="secondary"
                                icon={<ArrowSync20Regular />}
                                disabled={busy}
                                onClick={() => {
                                    setConflictedDraft(textDraft);
                                    void reload();
                                }}
                            >
                                {t(busy ? "document_library.review_reloading" : "document_library.review_reload")}
                            </Button>
                        </MessageBarActions>
                    </MessageBar>
                </div>
            );
        }
        if (conflictedDraft !== undefined) {
            return (
                <div className={styles.alertStrip} data-testid="document-review-status">
                    <MessageBar intent="info" layout="multiline" role="status" aria-live="polite" className={styles.alertMessageBar}>
                        <MessageBarBody>{t("document_library.review_conflict_draft_notice")}</MessageBarBody>
                        <MessageBarActions>
                            <Button size="small" appearance="secondary" icon={<ArrowRedo20Regular />} disabled={busy} onClick={reapplyConflictedDraft}>
                                {t("document_library.review_reapply_edits")}
                            </Button>
                        </MessageBarActions>
                    </MessageBar>
                </div>
            );
        }
        if (error) {
            return (
                <div className={styles.alertStrip} data-testid="document-review-status">
                    <MessageBar intent="error" layout="multiline" role="status" aria-live="polite" className={styles.alertMessageBar}>
                        <MessageBarBody>
                            {t(dirty ? "document_library.review_dirty_error" : (errorMessageKey ?? "document_library.review_error"))}
                        </MessageBarBody>
                        {!dirty && (
                            <MessageBarActions>
                                <Button size="small" appearance="secondary" icon={<ArrowSync20Regular />} disabled={busy} onClick={() => void reload()}>
                                    {t(busy ? "document_library.review_reloading" : "document_library.review_reload")}
                                </Button>
                            </MessageBarActions>
                        )}
                    </MessageBar>
                </div>
            );
        }
        if (newFindingsNotice) {
            return (
                <div className={styles.alertStrip} data-testid="document-review-status">
                    <MessageBar intent="warning" layout="multiline" role="status" aria-live="polite" className={styles.alertMessageBar}>
                        <MessageBarBody>{t("document_library.review_new_findings_notice")}</MessageBarBody>
                    </MessageBar>
                </div>
            );
        }
        return null;
    };

    const renderFloatingPopover = () => {
        if (!popover || !active) return null;

        let body = null;
        if (popover.kind === "finding") {
            const primaryIdx = popover.indices[0];
            const occurrence = active.snapshot.occurrences[primaryIdx];
            if (!occurrence) return null;
            const value = getOccurrenceText(findingCharacters, occurrence);
            const categoryLabel = t(`document_library.guardrails_category_${occurrence.category}`);
            const isRedacted = popover.indices.some(index => decisions[index] === "redact");
            const isAccepted = !isRedacted && popover.indices.every(index => decisions[index] === "accept");
            const matchingGroup = groupedFindings.find(group => group.indices.includes(primaryIdx));
            const duplicateCount = matchingGroup?.indices.length ?? 1;

            body = isRedacted ? (
                <>
                    <Caption1 className={styles.mutedText}>{t("document_library.review_original_label")}</Caption1>
                    <code className={styles.popoverOriginal} title={value}>
                        {value}
                    </code>
                    <div className={styles.popoverActions}>
                        <Button
                            size="small"
                            appearance="subtle"
                            onClick={() => {
                                setDecisionForIndices(popover.indices, undefined);
                                setPopover(null);
                            }}
                        >
                            {t("document_library.review_restore")}
                        </Button>
                        <Button
                            size="small"
                            appearance="subtle"
                            onClick={() => {
                                setDecisionForIndices(popover.indices, "accept");
                                setPopover(null);
                            }}
                        >
                            {t("document_library.review_accept_short")}
                        </Button>
                    </div>
                </>
            ) : (
                <>
                    <Caption1 className={styles.popoverCategory}>{categoryLabel}</Caption1>
                    <div className={styles.popoverActions}>
                        <Button
                            size="small"
                            appearance="primary"
                            onClick={() => {
                                setDecisionForIndices(popover.indices, "redact");
                                setPopover(null);
                            }}
                        >
                            {t("document_library.review_redact_short")}
                        </Button>
                        {duplicateCount > 1 && matchingGroup && (
                            <Button
                                size="small"
                                appearance="subtle"
                                onClick={() => {
                                    setDecisionForIndices(matchingGroup.indices, "redact");
                                    setPopover(null);
                                }}
                            >
                                {t("document_library.review_redact_same", { count: duplicateCount })}
                            </Button>
                        )}
                        <Button
                            size="small"
                            appearance={isAccepted ? "secondary" : "subtle"}
                            onClick={() => {
                                setDecisionForIndices(popover.indices, "accept");
                                setPopover(null);
                            }}
                        >
                            {t("document_library.review_accept_short")}
                        </Button>
                    </div>
                </>
            );
        } else if (popover.kind === "selection") {
            body = (
                <div className={styles.popoverActions}>
                    <Button size="small" appearance="primary" onClick={() => handleRedactSelection(false)}>
                        {t("document_library.review_redact_short")}
                    </Button>
                    {popover.matchCount > 1 && (
                        <Button size="small" appearance="subtle" onClick={() => handleRedactSelection(true)}>
                            {t("document_library.review_selection_redact_all", { count: popover.matchCount })}
                        </Button>
                    )}
                </div>
            );
        } else if (popover.kind === "chip") {
            body = (
                <>
                    <Caption1 className={styles.mutedText}>{t("document_library.review_redacted_label")}</Caption1>
                    <code className={styles.popoverOriginal} title={popover.originalText ?? popover.marker}>
                        {popover.originalText ?? popover.marker}
                    </code>
                    {popover.originalText && (
                        <Button
                            size="small"
                            appearance="subtle"
                            onClick={() => {
                                editorRef.current?.replaceRange(popover.from, popover.to, popover.originalText!);
                                setPopover(null);
                            }}
                        >
                            {t("document_library.review_undo")}
                        </Button>
                    )}
                </>
            );
        }

        if (!body) return null;

        return (
            <div
                ref={popoverRef}
                className={styles.floatingPopover}
                role="toolbar"
                aria-label={t("document_library.review_step_review")}
                style={popoverPos ? { top: popoverPos.top, left: popoverPos.left } : { visibility: "hidden", top: 0, left: 0 }}
            >
                {body}
            </div>
        );
    };

    const dialog =
        active &&
        (showClassificationDialog ? (
            <DocumentUploadDialog
                filename={active.snapshot.filename}
                step={1}
                total={1}
                phase={busy ? "uploading" : error ? "error" : "classify"}
                selection={classificationDialogSelection}
                errorMessage={error ? t(errorMessageKey ?? "document_library.review_error") : undefined}
                dimensions={classificationDialogDimensions}
                levelFilter={filterClassificationDialogLevel}
                disallowUnsupported
                classifyTitle={
                    replaceSourceConfidentiality && classificationDialogDimensions.length === 1
                        ? t("document_library.source_confidentiality_replace")
                        : undefined
                }
                classifyHint={replaceSourceConfidentiality ? t("document_library.source_confidentiality_replace_hint") : undefined}
                primaryActionLabel={t(active.snapshot.occurrences.length > 0 ? "document_library.review_and_edit" : "document_library.review_confirm")}
                cancelActionLabel={t("common.cancel")}
                onSelectionChange={handleClassificationDialogChange}
                onUpload={() => {
                    if (active.snapshot.occurrences.length > 0) {
                        setClassificationStepDone(true);
                    } else {
                        void submitAndConfirm();
                    }
                }}
                onRetry={() => {
                    setError(false);
                    setErrorMessageKey(undefined);
                    void submitAndConfirm();
                }}
                onChangeClassification={
                    errorMessageKey
                        ? () => {
                            setError(false);
                            setErrorMessageKey(undefined);
                        }
                        : undefined
                }
                onSkip={deferReview}
                onCancel={deferReview}
            />
        ) : (
            <ReviewNavigationGuard when={hasUnsavedWork}>
                {blocker => (
                    <Dialog
                        open
                        modalType="modal"
                        onOpenChange={(event, data) => {
                            if (!data.open) {
                                event.preventDefault();
                                if (busy) return;
                                if (popover) {
                                    setPopover(null);
                                    return;
                                }
                                if (unsavedDeferConfirmOpen) {
                                    setUnsavedDeferConfirmOpen(false);
                                    return;
                                }
                                if (blocker?.state === "blocked") {
                                    blocker.reset();
                                }
                            }
                        }}
                    >
                        <DialogSurface
                            className={dialogStyles.surface}
                            backdrop={{ id: "document-review-backdrop" }}
                            aria-label={t("document_library.review_title", { name: active.snapshot.filename })}
                        >
                            <DialogBody className={dialogStyles.body}>
                                {/* Compact Workspace Header */}
                                <header className={styles.header}>
                                    <div className={styles.headerIdentity}>
                                        <span className={styles.headerIcon} aria-hidden="true">
                                            <DocumentTypeIcon filename={active.snapshot.filename} size={20} />
                                        </span>
                                        <div className={styles.headerCopy}>
                                            <Subtitle2 as="h2" className={styles.headerTitle} title={active.snapshot.filename}>
                                                {active.snapshot.filename}
                                            </Subtitle2>
                                            <Caption1 className={styles.headerMeta}>
                                                {t(
                                                    dirty || active.snapshot.edited
                                                        ? "document_library.review_subtitle_chars_edited"
                                                        : "document_library.review_subtitle_chars",
                                                    {
                                                        count: textDraft.length.toLocaleString()
                                                    }
                                                )}
                                            </Caption1>
                                        </div>
                                    </div>

                                    <Button
                                        className={styles.headerClose}
                                        appearance="subtle"
                                        icon={<Dismiss20Regular />}
                                        aria-label={t("document_library.review_close")}
                                        disabled={busy}
                                        onClick={requestDeferReview}
                                    />
                                </header>

                                <DialogContent className={dialogStyles.content}>
                                    <span className={styles.screenReaderOnly} role="status" aria-atomic="true">
                                        {findingAnnouncement}
                                    </span>

                                    {renderAlertStrip()}

                                    {/* Mobile Pane Switcher */}
                                    <div className={styles.mobileTabsBar}>
                                        <TabList
                                            size="small"
                                            selectedValue={mobilePane}
                                            onTabSelect={(_, data) => {
                                                setMobilePane(data.value as MobilePane);
                                                setPopover(null);
                                            }}
                                        >
                                            <Tab value="document">{t("document_library.review_tab_document")}</Tab>
                                            <Tab value="findings">
                                                {t("document_library.review_tab_findings", {
                                                    count: activeFindingList.length + manualRedactedPendingCount
                                                })}
                                            </Tab>
                                        </TabList>
                                    </div>

                                    <div className={styles.workspace}>
                                        {/* Left: Calm Directly-Editable Document Pane */}
                                        <div className={mergeClasses(styles.documentPane, mobilePane !== "document" && styles.paneHiddenMobile)}>
                                            <div className={styles.editorToolbar}>
                                                <div className={styles.searchCluster}>
                                                    <div className={styles.searchInputWrap}>
                                                        <SearchBox
                                                            ref={searchInputRef}
                                                            size="medium"
                                                            appearance="filled-lighter"
                                                            className={mergeClasses(styles.searchInput, dialogStyles.toolbarSearch)}
                                                            dismiss={{ "aria-label": t("document_library.review_search_clear") }}
                                                            placeholder={t("document_library.review_search_placeholder")}
                                                            aria-label={t("document_library.review_search_placeholder")}
                                                            value={searchQuery}
                                                            disabled={busy}
                                                            onChange={(_, data) => {
                                                                setSearchQuery(data.value);
                                                                setActiveSearchIndex(0);
                                                                setPopover(null);
                                                            }}
                                                            onKeyDown={event => {
                                                                if (event.key === "Enter" && searchMatches.length > 0) {
                                                                    event.preventDefault();
                                                                    const nextIndex = (activeSearchIndex + 1) % searchMatches.length;
                                                                    setActiveSearchIndex(nextIndex);
                                                                    editorRef.current?.focusSearchMatch(nextIndex);
                                                                }
                                                            }}
                                                        />
                                                    </div>
                                                    {searchQuery.trim() && (
                                                        <div className={styles.searchMeta}>
                                                            <Caption1 className={styles.searchCount}>
                                                                {t("document_library.review_search_matches", { count: searchMatches.length })}
                                                            </Caption1>
                                                            {searchMatches.length > 0 && (
                                                                <Button size="small" appearance="primary" disabled={busy} onClick={handleRedactSearchAll}>
                                                                    {searchMatches.length === 1
                                                                        ? t("document_library.review_search_redact_one")
                                                                        : t("document_library.review_search_redact_all", { count: searchMatches.length })}
                                                                </Button>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>

                                                <div className={styles.toolbarRight}>
                                                    {totalPendingRedactions > 0 && (
                                                        <Caption1 className={styles.toolbarRedactedCount}>
                                                            {t("document_library.review_redacted_counter", { count: totalPendingRedactions })}
                                                        </Caption1>
                                                    )}
                                                    <Tooltip content={t("document_library.review_undo")} relationship="label">
                                                        <Button
                                                            size="small"
                                                            appearance="subtle"
                                                            icon={<ArrowUndo20Regular />}
                                                            disabled={busy || !canUndoAny}
                                                            onClick={() => handleUndo()}
                                                        />
                                                    </Tooltip>
                                                    <Tooltip content={t("document_library.review_redo")} relationship="label">
                                                        <Button
                                                            size="small"
                                                            appearance="subtle"
                                                            icon={<ArrowRedo20Regular />}
                                                            disabled={busy || !canRedoAny}
                                                            onClick={() => handleRedo()}
                                                        />
                                                    </Tooltip>
                                                </div>
                                            </div>

                                            <div
                                                className={styles.textRegion}
                                                ref={textRegion}
                                                role="region"
                                                aria-label={t("document_library.review_text_label")}
                                                onScroll={() => {
                                                    if (popover) setPopover(null);
                                                }}
                                                onClick={event => {
                                                    if (
                                                        popover &&
                                                        event.target instanceof Node &&
                                                        !popoverRef.current?.contains(event.target) &&
                                                        !(
                                                            event.target instanceof Element &&
                                                            event.target.closest("[data-occurrence-indices],[data-redacted-chip]")
                                                        )
                                                    ) {
                                                        const sel = window.getSelection();
                                                        if (!sel || sel.isCollapsed) setPopover(null);
                                                    }
                                                }}
                                            >
                                                {renderFloatingPopover()}
                                                <div className={styles.documentSheet}>
                                                    <ReviewTextEditor
                                                        ref={editorRef}
                                                        key={`${active.snapshot.id}:${active.snapshot.revision}:${editorVersion}:${editorUsesSeed}`}
                                                        text={editorUsesSeed ? editorSeedForActive!.text : active.snapshot.text}
                                                        occurrences={editorUsesSeed ? [] : active.snapshot.occurrences}
                                                        decisions={decisions}
                                                        activeFindingIndices={activeIndicesForHighlight}
                                                        searchQuery={searchQuery}
                                                        activeSearchIndex={activeSearchIndex}
                                                        formatRedactionLabel={formatRedactionLabel}
                                                        label={t("document_library.review_edit_text_label")}
                                                        disabled={busy || unsavedDeferConfirmOpen || blocker?.state === "blocked"}
                                                        onHistoryChange={handleEditorHistoryChange}
                                                        onUndoRequest={() => handleUndoRef.current()}
                                                        onRedoRequest={() => handleRedoRef.current()}
                                                        onFindingClick={handleFindingClick}
                                                        onSelectionChange={handleSelectionChange}
                                                        onRedactedChipClick={handleRedactedChipClick}
                                                        onChange={(changes, nextActiveIndices) => {
                                                            setTextDraft(current => applyReviewTextChanges(current, changes, active.snapshot.text));
                                                            setActiveOccurrenceIndices(nextActiveIndices);
                                                            setSubmittedRevision(undefined);
                                                            setNewFindingsNotice(false);
                                                            setFindingAnnouncement("");
                                                        }}
                                                    />
                                                </div>
                                            </div>
                                        </div>

                                        {/* Right: Calm Grouped Findings Sidebar */}
                                        <aside
                                            className={mergeClasses(styles.findingsPane, mobilePane !== "findings" && styles.paneHiddenMobile)}
                                            aria-labelledby="document-review-findings-title"
                                        >
                                            <div className={styles.findingsHeader}>
                                                <div className={styles.findingsHeaderTop}>
                                                    <div className={styles.findingsTitleRow}>
                                                        <Subtitle2 as="h3" id="document-review-findings-title">
                                                            {t("document_library.review_findings", { count: activeFindingList.length })}
                                                        </Subtitle2>
                                                        {activeFindingList.length > 0 && (
                                                            <div className={styles.findingsNavGroup}>
                                                                <Tooltip content={t("document_library.review_previous_unreviewed")} relationship="label">
                                                                    <Button
                                                                        size="small"
                                                                        appearance="subtle"
                                                                        icon={<ArrowUp16Regular />}
                                                                        disabled={busy}
                                                                        onClick={focusPreviousUnreviewedFinding}
                                                                    />
                                                                </Tooltip>
                                                                <Tooltip content={t("document_library.review_next_unreviewed")} relationship="label">
                                                                    <Button
                                                                        size="small"
                                                                        appearance="subtle"
                                                                        icon={<ArrowDown16Regular />}
                                                                        disabled={busy}
                                                                        onClick={focusNextUnreviewedFinding}
                                                                    />
                                                                </Tooltip>
                                                            </div>
                                                        )}
                                                    </div>
                                                    <div
                                                        className={mergeClasses(
                                                            styles.findingsSubtitle,
                                                            activeFindingList.length > 0 && openFindingCount === 0 && styles.findingsDoneRow
                                                        )}
                                                        aria-live="polite"
                                                        aria-atomic="true"
                                                    >
                                                        {activeFindingList.length > 0 && openFindingCount === 0 && (
                                                            <CheckmarkCircle16Regular className={styles.findingsDoneIcon} aria-hidden="true" />
                                                        )}
                                                        <Caption1>
                                                            {activeFindingList.length > 0
                                                                ? t("document_library.review_findings_progress", {
                                                                    reviewed: reviewedCount,
                                                                    count: activeFindingList.length
                                                                })
                                                                : t("document_library.review_no_findings")}
                                                        </Caption1>
                                                    </div>
                                                </div>

                                                {activeFindingList.length > 0 && (
                                                    <>
                                                        <ProgressBar
                                                            value={activeFindingList.length > 0 ? reviewedCount / activeFindingList.length : 1}
                                                            thickness="medium"
                                                            color={openFindingCount === 0 ? "success" : "brand"}
                                                            aria-hidden="true"
                                                        />
                                                        {openFindingCount > 0 && (
                                                            <div className={styles.bulkRow}>
                                                                <div className={styles.segmentedControl} role="group">
                                                                    <button
                                                                        type="button"
                                                                        className={styles.segmentButton}
                                                                        disabled={busy}
                                                                        onClick={redactAllOpen}
                                                                    >
                                                                        {t("document_library.review_redact_all_open")}
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className={styles.segmentButton}
                                                                        disabled={busy}
                                                                        onClick={acceptAllOpen}
                                                                    >
                                                                        {t("document_library.review_accept_all_open")}
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        )}
                                                    </>
                                                )}
                                            </div>

                                            <div className={styles.findingList} ref={findingListRegion}>
                                                {groupedFindings.length === 0 ? (
                                                    <div className={styles.cleanSidebarState}>
                                                        <div className={styles.cleanSidebarHeadline}>
                                                            <CheckmarkCircle20Regular className={styles.cleanSidebarIcon} aria-hidden="true" />
                                                            <Caption1Strong>{t("document_library.review_no_findings")}</Caption1Strong>
                                                        </div>
                                                        <Caption1 className={styles.mutedText}>{t("document_library.review_clean_guidance")}</Caption1>
                                                    </div>
                                                ) : (
                                                    groupedFindings.map(group => {
                                                        const categoryLabel = t(`document_library.guardrails_category_${group.category}`);
                                                        const allRedacted = group.indices.every(index => decisions[index] === "redact");
                                                        const allAccepted = group.indices.every(index => decisions[index] === "accept");
                                                        const isMixed =
                                                            !allRedacted && !allAccepted && group.indices.some(index => decisions[index] !== undefined);
                                                        const isActive = activeFindingIndex !== null && group.indices.includes(activeFindingIndex);
                                                        const firstIdx = group.indices[0];

                                                        return (
                                                            <div
                                                                key={group.key}
                                                                className={mergeClasses(styles.findingGroupRow, isActive && styles.findingGroupRowActive)}
                                                                data-finding-index={firstIdx}
                                                            >
                                                                <div className={styles.findingGroupHeader}>
                                                                    <button
                                                                        type="button"
                                                                        className={styles.findingLocationButton}
                                                                        aria-current={isActive ? "location" : undefined}
                                                                        onClick={() => focusFinding(firstIdx, true)}
                                                                    >
                                                                        <span
                                                                            className={mergeClasses(
                                                                                styles.findingValue,
                                                                                allRedacted && styles.findingValueRedacted
                                                                            )}
                                                                            title={group.value}
                                                                        >
                                                                            {group.value}
                                                                        </span>
                                                                        <Caption1 className={styles.findingCategory}>
                                                                            {categoryLabel}
                                                                            {isMixed ? ` · ${t("document_library.review_mixed_decision")}` : ""}
                                                                        </Caption1>
                                                                    </button>
                                                                    {group.indices.length > 1 && (
                                                                        <Badge
                                                                            size="small"
                                                                            shape="rounded"
                                                                            appearance="tint"
                                                                            className={dialogStyles.sidebarCountBadge}
                                                                        >
                                                                            {group.indices.length}×
                                                                        </Badge>
                                                                    )}
                                                                </div>

                                                                <div
                                                                    className={styles.segmentedControl}
                                                                    role="group"
                                                                    aria-label={t("document_library.review_decision_label", {
                                                                        number: firstIdx + 1,
                                                                        category: categoryLabel
                                                                    })}
                                                                >
                                                                    <button
                                                                        type="button"
                                                                        className={mergeClasses(
                                                                            styles.segmentButton,
                                                                            allRedacted && styles.segmentButtonRedactActive
                                                                        )}
                                                                        aria-pressed={allRedacted}
                                                                        disabled={busy}
                                                                        onClick={() => setDecisionForIndices(group.indices, "redact")}
                                                                    >
                                                                        {allRedacted && <Checkmark12Regular aria-hidden="true" />}
                                                                        {t("document_library.review_redact_short")}
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className={mergeClasses(
                                                                            styles.segmentButton,
                                                                            allAccepted && styles.segmentButtonAcceptActive
                                                                        )}
                                                                        aria-pressed={allAccepted}
                                                                        disabled={busy}
                                                                        onClick={() => setDecisionForIndices(group.indices, "accept")}
                                                                    >
                                                                        {allAccepted && <Checkmark12Regular aria-hidden="true" />}
                                                                        {t("document_library.review_accept_short")}
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        );
                                                    })
                                                )}

                                                {manualRedactions.length > 0 && (
                                                    <div className={styles.manualListSection}>
                                                        <Caption1Strong>
                                                            {t("document_library.review_manual_section", { count: manualRedactedPendingCount })}
                                                        </Caption1Strong>
                                                        {manualRedactions.map(item => (
                                                            <div key={item.id} className={styles.manualChipRow}>
                                                                <Caption1 className={styles.manualChipText} title={item.originalText}>
                                                                    {item.originalText}
                                                                    {item.count > 1 ? ` (${item.count}×)` : ""}
                                                                </Caption1>
                                                                <Button
                                                                    size="small"
                                                                    appearance="subtle"
                                                                    disabled={busy || !historyState.canUndo}
                                                                    onClick={() => {
                                                                        const top = undoStackRef.current[undoStackRef.current.length - 1];
                                                                        if (top?.kind === "editor" && top.manualRedaction?.id === item.id) {
                                                                            handleUndo();
                                                                            return;
                                                                        }
                                                                        suppressEditorHistoryPushRef.current = true;
                                                                        try {
                                                                            editorRef.current?.undo();
                                                                        } finally {
                                                                            suppressEditorHistoryPushRef.current = false;
                                                                        }
                                                                        const lastEditorIdx = undoStackRef.current.findLastIndex(
                                                                            entry => entry.kind === "editor"
                                                                        );
                                                                        if (lastEditorIdx !== -1) {
                                                                            const nextUndo = [
                                                                                ...undoStackRef.current.slice(0, lastEditorIdx),
                                                                                ...undoStackRef.current.slice(lastEditorIdx + 1)
                                                                            ];
                                                                            syncHistoryStacks(nextUndo, []);
                                                                        }
                                                                        setManualRedactions(current => current.filter(entry => entry.id !== item.id));
                                                                    }}
                                                                >
                                                                    {t("document_library.review_undo")}
                                                                </Button>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>

                                            <div className={styles.sidebarGuidance}>
                                                <Caption1>{t("document_library.review_sidebar_guidance")}</Caption1>
                                            </div>
                                        </aside>
                                    </div>

                                    {scanningTransition && (
                                        <div className={styles.scanningOverlay} role="status" aria-live="polite">
                                            <div className={styles.scanningCard}>
                                                <EdelweissSpinner size="tiny" label={t("document_library.review_checking_changes")} labelPosition="after" />
                                            </div>
                                        </div>
                                    )}
                                </DialogContent>

                                {/* Navigation / Close Confirmation Bar */}
                                {blocker?.state === "blocked" ? (
                                    <div className={styles.confirmBar} role="status" aria-live="polite" data-testid="document-review-status">
                                        <Caption1>
                                            <strong>{t("document_library.review_leave_title")}</strong> {t("document_library.review_unsaved_warning")}
                                        </Caption1>
                                        <div className={styles.confirmBarActions}>
                                            <Button
                                                autoFocus
                                                size="small"
                                                appearance="secondary"
                                                icon={<ArrowLeft20Regular />}
                                                disabled={busy}
                                                onClick={() => {
                                                    blocker.reset();
                                                    textRegion.current?.focus();
                                                }}
                                            >
                                                {t("document_library.review_keep_reviewing")}
                                            </Button>
                                            <Button
                                                size="small"
                                                appearance="secondary"
                                                tone="danger"
                                                icon={<Dismiss20Regular />}
                                                disabled={busy}
                                                onClick={() => blocker.proceed()}
                                            >
                                                {t("document_library.review_leave_confirm")}
                                            </Button>
                                        </div>
                                    </div>
                                ) : unsavedDeferConfirmOpen ? (
                                    <div className={styles.confirmBar} role="status" aria-live="polite" data-testid="document-review-status">
                                        <Caption1>
                                            {t("document_library.review_later_confirmation_message")} {t("document_library.review_unsaved_warning")}
                                        </Caption1>
                                        <div className={styles.confirmBarActions}>
                                            <Button
                                                ref={keepReviewingButton}
                                                size="small"
                                                appearance="secondary"
                                                disabled={busy}
                                                onClick={() => setUnsavedDeferConfirmOpen(false)}
                                            >
                                                {t("document_library.review_keep_reviewing")}
                                            </Button>
                                            <Button
                                                size="small"
                                                appearance="primary"
                                                disabled={busy}
                                                onClick={() => {
                                                    setUnsavedDeferConfirmOpen(false);
                                                    deferReview();
                                                }}
                                            >
                                                {t("document_library.review_later_confirm")}
                                            </Button>
                                        </div>
                                    </div>
                                ) : (
                                    <footer className={styles.footer} data-testid="document-review-actions">
                                        <div className={styles.footerLeft}>
                                            <Button ref={cancelButton} size="medium" appearance="subtle" disabled={busy} onClick={requestDeferReview}>
                                                {t("document_library.review_later")}
                                            </Button>
                                            <Button
                                                size="medium"
                                                appearance="subtle"
                                                className={dialogStyles.dangerGhost}
                                                disabled={busy}
                                                onClick={() => void discardUpload()}
                                            >
                                                {t("document_library.review_discard_upload")}
                                            </Button>
                                        </div>

                                        <div className={styles.footerRight}>
                                            {openFindingCount > 0 && (
                                                <Caption1 className={styles.footerHint}>
                                                    {t("document_library.review_open_remaining", { count: openFindingCount })}
                                                </Caption1>
                                            )}

                                            <Button
                                                size="medium"
                                                appearance="primary"
                                                icon={<Checkmark20Regular />}
                                                disabled={busy || !canConfirm}
                                                onClick={() => void submitAndConfirm()}
                                            >
                                                {t("document_library.review_confirm")}
                                            </Button>
                                        </div>
                                    </footer>
                                )}
                            </DialogBody>
                        </DialogSurface>
                    </Dialog>
                )}
            </ReviewNavigationGuard>
        ));

    return { reviewDocument, dialog, isOpen: Boolean(active) };
}
