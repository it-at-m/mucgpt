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
import { CloseConfirmationDialog } from "../AssistantDialogs/shared/CloseConfirmationDialog";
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
    type ReviewEditorRedactedChipClick,
    type ReviewEditorRedaction,
    type ReviewEditorSearchMatchHover,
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

type ReviewUndoEntry = { kind: "editor" } | { kind: "decisions"; prev: Record<number, ReviewDecision>; next: Record<number, ReviewDecision> };

function resolveReviewClassifications(
    config: ReturnType<typeof useConfigContext>,
    snapshot: DocumentReviewSnapshot | undefined,
    current: DocumentClassifications,
    sameTask: boolean
): { next: DocumentClassifications; valid: boolean } {
    const needsReplacement = Boolean(snapshot?.source_confidentiality_level_id) && snapshot?.source_confidentiality_usable === false;
    const serverSourceConfId = needsReplacement ? undefined : (snapshot?.source_confidentiality_level_id ?? undefined);
    const recordedConf =
        needsReplacement && snapshot?.source_confidentiality_level_id
            ? findClassificationLevel(config, "confidentiality", snapshot.source_confidentiality_level_id)
            : undefined;
    const localConf =
        sameTask && !serverSourceConfId && current.source_confidentiality_level_id
            ? findClassificationLevel(config, "confidentiality", current.source_confidentiality_level_id)
            : undefined;
    const localConfValid = Boolean(localConf?.supported) && (!needsReplacement || !recordedConf || localConf!.value >= recordedConf.value);
    const sourceConfId = serverSourceConfId ?? (localConfValid ? localConf!.id : undefined);

    const serverSourcePdId = snapshot?.source_personal_data_level_id ?? undefined;
    const localSourcePd =
        sameTask && !serverSourcePdId && current.source_personal_data_level_id
            ? findClassificationLevel(config, "personal_data", current.source_personal_data_level_id)
            : undefined;
    const sourcePdId = serverSourcePdId ?? (localSourcePd?.supported ? localSourcePd.id : undefined);
    const sourcePdLevel = sourcePdId ? findClassificationLevel(config, "personal_data", sourcePdId) : undefined;
    const localFinalPd =
        sameTask && current.personal_data_level_id ? findClassificationLevel(config, "personal_data", current.personal_data_level_id) : undefined;
    const finalPdId = localFinalPd?.supported ? localFinalPd.id : sourcePdLevel?.supported ? sourcePdLevel.id : undefined;

    const next: DocumentClassifications = {
        source_confidentiality_level_id: sourceConfId,
        confidentiality_level_id: needsReplacement ? undefined : sourceConfId,
        source_personal_data_level_id: sourcePdId,
        personal_data_level_id: finalPdId
    };

    if (!snapshot) return { next, valid: true };
    const options = {
        replaceSourceConfidentiality: needsReplacement,
        recordedSourceConfidentialityId: snapshot.source_confidentiality_level_id,
        recordedSourcePersonalData: Boolean(snapshot.source_personal_data_level_id)
    };
    const valid = hasRequiredClassifications(config, next, true, options) && hasRequiredClassifications(config, next, false, options);
    return { next, valid };
}

const decisionsEqual = (left: Record<number, ReviewDecision>, right: Record<number, ReviewDecision>) => {
    const leftKeys = Object.keys(left);
    if (leftKeys.length !== Object.keys(right).length) return false;
    return leftKeys.every(key => left[Number(key)] === right[Number(key)]);
};

