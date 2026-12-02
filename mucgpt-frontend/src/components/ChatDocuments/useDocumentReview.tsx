import {
    Body1,
    Button as FluentButton,
    Caption1,
    Dialog,
    DialogActions,
    DialogBody,
    DialogContent,
    DialogSurface,
    DialogTitle,
    MessageBar,
    MessageBarActions,
    MessageBarBody,
    MessageBarTitle,
    Radio,
    RadioGroup,
    Subtitle2,
    Text
} from "@fluentui/react-components";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
    cancelDocumentReviewApi,
    confirmDocumentReviewApi,
    getDocumentReviewApi,
    startDocumentReviewApi,
    submitDocumentReviewDecisionsApi
} from "../../api/documents-client";
import type { DocumentMetadata, DocumentReviewDecision, DocumentReviewSnapshot, SensitiveContentOccurrence } from "../../api/models";
import { Button } from "../../ui/Button";
import styles from "./DocumentReviewDialog.module.css";

type ReviewTask = {
    snapshot: DocumentReviewSnapshot;
    resolve: (document: DocumentMetadata | null) => void;
    signal?: AbortSignal;
    abortHandler?: () => void;
};

type ReviewDecision = "accept" | "redact";
const REDACTION_TEXT = "[REDACTED]";
const REDACTION_TEXT_LENGTH = REDACTION_TEXT.length;

const getOccurrenceText = (characters: string[], occurrence: SensitiveContentOccurrence) => characters.slice(occurrence.start, occurrence.end).join("");

const getOccurrenceKey = (characters: string[], occurrence: SensitiveContentOccurrence) =>
    JSON.stringify([occurrence.category, occurrence.kind, occurrence.confidence, occurrence.provenance.detector, getOccurrenceText(characters, occurrence)]);

