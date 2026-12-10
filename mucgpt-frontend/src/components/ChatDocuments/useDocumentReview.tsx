import {
    Button as FluentButton,
    Caption1,
    Dialog,
    DialogBody,
    DialogContent,
    DialogSurface,
    DialogTitle,
    MessageBar,
    MessageBarBody,
    Radio,
    RadioGroup,
    Subtitle2
} from "@fluentui/react-components";
import {
    ArrowLeft20Regular,
    ArrowRedo20Regular,
    ArrowSync20Regular,
    ArrowUndo20Regular,
    Checkmark20Regular,
    Dismiss20Regular,
    Save20Regular
} from "@fluentui/react-icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
    DocumentClassifications,
    DocumentMetadata,
    DocumentReviewDecision,
    DocumentReviewSnapshot,
    PendingDocumentReviewReference,
    SensitiveContentOccurrence
} from "../../api/models";
import { useConfigContext } from "../../context/ConfigContext";
import { Button } from "../../ui/Button";
import styles from "./DocumentReviewDialog.module.css";
import { DocumentClassificationFields, hasRequiredClassifications } from "./DocumentClassificationFields";
import { getClassificationIssueKey } from "./uploadErrors";
import { ReviewNavigationGuard } from "./ReviewNavigationGuard";
import { ReviewTextEditor, type ReviewTextChange, type ReviewTextEditorHandle } from "./ReviewTextEditor";

type ReviewTask = {
    snapshot: DocumentReviewSnapshot;
    resolve: (document: DocumentMetadata | PendingDocumentReviewReference | null) => void;
    signal?: AbortSignal;
    abortHandler?: () => void;
};

type ReviewDecision = "accept" | "redact";
type RedactionGroup = { start: number; end: number; categories: Set<string> };
const GENERIC_REDACTION_TEXT = "[REDACTED]";

function getRedactionGroups(snapshot: DocumentReviewSnapshot, decisions: Record<number, ReviewDecision>, mergeAdjacent = false) {
    const groups: RedactionGroup[] = snapshot.occurrences
        .flatMap((occurrence, index) => {
            if (decisions[index] !== "redact") return [];
            return [{ start: occurrence.start, end: occurrence.end, categories: new Set<string>([occurrence.category]) }];
        })
        .sort((left, right) => left.start - right.start || left.end - right.end)
        .reduce<RedactionGroup[]>((merged, span) => {
            const previous = merged.at(-1);
            const overlaps = previous && span.start < previous.end;
            const adjacentLegacySpan = previous && mergeAdjacent && span.start === previous.end;
            if (previous && (overlaps || adjacentLegacySpan)) {
                previous.end = Math.max(previous.end, span.end);
                span.categories.forEach(category => previous.categories.add(category));
            } else {
                merged.push(span);
            }
            return merged;
        }, []);

    const orderedOccurrences = [...snapshot.occurrences].sort((left, right) => left.start - right.start || left.end - right.end);
    let occurrenceIndex = 0;
    for (const group of groups) {
        while (occurrenceIndex < orderedOccurrences.length && orderedOccurrences[occurrenceIndex].end <= group.start) {
            occurrenceIndex += 1;
        }
        for (let candidateIndex = occurrenceIndex; candidateIndex < orderedOccurrences.length; candidateIndex += 1) {
            const occurrence = orderedOccurrences[candidateIndex];
            if (occurrence.start >= group.end) break;
            if (group.start < occurrence.end && group.end > occurrence.start) {
                group.categories.add(occurrence.category);
            }
        }
    }
    return groups;
}

function redactionMarker(categories: Set<string>) {
    const label = [...categories]
        .sort()
        .map(category => category.toUpperCase())
        .join(", ");
    return label ? `[REDACTED: ${label}]` : GENERIC_REDACTION_TEXT;
}

function applyRedactionGroups(characters: string[], groups: RedactionGroup[], typed: boolean) {
    const parts: string[] = [];
    let cursor = 0;
    for (const group of groups) {
        parts.push(characters.slice(cursor, group.start).join(""));
        parts.push(typed ? redactionMarker(group.categories) : GENERIC_REDACTION_TEXT);
        cursor = group.end;
    }
    parts.push(characters.slice(cursor).join(""));
    return parts.join("");
}

const getOccurrenceText = (characters: string[], occurrence: SensitiveContentOccurrence) => characters.slice(occurrence.start, occurrence.end).join("");

const getOccurrenceKey = (characters: string[], occurrence: SensitiveContentOccurrence) =>
    JSON.stringify([occurrence.category, occurrence.kind, occurrence.confidence, occurrence.provenance.detector, getOccurrenceText(characters, occurrence)]);

/** Convert a normalized editor offset to the source's UTF-16 offset. */
function rawTextOffset(text: string, offset: number) {
    let raw = offset;
    let search = 0;
    while (true) {
        const cr = text.indexOf("\r", search);
        if (cr < 0 || cr >= raw) return raw;
        if (text[cr + 1] === "\n") raw += 1;
        search = cr + (text[cr + 1] === "\n" ? 2 : 1);
    }
}