type FloatingPopoverState =
    | { kind: "finding"; indices: number[]; rect: DOMRect }
    | { kind: "selection"; from: number; to: number; text: string; matchCount: number; rect: DOMRect }
    | { kind: "searchMatch"; index: number; from: number; to: number; text: string; matchCount: number; rect: DOMRect }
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
    // Segments sit on a NeutralBackground3 track, where Fluent's subtle hover colour would be invisible.
    segmentButton: {
        minWidth: 0,
        color: tokens.colorNeutralForeground2,
        fontWeight: tokens.fontWeightMedium,
        ":hover": {
            color: tokens.colorNeutralForeground1,
            backgroundColor: tokens.colorNeutralBackground1
        },
        ":hover:active": {
            color: tokens.colorNeutralForeground1,
            backgroundColor: tokens.colorNeutralBackground1Pressed
        }
    },
    segmentRedactActive: {
        color: tokens.colorBrandForeground1,
        backgroundColor: tokens.colorBrandBackground2,
        fontWeight: tokens.fontWeightSemibold,
        ":hover": {
            color: tokens.colorBrandForeground1,
            backgroundColor: tokens.colorBrandBackground2Hover
        },
        ":hover:active": {
            color: tokens.colorBrandForeground1,
            backgroundColor: tokens.colorBrandBackground2Pressed
        }
    },
    segmentAcceptActive: {
        color: tokens.colorStatusSuccessForeground1,
        backgroundColor: tokens.colorStatusSuccessBackground1,
        fontWeight: tokens.fontWeightSemibold,
        ":hover": {
            color: tokens.colorStatusSuccessForeground1,
            backgroundColor: tokens.colorStatusSuccessBackground2
        },
        ":hover:active": {
            color: tokens.colorStatusSuccessForeground1,
            backgroundColor: tokens.colorStatusSuccessBackground2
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
    const classificationsRef = useRef<DocumentClassifications>({});
    useLayoutEffect(() => {
        classificationsRef.current = classifications;
    }, [classifications]);
    const [classificationStepDone, setClassificationStepDone] = useState(false);
    const [submittedRevision, setSubmittedRevision] = useState<string>();
    const [activeFindingIndex, setActiveFindingIndex] = useState<number | null>(null);
    const [textDraft, setTextDraft] = useState("");
    const [editorVersion, setEditorVersion] = useState(0);
    const [editorSeed, setEditorSeed] = useState<{ documentId: string; revision: string; text: string }>();
    const [undoStack, setUndoStack] = useState<ReviewUndoEntry[]>([]);
    const [redoStack, setRedoStack] = useState<ReviewUndoEntry[]>([]);
    const undoStackRef = useRef<ReviewUndoEntry[]>([]);
    const redoStackRef = useRef<ReviewUndoEntry[]>([]);
    const [searchQuery, setSearchQuery] = useState("");
    const [activeSearchIndex, setActiveSearchIndex] = useState(0);
    const [manualRedactions, setManualRedactions] = useState<ReviewEditorRedaction[]>([]);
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
    const searchHoverCloseTimerRef = useRef<number | null>(null);
    const searchPopoverHoveredRef = useRef(false);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const [searchFocusRequest, setSearchFocusRequest] = useState(0);
    const findingListRegion = useRef<HTMLDivElement>(null);
    const cancelButton = useRef<HTMLButtonElement>(null);
    const hadCancelConfirmation = useRef(false);

    const dirty = Boolean(active) && textDraft !== active!.snapshot.text;
    const hasUnsubmittedDecisions = Boolean(active) && Object.keys(decisions).length > 0 && submittedRevision !== active!.snapshot.revision;
    const hasUnsavedWork = dirty || hasUnsubmittedDecisions || conflictedDraft !== undefined;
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
        undoStackRef.current = [];
        redoStackRef.current = [];
        setUndoStack([]);
        setRedoStack([]);
        setErrorMessageKey(undefined);
        setFindingAnnouncement("");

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
            const { next, valid } = resolveReviewClassifications(config, snapshot, classificationsRef.current, sameTask);
            classificationsRef.current = next;
            setClassifications(next);
            if (sameTask && !valid) setClassificationStepDone(false);
        }
    }, [active, config]);

    useEffect(() => {
        if (active && editorSeedForActive && textDraft === active.snapshot.text) {
            setEditorSeed(undefined);
            setActiveOccurrenceIndices(new Set(active.snapshot.occurrences.map((_, index) => index)));
        }
    }, [active, editorSeedForActive, textDraft]);

    useEffect(() => {
        if (!unsavedDeferConfirmOpen && hadCancelConfirmation.current) cancelButton.current?.focus();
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

    // Ctrl+F focuses inline search; Ctrl+Z / Ctrl+Y trigger unified undo/redo from any focus
    // (the ProseMirror editor handles its own Mod-z keys via keymap, hence the textbox skip); Escape closes floating popover.
    useEffect(() => {
        if (!active) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.isComposing) return;
            const key = event.key.toLowerCase();
            if ((event.ctrlKey || event.metaKey) && key === "f") {
                const searchInput = searchInputRef.current;
                if (!searchInput || searchInput.disabled) return;
                event.preventDefault();
                setMobilePane("document");
                setSearchFocusRequest(request => request + 1);
            } else if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === "z" || key === "y")) {
                const target = event.target as HTMLElement | null;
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
                    const index = queue.current.findIndex(item => item.resolve === resolve);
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

    const effectiveOccurrenceIndices = useMemo(() => (dirty ? activeOccurrenceIndices : undefined), [dirty, activeOccurrenceIndices]);

    const groupedFindings = useMemo(
        () => (active ? groupFindings(findingCharacters, active.snapshot.occurrences, effectiveOccurrenceIndices) : []),
        [active, findingCharacters, effectiveOccurrenceIndices]
    );

    const activeFindingList = useMemo(
        () =>
            active
                ? active.snapshot.occurrences
                      .map((occurrence, index) => ({ occurrence, index }))
                      .filter(({ index }) => !effectiveOccurrenceIndices || effectiveOccurrenceIndices.has(index))
                : [],
        [active, effectiveOccurrenceIndices]
    );

    const searchMatches = useMemo(() => findTextMatches(textDraft.replace(/\r\n?/g, "\n"), searchQuery), [textDraft, searchQuery]);
    const effectiveSearchIndex = Math.min(activeSearchIndex, Math.max(0, searchMatches.length - 1));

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
        if (busy) return;
        const next = updater(decisions);
        if (decisionsEqual(decisions, next)) return;
        editorRef.current?.closeHistoryGroup();
        syncHistoryStacks([...undoStackRef.current, { kind: "decisions", prev: decisions, next }], []);
        setDecisions(next);
        setSubmittedRevision(undefined);
        setNewFindingsNotice(false);
    };

    const handleEditorHistoryPush = () => {
        syncHistoryStacks([...undoStackRef.current, { kind: "editor" }], []);
    };

    const handleUndo = (): boolean => {
        if (busy || undoStackRef.current.length === 0) return false;
        const nextUndo = undoStackRef.current.slice(0, -1);
        const entry = undoStackRef.current[undoStackRef.current.length - 1];
        if (entry.kind === "decisions") {
            syncHistoryStacks(nextUndo, [...redoStackRef.current, entry]);
            setPopover(null);
            setDecisions(entry.prev);
            setSubmittedRevision(undefined);
            setNewFindingsNotice(false);
            return true;
        }
        const applied = editorRef.current?.undo() ?? false;
        if (!applied) return false;
        syncHistoryStacks(nextUndo, [...redoStackRef.current, entry]);
        setPopover(null);
        return true;
    };

    const handleRedo = (): boolean => {
        if (busy || redoStackRef.current.length === 0) return false;
        const nextRedo = redoStackRef.current.slice(0, -1);
        const entry = redoStackRef.current[redoStackRef.current.length - 1];
        if (entry.kind === "decisions") {
            syncHistoryStacks([...undoStackRef.current, entry], nextRedo);
            setPopover(null);
            setDecisions(entry.next);
            setSubmittedRevision(undefined);
            setNewFindingsNotice(false);
            return true;
        }
        const applied = editorRef.current?.redo() ?? false;
        if (!applied) return false;
        syncHistoryStacks([...undoStackRef.current, entry], nextRedo);
        setPopover(null);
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

    const resetAllDecisions = () => {
        applyDecisionsChange(current => {
            const next = { ...current };
            for (const { index } of activeFindingList) {
                delete next[index];
            }
            return next;
        });
        setPopover(null);
    };

    const handleRedactSelection = (all: boolean) => {
        if (busy || !popover || popover.kind !== "selection") return;
        const { from, to, text } = popover;
        editorRef.current?.closeHistoryGroup();
        if (all) editorRef.current?.redactAllMatches(text);
        else editorRef.current?.redactRange(from, to);
        setPopover(null);
    };

    const clearSearchHoverCloseTimer = useCallback(() => {
        if (searchHoverCloseTimerRef.current !== null) {
            window.clearTimeout(searchHoverCloseTimerRef.current);
            searchHoverCloseTimerRef.current = null;
        }
    }, []);

    const scheduleSearchHoverClose = useCallback(() => {
        clearSearchHoverCloseTimer();
        searchHoverCloseTimerRef.current = window.setTimeout(() => {
            searchHoverCloseTimerRef.current = null;
            if (searchPopoverHoveredRef.current || popoverRef.current?.contains(document.activeElement)) return;
            setPopover(current => (current?.kind === "searchMatch" ? null : current));
        }, 180);
    }, [clearSearchHoverCloseTimer]);

    useEffect(() => () => clearSearchHoverCloseTimer(), [clearSearchHoverCloseTimer]);

    useEffect(() => {
        if (popover?.kind === "searchMatch" && !busy) return;
        searchPopoverHoveredRef.current = false;
        clearSearchHoverCloseTimer();
    }, [popover, busy, clearSearchHoverCloseTimer]);

    const handleRedactSearchAll = () => {
        if (busy) return;
        const needle = searchQuery.trim();
        if (!needle) return;
        clearSearchHoverCloseTimer();
        editorRef.current?.closeHistoryGroup();
        const count = editorRef.current?.redactAllMatches(needle) ?? 0;
        if (count > 0) {
            setActiveSearchIndex(0);
            setPopover(null);
            setSearchFocusRequest(request => request + 1);
            setFindingAnnouncement(t("document_library.review_search_redacted_last"));
        }
    };

    const handleRedactSearchMatch = (all: boolean) => {
        if (busy || !popover || popover.kind !== "searchMatch") return;
        clearSearchHoverCloseTimer();
        if (all) {
            handleRedactSearchAll();
            return;
        }
        editorRef.current?.closeHistoryGroup();
        editorRef.current?.redactRange(popover.from, popover.to);
        setPopover(null);
        const remaining = Math.max(0, searchMatches.length - 1);
        setActiveSearchIndex(current => (remaining === 0 ? 0 : Math.min(current, remaining - 1)));
        if (remaining === 0) setSearchFocusRequest(request => request + 1);
    };

    const handleSearchMatchHover = (hover: ReviewEditorSearchMatchHover | null) => {
        if (busy) return;
        if (!hover) {
            scheduleSearchHoverClose();
            return;
        }
        clearSearchHoverCloseTimer();
        setPopover(current => {
            if (current && current.kind !== "searchMatch") return current;
            return { kind: "searchMatch", ...hover };
        });
    };

    const handleRedactActiveSearchMatch = () => {
        if (busy || searchMatches.length === 0) return;
        const clampedIndex = effectiveSearchIndex;
        const target = searchMatches[clampedIndex];
        if (!target) return;

        clearSearchHoverCloseTimer();
        editorRef.current?.closeHistoryGroup();
        editorRef.current?.redactRange(target.from, target.to);
        setPopover(null);

        const remaining = searchMatches.length - 1;
        if (remaining === 0) {
            setActiveSearchIndex(0);
            setSearchFocusRequest(request => request + 1);
            setFindingAnnouncement(t("document_library.review_search_redacted_last"));
        } else {
            const nextIndex = clampedIndex >= remaining ? 0 : clampedIndex;
            setActiveSearchIndex(nextIndex);
            searchInputRef.current?.focus();
            setFindingAnnouncement(
                t("document_library.review_search_redacted_remaining", {
                    current: nextIndex + 1,
                    count: remaining
                })
            );
            window.requestAnimationFrame(() => editorRef.current?.focusSearchMatch(nextIndex));
        }
    };

    const stepSearchMatch = (direction: 1 | -1) => {
        if (searchMatches.length === 0) return;
        const nextIndex = (effectiveSearchIndex + direction + searchMatches.length) % searchMatches.length;
        setActiveSearchIndex(nextIndex);
        editorRef.current?.focusSearchMatch(nextIndex);
        setFindingAnnouncement(
            t("document_library.review_search_step_announcement", {
                current: nextIndex + 1,
                count: searchMatches.length
            })
        );
    };

    const changeSearchQuery = (value: string) => {
        setSearchQuery(value);
        setActiveSearchIndex(0);
        setPopover(null);
        if (value.trim()) {
            window.requestAnimationFrame(() => editorRef.current?.focusSearchMatch(0));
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
        if (conflictedDraft !== undefined) {
            setRevisionConflict(false);
            setError(true);
            setErrorMessageKey("document_library.review_stash_unresolved_error");
            return;
        }
        const task = active;
        setPopover(null);
        setError(false);
        setErrorMessageKey(undefined);
        setNewFindingsNotice(false);
        setDocumentBusy(false);
        setRevisionConflict(false);

        const currentRedactionChanges = editorRef.current?.getFindingRedactionChanges(decisions) ?? [];
        const survivingFindingSpans = editorRef.current?.getSurvivingFindingSpans() ?? [];
        const hasPendingDecisionEdits = currentRedactionChanges.length > 0;
        const hasUnconfirmedFindings = active.snapshot.occurrences.length > 0 && submittedRevision !== active.snapshot.revision;

        const adoptSnapshot = (nextSnapshot: DocumentReviewSnapshot, nextDecisions: Record<number, ReviewDecision>, nextSubmittedRevision?: string) => {
            const updatedTask = { ...task, snapshot: nextSnapshot };
            queue.current[0] = updatedTask;
            setActive(updatedTask);
            setTextDraft(nextSnapshot.text);
            setActiveOccurrenceIndices(new Set(nextSnapshot.occurrences.map((_, index) => index)));
            setDecisions(nextDecisions);
            setSubmittedRevision(nextSubmittedRevision);
        };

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
                    adoptSnapshot(next, {}, next.revision);
                } else {
                    const preserved = preserveAcceptedDecisionsAfterEdit(task.snapshot, next, decisions, {
                        survivingSpans: survivingFindingSpans,
                        redactionChanges: currentRedactionChanges,
                        submittedText: finalText
                    });
                    const allRemainingAccepted = next.occurrences.every((_, index) => preserved[index] === "accept");
                    if (!allRemainingAccepted) {
                        // Unexpected new findings surfaced after editing: stay in review and highlight them
                        adoptSnapshot(next, preserved, undefined);
                        setNewFindingsNotice(true);
                        return;
                    }
                    // Adopt the saved revision and preserved decisions before sending the accept-only POST,
                    // so a busy/transient failure retries only the outstanding decisions against `next.revision`.
                    adoptSnapshot(next, preserved, undefined);
                    const acceptPayload: DocumentReviewDecision[] = next.occurrences.map((_, index) => ({
                        occurrence_index: index,
                        decision: "accept"
                    }));
                    const confirmedNext = await submitDocumentReviewDecisionsApi(task.snapshot.id, next.revision, acceptPayload);
                    if (queue.current[0]?.resolve !== task.resolve) return;
                    snapshotToConfirm = confirmedNext;
                    adoptSnapshot(confirmedNext, preserved, confirmedNext.revision);
                }
            } else if (hasUnconfirmedFindings) {
                // Pure finding triage without manual edits -> POST /review/decisions
                if (task.snapshot.occurrences.some((_, index) => decisions[index] === undefined)) return;
                const reviewDecisions: DocumentReviewDecision[] = task.snapshot.occurrences.map((_, index) => ({
                    occurrence_index: index,
                    decision: decisions[index]!
                }));
                const redactedCount = reviewDecisions.filter(item => item.decision === "redact").length;
                const next = await submitDocumentReviewDecisionsApi(task.snapshot.id, task.snapshot.revision, reviewDecisions);
                if (queue.current[0]?.resolve !== task.resolve) return;

                if (redactedCount === 0 || next.occurrences.length === 0) {
                    snapshotToConfirm = next;
                    adoptSnapshot(next, redactedCount === 0 ? decisions : {}, next.revision);
                } else {
                    const preserved = preserveAcceptedDecisions(task.snapshot, next, decisions);
                    const allRemainingAccepted = next.occurrences.every((_, index) => preserved[index] === "accept");
                    if (!allRemainingAccepted) {
                        adoptSnapshot(next, preserved, undefined);
                        setNewFindingsNotice(true);
                        return;
                    }
                    // Adopt the redacted revision and preserved decisions before sending the accept-only POST.
                    adoptSnapshot(next, preserved, undefined);
                    const acceptPayload: DocumentReviewDecision[] = next.occurrences.map((_, index) => ({
                        occurrence_index: index,
                        decision: "accept"
                    }));
                    const confirmedNext = await submitDocumentReviewDecisionsApi(task.snapshot.id, next.revision, acceptPayload);
                    if (queue.current[0]?.resolve !== task.resolve) return;
                    snapshotToConfirm = confirmedNext;
                    adoptSnapshot(confirmedNext, preserved, confirmedNext.revision);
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
        // Decisions made against the refreshed snapshot do not map onto the stashed text;
        // the stash already carries pre-reload redactions as baked markers.
        setDecisions({});
        syncHistoryStacks([], []);
        setConflictedDraft(undefined);
        setError(false);
        setErrorMessageKey(undefined);
        setRevisionConflict(false);
    };

    const discardConflictedDraft = () => {
        setConflictedDraft(undefined);
        setError(false);
        setErrorMessageKey(undefined);
        setRevisionConflict(false);
    };

    const composedDraftText = () => {
        const changes = editorRef.current?.getFindingRedactionChanges(decisions) ?? [];
        return changes.length > 0 ? applyReviewTextChanges(textDraft, changes) : textDraft;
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

    const saveDraftAndDefer = async () => {
        if (!active) return;
        if (conflictedDraft !== undefined && (dirty || hasUnsubmittedDecisions)) {
            setUnsavedDeferConfirmOpen(false);
            setRevisionConflict(false);
            setError(true);
            setErrorMessageKey("document_library.review_stash_unresolved_error");
            return;
        }
        const task = active;
        setPopover(null);
        setError(false);
        setErrorMessageKey(undefined);
        setRevisionConflict(false);
        setDocumentBusy(false);
        setNewFindingsNotice(false);

        const composedText = composedDraftText();
        // A stashed conflict draft is the only unsaved work while textDraft matches the server text.
        const draftText = conflictedDraft !== undefined && !dirty ? conflictedDraft : composedText;

        setBusy(true);
        try {
            if (draftText !== task.snapshot.text) {
                await saveDocumentReviewTextApi(task.snapshot.id, task.snapshot.revision, draftText);
                if (queue.current[0]?.resolve !== task.resolve) return;
            }
            finish({ id: task.snapshot.id, filename: task.snapshot.filename, status: "pending_review" });
        } catch (err) {
            if (queue.current[0]?.resolve === task.resolve) {
                setError(true);
                setErrorMessageKey("document_library.review_save_draft_error");
                setRevisionConflict(err instanceof ApiError && err.status === 409 && err.message.startsWith("The document changed"));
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
        const switchedFromMobileFindings = mobilePane === "findings";
        if (switchedFromMobileFindings) {
            setMobilePane("document");
        }
        if (active && active.snapshot.occurrences[index]) {
            const category = t(`document_library.guardrails_category_${active.snapshot.occurrences[index].category}`);
            const label = t("document_library.review_occurrence", { number: index + 1, category });
            setFindingAnnouncement(`${label}: ${findingExcerpt(index)}`);
        }
        scrollSidebarFindingIntoView(index);
        window.requestAnimationFrame(() => {
            const rect = editorRef.current?.focusFinding(index, switchedFromMobileFindings);
            if (!openPopover || !rect || (rect.width === 0 && rect.height === 0)) return;
            // The scroll event from focusFinding is dispatched before the next frame's callbacks,
            // so opening the popover there keeps the text region's scroll dismissal from closing it.
            window.requestAnimationFrame(() => setPopover({ kind: "finding", indices: [index], rect }));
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
        if (busy) return;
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
        if (busy || !selection) {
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

    const handleRedactedChipClick = ({ from, to, marker, originalText, rect }: ReviewEditorRedactedChipClick) => {
        if (busy) return;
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
        if (documentBusy) {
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
                        {error && <MessageBarBody>{t(errorMessageKey ?? "document_library.review_error")}</MessageBarBody>}
                        <MessageBarActions>
                            <Button
                                size="small"
                                appearance="secondary"
                                icon={<ArrowSync20Regular />}
                                disabled={busy}
                                onClick={() => {
                                    if (conflictedDraft !== undefined && (dirty || hasUnsubmittedDecisions)) {
                                        setError(true);
                                        setErrorMessageKey("document_library.review_stash_unresolved_error");
                                        return;
                                    }
                                    setConflictedDraft(conflictedDraft ?? composedDraftText());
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
                    <MessageBar intent={error ? "error" : "info"} layout="multiline" role="status" aria-live="polite" className={styles.alertMessageBar}>
                        <MessageBarBody>
                            <div>{t("document_library.review_conflict_draft_notice")}</div>
                            {error && <div>{t(errorMessageKey ?? "document_library.review_error")}</div>}
                        </MessageBarBody>
                        <MessageBarActions>
                            <Button size="small" appearance="secondary" icon={<ArrowRedo20Regular />} disabled={busy} onClick={reapplyConflictedDraft}>
                                {t("document_library.review_reapply_edits")}
                            </Button>
                            <Button size="small" appearance="secondary" icon={<Dismiss20Regular />} disabled={busy} onClick={discardConflictedDraft}>
                                {t("document_library.review_discard_stash")}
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
                            {t(errorMessageKey ?? (dirty ? "document_library.review_dirty_error" : "document_library.review_error"))}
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
        if (!popover || !active || busy) return null;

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
                            disabled={busy}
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
                            disabled={busy}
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
                            disabled={busy}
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
                                disabled={busy}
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
                            disabled={busy}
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
                    <Button size="small" appearance="primary" disabled={busy} onClick={() => handleRedactSelection(false)}>
                        {t("document_library.review_redact_short")}
                    </Button>
                    {popover.matchCount > 1 && (
                        <Button size="small" appearance="subtle" disabled={busy} onClick={() => handleRedactSelection(true)}>
                            {t("document_library.review_selection_redact_all", { count: popover.matchCount })}
                        </Button>
                    )}
                </div>
            );
        } else if (popover.kind === "searchMatch") {
            body = (
                <div className={styles.popoverActions}>
                    <Button size="small" appearance="primary" disabled={busy} onClick={() => handleRedactSearchMatch(false)}>
                        {t("document_library.review_redact_short")}
                    </Button>
                    {searchMatches.length > 1 && (
                        <Button size="small" appearance="subtle" disabled={busy} onClick={() => handleRedactSearchMatch(true)}>
                            {t("document_library.review_selection_redact_all", { count: searchMatches.length })}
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
                            disabled={busy}
                            onClick={() => {
                                if (busy) return;
                                editorRef.current?.closeHistoryGroup();
                                editorRef.current?.restoreRedaction(popover.from, popover.to);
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
                onMouseEnter={() => {
                    if (popover.kind === "searchMatch") {
                        searchPopoverHoveredRef.current = true;
                        clearSearchHoverCloseTimer();
                    }
                }}
                onMouseLeave={() => {
                    if (popover.kind === "searchMatch") {
                        searchPopoverHoveredRef.current = false;
                        handleSearchMatchHover(null);
                    }
                }}
                onBlur={event => {
                    if (popover.kind !== "searchMatch") return;
                    const nextTarget = event.relatedTarget;
                    if (nextTarget instanceof Node && popoverRef.current?.contains(nextTarget)) return;
                    handleSearchMatchHover(null);
                }}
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
                retryActionLabel={revisionConflict ? t("document_library.review_reload") : undefined}
                onRetry={() => {
                    if (revisionConflict) {
                        void reload();
                        return;
                    }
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
                cancelDisabled={busy}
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
                                                            onChange={(_, data) => changeSearchQuery(data.value)}
                                                            onKeyDown={event => {
                                                                if (event.nativeEvent.isComposing) return;
                                                                if (event.key === "Escape" && searchQuery !== "") {
                                                                    event.preventDefault();
                                                                    event.stopPropagation();
                                                                    changeSearchQuery("");
                                                                    return;
                                                                }
                                                                if (searchMatches.length === 0) return;
                                                                if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.altKey) {
                                                                    event.preventDefault();
                                                                    handleRedactSearchAll();
                                                                } else if (event.key === "Enter" && !event.altKey) {
                                                                    event.preventDefault();
                                                                    handleRedactActiveSearchMatch();
                                                                } else if (event.key === "ArrowDown") {
                                                                    event.preventDefault();
                                                                    stepSearchMatch(1);
                                                                } else if (event.key === "ArrowUp") {
                                                                    event.preventDefault();
                                                                    stepSearchMatch(-1);
                                                                }
                                                            }}
                                                        />
                                                    </div>
                                                    {searchQuery.trim() && (
                                                        <div className={styles.searchMeta}>
                                                            <Caption1 className={styles.searchCount}>
                                                                {searchMatches.length > 0
                                                                    ? t("document_library.review_search_position", {
                                                                          current: effectiveSearchIndex + 1,
                                                                          count: searchMatches.length
                                                                      })
                                                                    : t("document_library.review_search_matches", { count: 0 })}
                                                            </Caption1>
                                                            {searchMatches.length > 1 && (
                                                                <div className={styles.searchNavGroup}>
                                                                    <Tooltip content={t("document_library.review_search_previous")} relationship="label">
                                                                        <Button
                                                                            size="small"
                                                                            appearance="subtle"
                                                                            icon={<ArrowUp16Regular />}
                                                                            disabled={busy}
                                                                            onClick={() => stepSearchMatch(-1)}
                                                                        />
                                                                    </Tooltip>
                                                                    <Tooltip content={t("document_library.review_search_next")} relationship="label">
                                                                        <Button
                                                                            size="small"
                                                                            appearance="subtle"
                                                                            icon={<ArrowDown16Regular />}
                                                                            disabled={busy}
                                                                            onClick={() => stepSearchMatch(1)}
                                                                        />
                                                                    </Tooltip>
                                                                </div>
                                                            )}
                                                            {searchMatches.length > 0 && (
                                                                <Tooltip
                                                                    content={t("document_library.review_search_redact_shortcut_hint")}
                                                                    relationship="description"
                                                                >
                                                                    <Button
                                                                        size="small"
                                                                        appearance="primary"
                                                                        disabled={busy}
                                                                        aria-keyshortcuts="Control+Enter"
                                                                        onClick={handleRedactSearchAll}
                                                                    >
                                                                        {searchMatches.length === 1
                                                                            ? t("document_library.review_search_redact_one")
                                                                            : t("document_library.review_search_redact_all", {
                                                                                  count: searchMatches.length
                                                                              })}
                                                                    </Button>
                                                                </Tooltip>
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
                                                            event.target.closest("[data-occurrence-indices],[data-redacted-chip],[data-search-match]")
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
                                                        activeSearchIndex={effectiveSearchIndex}
                                                        formatRedactionLabel={formatRedactionLabel}
                                                        label={t("document_library.review_edit_text_label")}
                                                        disabled={busy || unsavedDeferConfirmOpen || blocker?.state === "blocked"}
                                                        onHistoryPush={handleEditorHistoryPush}
                                                        onUndoRequest={() => handleUndoRef.current()}
                                                        onRedoRequest={() => handleRedoRef.current()}
                                                        onFindingClick={handleFindingClick}
                                                        onSelectionChange={handleSelectionChange}
                                                        onRedactedChipClick={handleRedactedChipClick}
                                                        onSearchMatchHover={handleSearchMatchHover}
                                                        onSearchMatchClick={setActiveSearchIndex}
                                                        onRedactionsChange={setManualRedactions}
                                                        onChange={(changes, nextActiveIndices) => {
                                                            setTextDraft(current => applyReviewTextChanges(current, changes, active.snapshot.text));
                                                            setActiveOccurrenceIndices(nextActiveIndices);
                                                            setSubmittedRevision(undefined);
                                                            setNewFindingsNotice(false);
                                                            setFindingAnnouncement("");
                                                            setPopover(current =>
                                                                current &&
                                                                (current.kind === "chip" || current.kind === "searchMatch" || current.kind === "finding")
                                                                    ? null
                                                                    : current
                                                            );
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
                                                        <div className={styles.bulkRow} role="group">
                                                            {openFindingCount > 0 ? (
                                                                <>
                                                                    <Button
                                                                        size="small"
                                                                        appearance="secondary"
                                                                        className={styles.bulkActionButton}
                                                                        disabled={busy}
                                                                        onClick={redactAllOpen}
                                                                    >
                                                                        {t("document_library.review_redact_all_open")}
                                                                    </Button>
                                                                    <Button
                                                                        size="small"
                                                                        appearance="secondary"
                                                                        className={styles.bulkActionButton}
                                                                        disabled={busy}
                                                                        onClick={acceptAllOpen}
                                                                    >
                                                                        {t("document_library.review_accept_all_open")}
                                                                    </Button>
                                                                </>
                                                            ) : (
                                                                <Button
                                                                    size="small"
                                                                    appearance="subtle"
                                                                    className={styles.bulkActionButton}
                                                                    disabled={busy}
                                                                    onClick={resetAllDecisions}
                                                                >
                                                                    {t("document_library.review_reset_all_decisions")}
                                                                </Button>
                                                            )}
                                                        </div>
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
                                                                    <Button
                                                                        size="small"
                                                                        appearance="subtle"
                                                                        className={mergeClasses(
                                                                            dialogStyles.segmentButton,
                                                                            allRedacted && dialogStyles.segmentRedactActive
                                                                        )}
                                                                        icon={allRedacted ? <Checkmark12Regular /> : undefined}
                                                                        aria-pressed={allRedacted}
                                                                        disabled={busy}
                                                                        onClick={() => setDecisionForIndices(group.indices, "redact")}
                                                                    >
                                                                        {t("document_library.review_redact_short")}
                                                                    </Button>
                                                                    <Button
                                                                        size="small"
                                                                        appearance="subtle"
                                                                        className={mergeClasses(
                                                                            dialogStyles.segmentButton,
                                                                            allAccepted && dialogStyles.segmentAcceptActive
                                                                        )}
                                                                        icon={allAccepted ? <Checkmark12Regular /> : undefined}
                                                                        aria-pressed={allAccepted}
                                                                        disabled={busy}
                                                                        onClick={() => setDecisionForIndices(group.indices, "accept")}
                                                                    >
                                                                        {t("document_library.review_accept_short")}
                                                                    </Button>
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
                                                            <div key={item.group} className={styles.manualChipRow}>
                                                                <Caption1 className={styles.manualChipText} title={item.originalText}>
                                                                    {item.originalText}
                                                                    {item.count > 1 ? ` (${item.count}×)` : ""}
                                                                </Caption1>
                                                                <Button
                                                                    size="small"
                                                                    appearance="subtle"
                                                                    disabled={busy}
                                                                    onClick={() => {
                                                                        editorRef.current?.closeHistoryGroup();
                                                                        editorRef.current?.restoreRedactionGroup(item.group);
                                                                        setPopover(null);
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

                                <footer className={styles.footer} data-testid="document-review-actions">
                                    <div className={styles.footerLeft}>
                                        <Button ref={cancelButton} size="medium" appearance="subtle" disabled={busy} onClick={requestDeferReview}>
                                            {t("document_library.review_later")}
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

                                <CloseConfirmationDialog
                                    open={blocker?.state === "blocked"}
                                    onOpenChange={() => undefined}
                                    onCancel={() => {
                                        if (blocker?.state !== "blocked") return;
                                        blocker.reset();
                                        textRegion.current?.focus();
                                    }}
                                    onConfirmClose={() => {
                                        if (blocker?.state === "blocked") blocker.proceed();
                                    }}
                                    title={t("document_library.review_leave_title")}
                                    message={t("document_library.review_discard_message")}
                                    cancelLabel={t("document_library.review_keep_reviewing")}
                                    confirmLabel={t("document_library.review_leave_confirm")}
                                    confirmIntent="danger"
                                    confirmDisabled={busy}
                                    initialFocus="cancel"
                                />
                                <CloseConfirmationDialog
                                    open={unsavedDeferConfirmOpen}
                                    onOpenChange={setUnsavedDeferConfirmOpen}
                                    onConfirmClose={() => void saveDraftAndDefer()}
                                    title={t("document_library.review_defer_title")}
                                    message={t("document_library.review_defer_message")}
                                    cancelLabel={t("document_library.review_keep_reviewing")}
                                    confirmLabel={t("document_library.review_save_draft")}
                                    secondaryAction={{ label: t("document_library.review_discard_confirm"), onClick: deferReview }}
                                    confirmDisabled={busy}
                                    initialFocus="cancel"
                                />
                            </DialogBody>
                        </DialogSurface>
                    </Dialog>
                )}
            </ReviewNavigationGuard>
        ));

    return { reviewDocument, dialog, isOpen: Boolean(active) };
}