export const preserveAcceptedDecisions = (previous: DocumentReviewSnapshot, next: DocumentReviewSnapshot, decisions: Record<number, ReviewDecision>) => {
    const previousCharacters = Array.from(previous.text);
    const nextCharacters = Array.from(next.text);
    const redactedSpans = previous.occurrences
        .filter((_, index) => decisions[index] === "redact")
        .map(occurrence => [occurrence.start, occurrence.end] as const)
        .sort(([leftStart], [rightStart]) => leftStart - rightStart)
        .reduce<Array<[number, number]>>((merged, [start, end]) => {
            const previousSpan = merged.at(-1);
            if (previousSpan && start <= previousSpan[1]) previousSpan[1] = Math.max(previousSpan[1], end);
            else merged.push([start, end]);
            return merged;
        }, []);
    const acceptedCounts = new Map<string, number>();
    previous.occurrences.forEach((occurrence, index) => {
        if (decisions[index] !== "accept") return;
        let adjustedStart = occurrence.start;
        for (const [start, end] of redactedSpans) {
            if (start < occurrence.end && end > occurrence.start) return;
            if (end <= occurrence.start) adjustedStart += REDACTION_TEXT_LENGTH - (end - start);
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

const renderReviewedText = (
    text: string,
    occurrences: SensitiveContentOccurrence[],
    activeFindingIndex: number,
    onFindingActivate: (indices: number[]) => void,
    getFindingLabel: (index: number) => string
) => {
    const characters = Array.from(text);
    const sorted = occurrences
        .map((occurrence, index) => ({ start: occurrence.start, end: occurrence.end, index }))
        .sort((left, right) => left.start - right.start || left.end - right.end);
    const chunks: Array<{ start: number; end: number; indices: number[] }> = [];
    for (const item of sorted) {
        const previous = chunks.at(-1);
        if (previous && item.start <= previous.end) {
            previous.end = Math.max(previous.end, item.end);
            previous.indices.push(item.index);
        } else {
            chunks.push({ start: item.start, end: item.end, indices: [item.index] });
        }
    }
    const result: React.ReactNode[] = [];
    let cursor = 0;
    for (const chunk of chunks) {
        if (chunk.start > cursor) result.push(characters.slice(cursor, chunk.start).join(""));
        result.push(
            <mark
                aria-label={chunk.indices.map(getFindingLabel).join(", ")}
                aria-current={chunk.indices.includes(activeFindingIndex) ? "location" : undefined}
                className={`${styles.occurrence} ${chunk.indices.includes(activeFindingIndex) ? styles.occurrenceActive : ""}`}
                data-occurrence-indices={chunk.indices.join(" ")}
                key={`${chunk.start}-${chunk.end}`}
                onClick={() => {
                    if (window.getSelection()?.isCollapsed === false) return;
                    onFindingActivate(chunk.indices);
                }}
                onKeyDown={event => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    onFindingActivate(chunk.indices);
                }}
                role="button"
                tabIndex={0}
            >
                {characters.slice(chunk.start, chunk.end).join("")}
            </mark>
        );
        cursor = chunk.end;
    }
    if (cursor < characters.length) result.push(characters.slice(cursor).join(""));
    return result;
};

export function useDocumentReview(scope?: string) {
    const { t } = useTranslation();
    const queue = useRef<ReviewTask[]>([]);
    const [active, setActive] = useState<ReviewTask>();
    const [decisions, setDecisions] = useState<Record<number, ReviewDecision>>({});
    const [submittedRevision, setSubmittedRevision] = useState<string>();
    const [activeFindingIndex, setActiveFindingIndex] = useState(0);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);
    const [cancelConfirmationOpen, setCancelConfirmationOpen] = useState(false);
    const textRegion = useRef<HTMLDivElement>(null);
    const findingListRegion = useRef<HTMLDivElement>(null);
    const cancelButton = useRef<HTMLButtonElement>(null);
    const keepReviewingButton = useRef<HTMLButtonElement>(null);
    const hadCancelConfirmation = useRef(false);

    useEffect(() => setActiveFindingIndex(0), [active]);

    useEffect(() => {
        if (cancelConfirmationOpen) keepReviewingButton.current?.focus();
        else if (hadCancelConfirmation.current) cancelButton.current?.focus();
        hadCancelConfirmation.current = cancelConfirmationOpen;
    }, [cancelConfirmationOpen]);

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
            setCancelConfirmationOpen(false);
            setBusy(false);
        };
    }, [scope]);

    const reviewDocument = useCallback(async (documentId: string, signal?: AbortSignal): Promise<DocumentMetadata | null> => {
        const generation = scopeGeneration.current;
        const snapshot = await startDocumentReviewApi(documentId);
        return new Promise(resolve => {
            if (generation !== scopeGeneration.current || signal?.aborted) {
                if (signal?.aborted) void cancelDocumentReviewApi(documentId).catch(error => console.error("Failed to cancel document review:", error));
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
                    }
                    setBusy(false);
                    void cancelDocumentReviewApi(documentId).catch(error => console.error("Failed to cancel document review:", error));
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
            }
        });
    }, []);

    const finish = useCallback((document: DocumentMetadata | null) => {
        const current = queue.current.shift();
        if (current?.signal && current.abortHandler) current.signal.removeEventListener("abort", current.abortHandler);
        current?.resolve(document);
        const next = queue.current[0];
        setActive(next);
        setCancelConfirmationOpen(false);
        setDecisions({});
        setSubmittedRevision(undefined);
        setError(false);
        setBusy(false);
    }, []);

    const setDecision = (index: number, decision: ReviewDecision) => {
        setDecisions(current => ({ ...current, [index]: decision }));
        setSubmittedRevision(undefined);
    };

    const submitDecisions = async () => {
        if (!active) return;
        const task = active;
        const reviewDecisions: DocumentReviewDecision[] = active.snapshot.occurrences.map((_, index) => ({
            occurrence_index: index,
            decision: decisions[index] ?? "accept"
        }));
        setBusy(true);
        setError(false);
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
        if (!active) return;
        const task = active;
        setBusy(true);
        setError(false);
        try {
            const document = await confirmDocumentReviewApi(task.snapshot.id, task.snapshot.revision);
            if (queue.current[0]?.resolve === task.resolve) finish(document);
        } catch {
            if (queue.current[0]?.resolve === task.resolve) setError(true);
        } finally {
            if (queue.current[0]?.resolve === task.resolve) setBusy(false);
        }
    };

    const reload = async () => {
        if (!active) return;
        const task = active;
        setBusy(true);
        try {
            const snapshot = await getDocumentReviewApi(task.snapshot.id);
            if (queue.current[0]?.resolve !== task.resolve) return;
            setActive(current => (current?.resolve === task.resolve ? { ...current, snapshot } : current));
            setDecisions({});
            setSubmittedRevision(undefined);
            setError(false);
        } catch {
            if (queue.current[0]?.resolve === task.resolve) setError(true);
        } finally {
            if (queue.current[0]?.resolve === task.resolve) setBusy(false);
        }
    };

    const cancel = async () => {
        if (!active) return;
        const task = active;
        setBusy(true);
        setError(false);
        try {
            await cancelDocumentReviewApi(task.snapshot.id);
            if (queue.current[0]?.resolve === task.resolve) finish(null);
        } catch {
            if (queue.current[0]?.resolve === task.resolve) setError(true);
        } finally {
            if (queue.current[0]?.resolve === task.resolve) setBusy(false);
        }
    };

    const allDecisionsMade = Boolean(active) && active!.snapshot.occurrences.every((_, index) => decisions[index] !== undefined);
    const canConfirm = Boolean(active) && (active!.snapshot.occurrences.length === 0 || submittedRevision === active!.snapshot.revision);
    const isFinalReviewStep = Boolean(active) && submittedRevision === active!.snapshot.revision;
    const reviewedCount = active
        ? submittedRevision === active.snapshot.revision
            ? active.snapshot.occurrences.length
            : active.snapshot.occurrences.reduce((count, _, index) => count + (decisions[index] === undefined ? 0 : 1), 0)
        : 0;

    const focusFinding = (index: number) => {
        const target = textRegion.current?.querySelector<HTMLElement>(`[data-occurrence-indices~="${index}"]`);
        if (!target) return;
        setActiveFindingIndex(index);
        target.scrollIntoView?.({ block: "center", behavior: "auto" });
        findingListRegion.current?.querySelector<HTMLElement>(`[data-finding-index="${index}"]`)?.scrollIntoView?.({ block: "nearest", behavior: "auto" });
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
                focusFinding(index);
                return;
            }
        }
    };

    const getFindingLabel = (index: number) => {
        const occurrence = active?.snapshot.occurrences[index];
        if (!occurrence) return "";
        const category = t(`document_library.guardrails_category_${occurrence.category}`);
        return t("document_library.review_occurrence", { number: index + 1, category });
    };

    const returnToFindings = () => {
        setSubmittedRevision(undefined);
        setError(false);
        textRegion.current?.focus();
    };

    const dialog = active && (
        <Dialog
            open
            modalType="modal"
            onOpenChange={(event, data) => {
                if (!data.open) event.preventDefault();
            }}
        >
            <DialogSurface className={styles.dialog} backdrop={{ id: "document-review-backdrop" }}>
                <DialogBody className={styles.dialogBody}>
                    <DialogTitle>{t("document_library.review_title", { name: active.snapshot.filename })}</DialogTitle>
                    <DialogContent className={styles.content}>
                        <Body1>{t(isFinalReviewStep ? "document_library.review_final_intro" : "document_library.review_intro")}</Body1>
                        {active.snapshot.redacted && !isFinalReviewStep && (
                            <MessageBar intent={active.snapshot.occurrences.length > 0 ? "warning" : "success"} className={styles.notice}>
                                <MessageBarBody>
                                    {t(
                                        active.snapshot.occurrences.length > 0
                                            ? "document_library.review_redacted_findings_notice"
                                            : "document_library.review_redacted_notice"
                                    )}
                                </MessageBarBody>
                            </MessageBar>
                        )}
                        {cancelConfirmationOpen && (
                            <MessageBar intent="warning" className={styles.notice}>
                                <MessageBarBody>
                                    <MessageBarTitle>{t("document_library.review_cancel_confirmation_title")}</MessageBarTitle>
                                    {t("document_library.review_cancel_confirmation_message")}
                                </MessageBarBody>
                            </MessageBar>
                        )}
                        {error && (
                            <MessageBar intent="error" className={styles.notice}>
                                <MessageBarBody>{t("document_library.review_error")}</MessageBarBody>
                                <MessageBarActions>
                                    <FluentButton appearance="secondary" disabled={busy} onClick={() => void reload()}>
                                        {t(busy ? "document_library.review_reloading" : "document_library.review_reload")}
                                    </FluentButton>
                                </MessageBarActions>
                            </MessageBar>
                        )}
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
                                <pre>
                                    {renderReviewedText(
                                        active.snapshot.text,
                                        active.snapshot.occurrences,
                                        activeFindingIndex,
                                        activateFindingGroup,
                                        getFindingLabel
                                    )}
                                </pre>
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
                                                disabled={reviewedCount === active.snapshot.occurrences.length}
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
                                                        onClick={() => focusFinding(index)}
                                                    >
                                                        {label}
                                                    </FluentButton>
                                                    <RadioGroup
                                                        layout="horizontal"
                                                        value={decisions[index] ?? ""}
                                                        disabled={busy}
                                                        aria-label={t("document_library.review_decision_label", { number: index + 1, category })}
                                                        onChange={(_, data) => setDecision(index, data.value as ReviewDecision)}
                                                    >
                                                        <Radio value="accept" label={t("document_library.review_accept")} />
                                                        <Radio value="redact" label={t("document_library.review_redact")} />
                                                    </RadioGroup>
                                                </div>
                                            );
                                        })}
                                        {active.snapshot.occurrences.length === 0 && <Caption1>{t("document_library.review_no_findings")}</Caption1>}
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
                                                        onClick={() => focusFinding(index)}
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
                        </div>
                        {active.snapshot.occurrences.length > 0 && submittedRevision !== active.snapshot.revision && (
                            <Text className={styles.status} role="status">
                                {allDecisionsMade ? t("document_library.review_decisions_ready") : t("document_library.review_decisions_required")}
                            </Text>
                        )}
                    </DialogContent>
                    <DialogActions>
                        {cancelConfirmationOpen ? (
                            <>
                                <Button ref={keepReviewingButton} appearance="secondary" disabled={busy} onClick={() => setCancelConfirmationOpen(false)}>
                                    {t("document_library.review_keep_reviewing")}
                                </Button>
                                <Button
                                    appearance="secondary"
                                    tone="danger"
                                    disabled={busy}
                                    onClick={() => {
                                        setCancelConfirmationOpen(false);
                                        void cancel();
                                    }}
                                >
                                    {t("document_library.review_cancel_confirm")}
                                </Button>
                            </>
                        ) : (
                            <>
                                <Button key="cancel" ref={cancelButton} appearance="secondary" disabled={busy} onClick={() => setCancelConfirmationOpen(true)}>
                                    {t("document_library.review_cancel")}
                                </Button>
                                {isFinalReviewStep && (
                                    <Button key="back" appearance="secondary" disabled={busy} onClick={returnToFindings}>
                                        {t("document_library.review_back")}
                                    </Button>
                                )}
                                {active.snapshot.occurrences.length > 0 && submittedRevision !== active.snapshot.revision && (
                                    <Button key="apply" appearance="secondary" disabled={busy || !allDecisionsMade} onClick={() => void submitDecisions()}>
                                        {t("document_library.review_apply_decisions")}
                                    </Button>
                                )}
                                <Button key="confirm" appearance="primary" disabled={busy || !canConfirm} onClick={() => void confirm()}>
                                    {t("document_library.review_confirm")}
                                </Button>
                            </>
                        )}
                    </DialogActions>
                </DialogBody>
            </DialogSurface>
        </Dialog>
    );

    return { reviewDocument, dialog, isOpen: Boolean(active) };
}