const normalizeReviewLineEndings = (text: string) => text.replace(/\r\n?/g, "\n");

/** Apply editor steps without rescanning and rebuilding the entire document. */
export function applyReviewTextChanges(text: string, changes: ReviewTextChange[], originalText?: string) {
    for (const change of changes) {
        const start = rawTextOffset(text, change.from);
        const end = rawTextOffset(text, change.to);
        let inserted = change.insert;
        if (inserted.includes("\n")) {
            const lastLf = start > 0 ? text.lastIndexOf("\n", start - 1) : -1;
            const lastCr = start > 0 ? text.lastIndexOf("\r", start - 1) : -1;
            const newline = lastLf > lastCr ? (text[lastLf - 1] === "\r" ? "\r\n" : "\n") : lastCr >= 0 ? "\r" : (text.match(/\r\n|\r|\n/)?.[0] ?? "\n");
            inserted = inserted.replaceAll("\n", newline);
        }
        const before = text.slice(0, start);
        const after = text.slice(end);
        // Keep line breaks distinct when a change spans a lone CR and a
        // separate LF, or when an inserted CR meets a separate LF. Otherwise
        // the splice can accidentally form a CRLF.
        if (before.endsWith("\r") && after.startsWith("\n")) {
            if (!inserted) {
                inserted = "\n";
            } else if (inserted.includes("\n") || inserted.includes("\r")) {
                inserted = inserted.replace(/\r\n|\r|\n/g, "\r");
                if (inserted.endsWith("\r")) inserted += "\n";
            }
        }
        if (inserted.endsWith("\r") && after.startsWith("\n")) {
            inserted += "\n";
        }
        text = `${before}${inserted}${after}`;
    }
    return originalText !== undefined && normalizeReviewLineEndings(text) === normalizeReviewLineEndings(originalText) ? originalText : text;
}

export function shouldUseReviewEditorSeed(
    seed: { documentId: string; revision: string; text: string } | undefined,
    snapshot: DocumentReviewSnapshot,
    textDraft: string
) {
    return Boolean(seed && seed.documentId === snapshot.id && seed.revision === snapshot.revision && textDraft !== snapshot.text);
}

export const preserveAcceptedDecisions = (previous: DocumentReviewSnapshot, next: DocumentReviewSnapshot, decisions: Record<number, ReviewDecision>) => {
    const previousCharacters = Array.from(previous.text);
    const nextCharacters = Array.from(next.text);
    const redactionGroups = getRedactionGroups(previous, decisions);
    const legacyRedactionGroups = getRedactionGroups(previous, decisions, true);
    const typedText = applyRedactionGroups(previousCharacters, redactionGroups, true);
    const genericText = applyRedactionGroups(previousCharacters, legacyRedactionGroups, false);
    const typedMarkers = next.text.startsWith(typedText);
    const genericMarkers = !typedMarkers && next.text.startsWith(genericText);
    // An unexpected text change means we cannot reliably translate old offsets.
    // In that case, make the user review the findings again instead of keeping
    // potentially incorrect accept decisions.
    if (!typedMarkers && !genericMarkers) return {};
    const appliedGroups = typedMarkers ? redactionGroups : legacyRedactionGroups;

    const acceptedCounts = new Map<string, number>();
    previous.occurrences.forEach((occurrence, index) => {
        if (decisions[index] !== "accept") return;
        let adjustedStart = occurrence.start;
        for (const group of appliedGroups) {
            if (group.start < occurrence.end && group.end > occurrence.start) return;
            if (group.end <= occurrence.start) {
                const markerLength = genericMarkers ? GENERIC_REDACTION_TEXT.length : redactionMarker(group.categories).length;
                adjustedStart += markerLength - (group.end - group.start);
            }
        }
        const key = `${adjustedStart}:${getOccurrenceKey(previousCharacters, occurrence)}`;
        acceptedCounts.set(key, (acceptedCounts.get(key) ?? 0) + 1);
    });

    const preserved: Record<number, ReviewDecision> = {};
    next.occurrences.forEach((occurrence, index) => {
        const key = `${occurrence.start}:${getOccurrenceKey(nextCharacters, occurrence)}`;
        const count = acceptedCounts.get(key) ?? 0;
        if (count === 0) return;
        preserved[index] = "accept";
        acceptedCounts.set(key, count - 1);
    });
    return preserved;
};

export function useDocumentReview(scope?: string, onReviewCancelled?: (documentId: string) => void) {
    const { t } = useTranslation();
    const config = useConfigContext();
    const queue = useRef<ReviewTask[]>([]);
    const onReviewCancelledRef = useRef(onReviewCancelled);
    useEffect(() => {
        onReviewCancelledRef.current = onReviewCancelled;
    }, [onReviewCancelled]);
    const [active, setActive] = useState<ReviewTask>();
    const [decisions, setDecisions] = useState<Record<number, ReviewDecision>>({});
    const [classifications, setClassifications] = useState<DocumentClassifications>({});
    const [submittedRevision, setSubmittedRevision] = useState<string>();
    const [activeFindingIndex, setActiveFindingIndex] = useState(0);
    const [textDraft, setTextDraft] = useState("");
    const [editorVersion, setEditorVersion] = useState(0);
    const [editorSeed, setEditorSeed] = useState<{
        documentId: string;
        revision: string;
        text: string;
    }>();
    const [editBlocked, setEditBlocked] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);
    const [errorMessageKey, setErrorMessageKey] = useState<string>();
    const [documentBusy, setDocumentBusy] = useState(false);
    const [revisionConflict, setRevisionConflict] = useState(false);
    const [conflictedDraft, setConflictedDraft] = useState<string>();
    const [cancelConfirmationOpen, setCancelConfirmationOpen] = useState(false);
    const [discardConfirmationOpen, setDiscardConfirmationOpen] = useState(false);
    const textRegion = useRef<HTMLDivElement>(null);
    const editorRef = useRef<ReviewTextEditorHandle>(null);
    const findingListRegion = useRef<HTMLDivElement>(null);
    const cancelButton = useRef<HTMLButtonElement>(null);
    const keepReviewingButton = useRef<HTMLButtonElement>(null);
    const hadCancelConfirmation = useRef(false);
    const discardButton = useRef<HTMLButtonElement>(null);
    const keepEditingButton = useRef<HTMLButtonElement>(null);
    const hadDiscardConfirmation = useRef(false);
    const [findingAnnouncement, setFindingAnnouncement] = useState("");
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
        setActiveFindingIndex(0);
        setTextDraft(active?.snapshot.text ?? "");
        const needsReplacement = Boolean(active?.snapshot.source_confidentiality_level_id) && active?.snapshot.source_confidentiality_usable === false;
        const previous = previousReviewRef.current;
        const sameReviewContext =
            Boolean(active) &&
            previous !== null &&
            previous.resolve === active!.resolve &&
            previous.text === active!.snapshot.text &&
            previous.sourceConfidentiality === active!.snapshot.source_confidentiality_level_id &&
            previous.sourcePersonalData === active!.snapshot.source_personal_data_level_id &&
            previous.sourceConfidentialityUsable === active!.snapshot.source_confidentiality_usable;

        previousReviewRef.current = active
            ? {
                  resolve: active.resolve,
                  text: active.snapshot.text,
                  sourceConfidentiality: active.snapshot.source_confidentiality_level_id,
                  sourcePersonalData: active.snapshot.source_personal_data_level_id,
                  sourceConfidentialityUsable: active.snapshot.source_confidentiality_usable
              }
            : null;

        if (!sameReviewContext) {
            setClassifications({
                source_confidentiality_level_id: needsReplacement ? undefined : (active?.snapshot.source_confidentiality_level_id ?? undefined),
                source_personal_data_level_id: active?.snapshot.source_personal_data_level_id ?? undefined
            });
        }
        setEditBlocked(false);
        setDiscardConfirmationOpen(false);
        setErrorMessageKey(undefined);
        setFindingAnnouncement("");
    }, [active]);

    useEffect(() => {
        if (active && editorSeedForActive && textDraft === active.snapshot.text) {
            setEditorSeed(undefined);
        }
    }, [active, editorSeedForActive, textDraft]);

    useEffect(() => {
        if (cancelConfirmationOpen) keepReviewingButton.current?.focus();
        else if (hadCancelConfirmation.current) cancelButton.current?.focus();
        hadCancelConfirmation.current = cancelConfirmationOpen;
    }, [cancelConfirmationOpen]);

    useEffect(() => {
        if (discardConfirmationOpen) keepEditingButton.current?.focus();
        else if (hadDiscardConfirmation.current) {
            if (discardButton.current) discardButton.current.focus();
            else textRegion.current?.focus();
        }
        hadDiscardConfirmation.current = discardConfirmationOpen;
    }, [discardConfirmationOpen]);

    useEffect(() => {
        if (!hasUnsavedWork) return;
        const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = true;
        };
        window.addEventListener("beforeunload", warnBeforeLeaving);
        return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
    }, [hasUnsavedWork]);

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
            setCancelConfirmationOpen(false);
            setBusy(false);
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
                        setCancelConfirmationOpen(false);
                        setDecisions({});
                        setSubmittedRevision(undefined);
                        setError(false);
                        setErrorMessageKey(undefined);
                        setDocumentBusy(false);
                        setRevisionConflict(false);
                        setConflictedDraft(undefined);
                        setEditorSeed(undefined);
                    }
                    if (index === 0) setBusy(false);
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
                setCancelConfirmationOpen(false);
                setDecisions({});
                setSubmittedRevision(undefined);
                setError(false);
                setErrorMessageKey(undefined);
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
        setCancelConfirmationOpen(false);
        setDecisions({});
        setSubmittedRevision(undefined);
        setError(false);
        setErrorMessageKey(undefined);
        setBusy(false);
        setDocumentBusy(false);
        setRevisionConflict(false);
        setConflictedDraft(undefined);
    }, []);

    const setDecision = (index: number, decision: ReviewDecision) => {
        setDecisions(current => ({ ...current, [index]: decision }));
        setSubmittedRevision(undefined);
    };

    const submitDecisions = async () => {
        if (!active || textDraft !== active.snapshot.text) return;
        const task = active;
        const reviewDecisions: DocumentReviewDecision[] = active.snapshot.occurrences.map((_, index) => ({
            occurrence_index: index,
            decision: decisions[index] ?? "accept"
        }));
        setBusy(true);
        setError(false);
        setErrorMessageKey(undefined);
        try {
            const next = await submitDocumentReviewDecisionsApi(task.snapshot.id, task.snapshot.revision, reviewDecisions);
            if (queue.current[0]?.resolve !== task.resolve) return;
            const redacted = reviewDecisions.some(decision => decision.decision === "redact");
            const preservedDecisions = redacted ? preserveAcceptedDecisions(task.snapshot, next, decisions) : decisions;
            setActive({ ...task, snapshot: next });
            setDecisions(preservedDecisions);
            setSubmittedRevision(!redacted ? next.revision : next.occurrences.length === 0 ? next.revision : undefined);
        } catch {
            if (queue.current[0]?.resolve === task.resolve) setError(true);
        } finally {
            if (queue.current[0]?.resolve === task.resolve) setBusy(false);
        }
    };

    const confirm = async () => {
        if (!active || textDraft !== active.snapshot.text) return;
        const task = active;
        setBusy(true);
        setError(false);
        setErrorMessageKey(undefined);
        try {
            const selectedClassifications = Object.fromEntries(
                Object.entries(classifications).filter(
                    ([key, levelId]) => Boolean(levelId) && !(replaceSourceConfidentiality && key === "confidentiality_level_id")
                )
            ) as DocumentClassifications;
            const document = Object.keys(selectedClassifications).length
                ? await confirmDocumentReviewApi(task.snapshot.id, task.snapshot.revision, selectedClassifications)
                : await confirmDocumentReviewApi(task.snapshot.id, task.snapshot.revision);
            if (queue.current[0]?.resolve === task.resolve) finish(document);
        } catch (confirmError) {
            if (queue.current[0]?.resolve === task.resolve) {
                setError(true);
                if (confirmError instanceof ApiError && confirmError.status === 422 && confirmError.reason) {
                    setErrorMessageKey(getClassificationIssueKey(confirmError.reason));
                }
            }
        } finally {
            if (queue.current[0]?.resolve === task.resolve) setBusy(false);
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
            setDecisions({});
            setSubmittedRevision(undefined);
            setError(false);
            setDocumentBusy(false);
            setRevisionConflict(false);
        } catch {
            if (queue.current[0]?.resolve === task.resolve) setError(true);
        } finally {
            if (queue.current[0]?.resolve === task.resolve) setBusy(false);
        }
    };

    const saveText = async () => {
        if (!active || textDraft === active.snapshot.text) return;
        const task = active;
        setBusy(true);
        setError(false);
        setErrorMessageKey(undefined);
        setDocumentBusy(false);
        setRevisionConflict(false);
        try {
            const snapshot = await saveDocumentReviewTextApi(task.snapshot.id, task.snapshot.revision, textDraft);
            if (queue.current[0]?.resolve !== task.resolve) return;
            setActive({ ...task, snapshot });
            setDecisions({});
            setSubmittedRevision(undefined);
            setDocumentBusy(false);
        } catch (error) {
            if (queue.current[0]?.resolve === task.resolve) {
                setError(true);
                const isBusy = error instanceof ApiError && error.status === 409 && error.message.startsWith("Document is busy.");
                setDocumentBusy(isBusy);
                setRevisionConflict(error instanceof ApiError && error.status === 409 && error.message.startsWith("The document changed"));
            }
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
        setConflictedDraft(undefined);
        setError(false);
        setErrorMessageKey(undefined);
        setRevisionConflict(false);
    };

    const deferReview = () => {
        if (!active) return;
        finish({ id: active.snapshot.id, filename: active.snapshot.filename, status: "pending_review" });
    };

    const allDecisionsMade = Boolean(active) && active!.snapshot.occurrences.every((_, index) => decisions[index] !== undefined);
    const classificationValidationOptions = {
        replaceSourceConfidentiality,
        recordedSourceConfidentialityId: active?.snapshot.source_confidentiality_level_id,
        recordedSourcePersonalData: lockedSource.personal_data
    };
    const canConfirm =
        Boolean(active) &&
        !dirty &&
        (active!.snapshot.occurrences.length === 0 || submittedRevision === active!.snapshot.revision) &&
        hasRequiredClassifications(config, classifications, true, classificationValidationOptions) &&
        hasRequiredClassifications(config, classifications, false, classificationValidationOptions);
    const isFinalReviewStep = Boolean(active) && !dirty && submittedRevision === active!.snapshot.revision;
    const showClassificationStep = Boolean(active) && !dirty && (isFinalReviewStep || active!.snapshot.occurrences.length === 0);
    const reviewedCount = active
        ? submittedRevision === active.snapshot.revision
            ? active.snapshot.occurrences.length
            : active.snapshot.occurrences.reduce((count, _, index) => count + (decisions[index] === undefined ? 0 : 1), 0)
        : 0;

    const findingExcerpt = (index: number) => {
        const occurrence = active?.snapshot.occurrences[index];
        if (!active || !occurrence) return "";
        const text = findingCharacters.slice(occurrence.start, Math.min(occurrence.end, occurrence.start + 160)).join("");
        return occurrence.end - occurrence.start > 160 ? `${text}…` : text;
    };

    const focusFinding = (index: number, focusEditor = false) => {
        const target = textRegion.current?.querySelector<HTMLElement>(`[data-occurrence-indices~="${index}"]`);
        if (!target) return;
        textRegion.current?.querySelectorAll("[data-occurrence-indices]").forEach(item => item.removeAttribute("aria-current"));
        target.setAttribute("aria-current", "location");
        setActiveFindingIndex(index);
        target.scrollIntoView?.({ block: "center", behavior: "auto" });
        findingListRegion.current?.querySelector<HTMLElement>(`[data-finding-index="${index}"]`)?.scrollIntoView?.({ block: "nearest", behavior: "auto" });
        if (focusEditor && active) {
            const category = t(`document_library.guardrails_category_${active.snapshot.occurrences[index].category}`);
            const label = t("document_library.review_occurrence", { number: index + 1, category });
            setFindingAnnouncement(`${label}: ${findingExcerpt(index)}`);
            editorRef.current?.focusFinding(index);
        }
    };

    const activateFindingGroup = (indices: number[]) => {
        const unresolved = indices.filter(index => decisions[index] === undefined);
        const candidates = unresolved.length > 0 ? unresolved : indices;
        const next = candidates.find(index => index > activeFindingIndex) ?? candidates[0];
        if (next !== undefined) focusFinding(next);
    };

    const focusNextUnreviewedFinding = () => {
        if (!active) return;
        const occurrences = active.snapshot.occurrences;
        for (let offset = 1; offset <= occurrences.length; offset += 1) {
            const index = (activeFindingIndex + offset) % occurrences.length;
            if (decisions[index] === undefined) {
                focusFinding(index, true);
                return;
            }
        }
    };

    const returnToFindings = () => {
        setSubmittedRevision(undefined);
        setError(false);
        textRegion.current?.focus();
    };

    const dialog = active && (
        <ReviewNavigationGuard when={hasUnsavedWork}>
            {blocker => (
                <Dialog
                    open
                    modalType="modal"
                    onOpenChange={(event, data) => {
                        if (!data.open) {
                            event.preventDefault();
                            if (busy) return;
                            if (discardConfirmationOpen) {
                                setDiscardConfirmationOpen(false);
                                return;
                            }
                            if (cancelConfirmationOpen) {
                                setCancelConfirmationOpen(false);
                                return;
                            }
                            if (blocker?.state === "blocked") {
                                blocker.reset();
                                return;
                            }
                            setCancelConfirmationOpen(true);
                        }
                    }}
                >
                    <DialogSurface className={styles.dialog} backdrop={{ id: "document-review-backdrop" }}>
                        <DialogBody className={styles.dialogBody}>
                            <DialogTitle
                                action={
                                    <Button
                                        appearance="subtle"
                                        icon={<Dismiss20Regular />}
                                        aria-label={t("document_library.review_close")}
                                        disabled={busy}
                                        onClick={() => {
                                            setDiscardConfirmationOpen(false);
                                            setCancelConfirmationOpen(true);
                                        }}
                                    />
                                }
                            >
                                {t("document_library.review_title", { name: active.snapshot.filename })}
                            </DialogTitle>
                            <DialogContent className={styles.content}>
                                <span className={styles.screenReaderOnly} role="status" aria-atomic="true">
                                    {findingAnnouncement}
                                </span>
                                <div
                                    className={`${styles.reviewLayout} ${isFinalReviewStep ? styles.reviewLayoutFinal : ""} ${isFinalReviewStep && active.snapshot.occurrences.length === 0 ? styles.reviewLayoutFinalSolo : ""}`}
                                >
                                    <div
                                        className={`${styles.textRegion} ${isFinalReviewStep && active.snapshot.occurrences.length === 0 ? styles.textRegionFinalOnly : ""}`}
                                        ref={textRegion}
                                        role="region"
                                        aria-label={t(isFinalReviewStep ? "document_library.review_final_text_label" : "document_library.review_text_label")}
                                        tabIndex={0}
                                    >
                                        <ReviewTextEditor
                                            ref={editorRef}
                                            key={`${active.snapshot.id}:${active.snapshot.revision}:${editorVersion}:${editorUsesSeed}`}
                                            text={editorUsesSeed ? editorSeedForActive!.text : active.snapshot.text}
                                            occurrences={editorUsesSeed ? [] : active.snapshot.occurrences}
                                            label={t("document_library.review_edit_text_label")}
                                            disabled={busy || cancelConfirmationOpen || discardConfirmationOpen || blocker?.state === "blocked"}
                                            onBlocked={() => setEditBlocked(true)}
                                            onFindingActivate={indices => {
                                                if (!dirty) activateFindingGroup(indices);
                                            }}
                                            onChange={changes => {
                                                setTextDraft(current => applyReviewTextChanges(current, changes, active.snapshot.text));
                                                setSubmittedRevision(undefined);
                                                setEditBlocked(false);
                                                setFindingAnnouncement("");
                                            }}
                                        />
                                    </div>
                                    {!isFinalReviewStep && (
                                        <section className={styles.findings} aria-labelledby="document-review-findings-title">
                                            <div className={styles.findingsHeader}>
                                                <div className={styles.findingsHeading}>
                                                    <Subtitle2 as="h3" id="document-review-findings-title" aria-live="polite" aria-atomic="true">
                                                        {active.snapshot.occurrences.length > 0
                                                            ? t("document_library.review_findings_progress", {
                                                                  reviewed: reviewedCount,
                                                                  count: active.snapshot.occurrences.length
                                                              })
                                                            : t("document_library.review_findings", { count: 0 })}
                                                    </Subtitle2>
                                                </div>
                                                {active.snapshot.occurrences.length > 0 && (
                                                    <FluentButton
                                                        appearance="secondary"
                                                        size="small"
                                                        className={styles.nextUnreviewed}
                                                        disabled={dirty || reviewedCount === active.snapshot.occurrences.length}
                                                        onClick={focusNextUnreviewedFinding}
                                                    >
                                                        {t("document_library.review_next_unreviewed")}
                                                    </FluentButton>
                                                )}
                                            </div>
                                            <div className={styles.findingList} ref={findingListRegion}>
                                                {active.snapshot.occurrences.map((occurrence, index) => {
                                                    const category = t(`document_library.guardrails_category_${occurrence.category}`);
                                                    const label = t("document_library.review_occurrence", { number: index + 1, category });
                                                    return (
                                                        <div
                                                            className={`${styles.finding} ${activeFindingIndex === index ? styles.findingActive : ""}`}
                                                            data-finding-index={index}
                                                            key={`${occurrence.start}-${occurrence.end}-${index}`}
                                                        >
                                                            <FluentButton
                                                                appearance="subtle"
                                                                className={styles.locationButton}
                                                                aria-current={activeFindingIndex === index ? "location" : undefined}
                                                                disabled={dirty}
                                                                onClick={() => focusFinding(index, true)}
                                                            >
                                                                {label}
                                                            </FluentButton>
                                                            <RadioGroup
                                                                layout="horizontal"
                                                                value={decisions[index] ?? ""}
                                                                disabled={busy || dirty}
                                                                aria-label={t("document_library.review_decision_label", { number: index + 1, category })}
                                                                onChange={(_, data) => setDecision(index, data.value as ReviewDecision)}
                                                            >
                                                                <Radio value="accept" label={t("document_library.review_accept")} />
                                                                <Radio value="redact" label={t("document_library.review_redact")} />
                                                            </RadioGroup>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </section>
                                    )}
                                    {isFinalReviewStep && active.snapshot.occurrences.length > 0 && (
                                        <section className={styles.finalSummary} aria-labelledby="document-review-findings-title">
                                            <Subtitle2 as="h3" id="document-review-findings-title">
                                                {t("document_library.review_findings", { count: active.snapshot.occurrences.length })}
                                            </Subtitle2>
                                            <div className={styles.finalSummaryList} ref={findingListRegion}>
                                                {active.snapshot.occurrences.map((occurrence, index) => {
                                                    const category = t(`document_library.guardrails_category_${occurrence.category}`);
                                                    return (
                                                        <div
                                                            className={`${styles.finding} ${activeFindingIndex === index ? styles.findingActive : ""}`}
                                                            data-finding-index={index}
                                                            key={`${occurrence.start}-${occurrence.end}-${index}`}
                                                        >
                                                            <FluentButton
                                                                appearance="subtle"
                                                                className={styles.locationButton}
                                                                aria-current={activeFindingIndex === index ? "location" : undefined}
                                                                onClick={() => focusFinding(index, true)}
                                                            >
                                                                {t("document_library.review_occurrence", { number: index + 1, category })}
                                                            </FluentButton>
                                                            <Caption1 className={styles.finalDecision}>{t("document_library.review_final_decision")}</Caption1>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </section>
                                    )}
                                    {showClassificationStep && (
                                        <section className={styles.classificationChoices} aria-label={t("document_library.classification_final_title")}>
                                            <Subtitle2 as="h3">{t("document_library.classification_final_title")}</Subtitle2>
                                            <MessageBar intent="warning" layout="multiline">
                                                <MessageBarBody>{t("document_library.classification_scan_warning")}</MessageBarBody>
                                            </MessageBar>
                                            <DocumentClassificationFields
                                                values={classifications}
                                                onChange={setClassifications}
                                                includeSource
                                                includeFinal
                                                lockedSource={lockedSource}
                                                replaceSourceConfidentiality={replaceSourceConfidentiality}
                                                recordedSourceConfidentialityId={active.snapshot.source_confidentiality_level_id}
                                            />
                                        </section>
                                    )}
                                    <div className={styles.footerStatus} data-testid="document-review-status">
                                        {blocker?.state === "blocked" ? (
                                            <MessageBar intent="warning" layout="multiline" role="status" aria-live="polite" className={styles.footerMessage}>
                                                <MessageBarBody>
                                                    <strong>{t("document_library.review_leave_title")}</strong> {t("document_library.review_unsaved_warning")}
                                                </MessageBarBody>
                                            </MessageBar>
                                        ) : cancelConfirmationOpen ? (
                                            <MessageBar intent="warning" layout="multiline" role="status" aria-live="polite" className={styles.footerMessage}>
                                                <MessageBarBody>
                                                    {t("document_library.review_later_confirmation_message")}
                                                    {hasUnsavedWork && ` ${t("document_library.review_unsaved_warning")}`}
                                                </MessageBarBody>
                                            </MessageBar>
                                        ) : discardConfirmationOpen ? (
                                            <MessageBar intent="warning" layout="multiline" role="status" aria-live="polite" className={styles.footerMessage}>
                                                <MessageBarBody>{t("document_library.review_unsaved_warning")}</MessageBarBody>
                                            </MessageBar>
                                        ) : documentBusy && dirty ? (
                                            <MessageBar intent="warning" layout="multiline" role="status" aria-live="polite" className={styles.footerMessage}>
                                                <MessageBarBody>{t("document_library.review_busy_notice")}</MessageBarBody>
                                            </MessageBar>
                                        ) : revisionConflict ? (
                                            <MessageBar intent="warning" layout="multiline" role="status" aria-live="polite" className={styles.footerMessage}>
                                                <MessageBarBody>{t("document_library.review_revision_conflict_notice")}</MessageBarBody>
                                            </MessageBar>
                                        ) : conflictedDraft !== undefined ? (
                                            <MessageBar intent="info" layout="multiline" role="status" aria-live="polite" className={styles.footerMessage}>
                                                <MessageBarBody>{t("document_library.review_conflict_draft_notice")}</MessageBarBody>
                                            </MessageBar>
                                        ) : error ? (
                                            <MessageBar intent="error" layout="multiline" role="status" aria-live="polite" className={styles.footerMessage}>
                                                <MessageBarBody>
                                                    {t(dirty ? "document_library.review_dirty_error" : (errorMessageKey ?? "document_library.review_error"))}
                                                </MessageBarBody>
                                            </MessageBar>
                                        ) : editBlocked ? (
                                            <MessageBar intent="warning" layout="multiline" role="status" aria-live="polite" className={styles.footerMessage}>
                                                <MessageBarBody>{t("document_library.review_protected_notice")}</MessageBarBody>
                                            </MessageBar>
                                        ) : dirty ? (
                                            <MessageBar intent="warning" layout="multiline" role="status" aria-live="polite" className={styles.footerMessage}>
                                                <MessageBarBody>{t("document_library.review_dirty_notice")}</MessageBarBody>
                                            </MessageBar>
                                        ) : active.snapshot.redacted && !isFinalReviewStep ? (
                                            <MessageBar
                                                intent={active.snapshot.occurrences.length > 0 ? "warning" : "success"}
                                                layout="multiline"
                                                role="status"
                                                aria-live="polite"
                                                className={styles.footerMessage}
                                            >
                                                <MessageBarBody>
                                                    {t(
                                                        active.snapshot.occurrences.length > 0
                                                            ? "document_library.review_redacted_findings_notice"
                                                            : "document_library.review_redacted_notice"
                                                    )}
                                                </MessageBarBody>
                                            </MessageBar>
                                        ) : !dirty && active.snapshot.edited ? (
                                            <MessageBar intent="info" layout="multiline" role="status" aria-live="polite" className={styles.footerMessage}>
                                                <MessageBarBody>{t("document_library.review_edited_notice")}</MessageBarBody>
                                            </MessageBar>
                                        ) : isFinalReviewStep ? (
                                            <MessageBar intent="info" layout="multiline" role="status" aria-live="polite" className={styles.footerMessage}>
                                                <MessageBarBody>{t("document_library.review_final_intro")}</MessageBarBody>
                                            </MessageBar>
                                        ) : active.snapshot.occurrences.length === 0 ? (
                                            <MessageBar intent="success" layout="multiline" role="status" aria-live="polite" className={styles.footerMessage}>
                                                <MessageBarBody>{t("document_library.review_no_findings")}</MessageBarBody>
                                            </MessageBar>
                                        ) : (
                                            <MessageBar intent="info" layout="multiline" role="status" aria-live="polite" className={styles.footerMessage}>
                                                <MessageBarBody>
                                                    {t(
                                                        allDecisionsMade
                                                            ? "document_library.review_decisions_ready"
                                                            : "document_library.review_decisions_required"
                                                    )}
                                                </MessageBarBody>
                                            </MessageBar>
                                        )}
                                    </div>
                                    <div className={styles.footerActions} data-testid="document-review-actions">
                                        {blocker?.state !== "blocked" && !cancelConfirmationOpen && !discardConfirmationOpen && (
                                            <Button
                                                key="cancel"
                                                ref={cancelButton}
                                                size="small"
                                                appearance="subtle"
                                                disabled={busy}
                                                onClick={() => setCancelConfirmationOpen(true)}
                                            >
                                                {t("document_library.review_later")}
                                            </Button>
                                        )}
                                        {blocker?.state === "blocked" ? (
                                            <>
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
                                            </>
                                        ) : cancelConfirmationOpen ? (
                                            <>
                                                <Button
                                                    ref={keepReviewingButton}
                                                    size="small"
                                                    appearance="secondary"
                                                    icon={<ArrowLeft20Regular />}
                                                    disabled={busy}
                                                    onClick={() => setCancelConfirmationOpen(false)}
                                                >
                                                    {t("document_library.review_keep_reviewing")}
                                                </Button>
                                                <Button
                                                    size="small"
                                                    appearance="secondary"
                                                    icon={<ArrowSync20Regular />}
                                                    disabled={busy}
                                                    onClick={() => {
                                                        setCancelConfirmationOpen(false);
                                                        deferReview();
                                                    }}
                                                >
                                                    {t("document_library.review_later_confirm")}
                                                </Button>
                                            </>
                                        ) : discardConfirmationOpen ? (
                                            <>
                                                <Button
                                                    ref={keepEditingButton}
                                                    size="small"
                                                    appearance="secondary"
                                                    icon={<ArrowLeft20Regular />}
                                                    disabled={busy}
                                                    onClick={() => setDiscardConfirmationOpen(false)}
                                                >
                                                    {t("document_library.review_keep_reviewing")}
                                                </Button>
                                                <Button
                                                    size="small"
                                                    appearance="secondary"
                                                    tone="danger"
                                                    icon={<ArrowUndo20Regular />}
                                                    disabled={busy}
                                                    onClick={() => {
                                                        setEditorSeed(undefined);
                                                        setConflictedDraft(undefined);
                                                        setTextDraft(active.snapshot.text);
                                                        setEditorVersion(value => value + 1);
                                                        setEditBlocked(false);
                                                        setError(false);
                                                        setDocumentBusy(false);
                                                        setRevisionConflict(false);
                                                        setDiscardConfirmationOpen(false);
                                                    }}
                                                >
                                                    {t("document_library.review_discard_confirm")}
                                                </Button>
                                            </>
                                        ) : dirty ? (
                                            <>
                                                <Button
                                                    ref={discardButton}
                                                    size="small"
                                                    appearance="secondary"
                                                    icon={<ArrowUndo20Regular />}
                                                    disabled={busy}
                                                    onClick={() => setDiscardConfirmationOpen(true)}
                                                >
                                                    {t("document_library.review_discard_edits")}
                                                </Button>
                                                {revisionConflict && (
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
                                                )}
                                                {!revisionConflict && (
                                                    <Button
                                                        size="small"
                                                        appearance="primary"
                                                        icon={<Save20Regular />}
                                                        disabled={busy}
                                                        onClick={() => void saveText()}
                                                    >
                                                        {t(busy ? "document_library.review_saving_edits" : "document_library.review_save_edits")}
                                                    </Button>
                                                )}
                                            </>
                                        ) : (
                                            <>
                                                {conflictedDraft !== undefined && (
                                                    <Button
                                                        size="small"
                                                        appearance="secondary"
                                                        icon={<ArrowRedo20Regular />}
                                                        disabled={busy}
                                                        onClick={reapplyConflictedDraft}
                                                    >
                                                        {t("document_library.review_reapply_edits")}
                                                    </Button>
                                                )}
                                                {error && (
                                                    <Button
                                                        size="small"
                                                        appearance="secondary"
                                                        icon={<ArrowSync20Regular />}
                                                        disabled={busy}
                                                        onClick={() => void reload()}
                                                    >
                                                        {t(busy ? "document_library.review_reloading" : "document_library.review_reload")}
                                                    </Button>
                                                )}
                                                {isFinalReviewStep && (
                                                    <Button
                                                        size="small"
                                                        appearance="secondary"
                                                        icon={<ArrowLeft20Regular />}
                                                        disabled={busy}
                                                        onClick={returnToFindings}
                                                    >
                                                        {t("document_library.review_back")}
                                                    </Button>
                                                )}
                                                {active.snapshot.occurrences.length > 0 && !isFinalReviewStep ? (
                                                    <Button
                                                        size="small"
                                                        appearance="primary"
                                                        icon={<Checkmark20Regular />}
                                                        disabled={busy || !allDecisionsMade}
                                                        onClick={() => void submitDecisions()}
                                                    >
                                                        {t("document_library.review_apply_decisions")}
                                                    </Button>
                                                ) : (
                                                    <Button
                                                        size="small"
                                                        appearance="primary"
                                                        icon={<Checkmark20Regular />}
                                                        disabled={busy || !canConfirm}
                                                        onClick={() => void confirm()}
                                                    >
                                                        {t("document_library.review_confirm")}
                                                    </Button>
                                                )}
                                            </>
                                        )}
                                    </div>
                                </div>
                            </DialogContent>
                        </DialogBody>
                    </DialogSurface>
                </Dialog>
            )}
        </ReviewNavigationGuard>
    );

    return { reviewDocument, dialog, isOpen: Boolean(active) };
}
