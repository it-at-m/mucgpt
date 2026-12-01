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
    MessageBarBody,
    Radio,
    RadioGroup,
    Subtitle2,
    Text
} from "@fluentui/react-components";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { cancelDocumentReviewApi, confirmDocumentReviewApi, startDocumentReviewApi, submitDocumentReviewDecisionsApi } from "../../api/documents-client";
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

const renderReviewedText = (text: string, occurrences: SensitiveContentOccurrence[]) => {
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
            <mark className={styles.occurrence} data-occurrence-indices={chunk.indices.join(" ")} key={`${chunk.start}-${chunk.end}`} tabIndex={-1}>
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
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);
    const textRegion = useRef<HTMLDivElement>(null);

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
        setDecisions({});
        setSubmittedRevision(undefined);
        setError(false);
        setBusy(false);
    }, []);

    const setDecision = (index: number, decision: ReviewDecision) => {
        setDecisions(current => ({ ...current, [index]: decision }));
    };

    const submitDecisions = async () => {
        if (!active) return;
        const reviewDecisions: DocumentReviewDecision[] = active.snapshot.occurrences.map((_, index) => ({
            occurrence_index: index,
            decision: decisions[index] ?? "accept"
        }));
        setBusy(true);
        setError(false);
        try {
            const next = await submitDocumentReviewDecisionsApi(active.snapshot.id, active.snapshot.revision, reviewDecisions);
            const redacted = reviewDecisions.some(decision => decision.decision === "redact");
            setActive({ ...active, snapshot: next });
            setDecisions({});
            setSubmittedRevision(!redacted ? next.revision : next.occurrences.length === 0 ? next.revision : undefined);
        } catch {
            setError(true);
        } finally {
            setBusy(false);
        }
    };

    const confirm = async () => {
        if (!active) return;
        setBusy(true);
        setError(false);
        try {
            const document = await confirmDocumentReviewApi(active.snapshot.id, active.snapshot.revision);
            finish(document);
        } catch {
            setError(true);
            setBusy(false);
        }
    };

    const cancel = async () => {
        if (!active) return;
        setBusy(true);
        setError(false);
        try {
            await cancelDocumentReviewApi(active.snapshot.id);
            finish(null);
        } catch {
            setError(true);
            setBusy(false);
        }
    };

    const allDecisionsMade = Boolean(active) && active!.snapshot.occurrences.every((_, index) => decisions[index] !== undefined);
    const canConfirm = Boolean(active) && (active!.snapshot.occurrences.length === 0 || submittedRevision === active!.snapshot.revision);

    const dialog = active && (
        <Dialog
            open
            modalType="modal"
            onOpenChange={(event, data) => {
                if (!data.open) event.preventDefault();
            }}
        >
            <DialogSurface className={styles.dialog}>
                <DialogBody className={styles.dialogBody}>
                    <DialogTitle>{t("document_library.review_title", { name: active.snapshot.filename })}</DialogTitle>
                    <DialogContent className={styles.content}>
                        <Body1>{t("document_library.review_intro")}</Body1>
                        {active.snapshot.redacted && (
                            <MessageBar intent="success" className={styles.notice}>
                                <MessageBarBody>{t("document_library.review_redacted_notice")}</MessageBarBody>
                            </MessageBar>
                        )}
                        {error && (
                            <MessageBar intent="error" className={styles.notice}>
                                <MessageBarBody>{t("document_library.review_error")}</MessageBarBody>
                            </MessageBar>
                        )}
                        <div className={styles.reviewLayout}>
                            <div className={styles.textRegion} ref={textRegion} role="region" aria-label={t("document_library.review_text_label")} tabIndex={0}>
                                <pre>{renderReviewedText(active.snapshot.text, active.snapshot.occurrences)}</pre>
                            </div>
                            <section className={styles.findings} aria-labelledby="document-review-findings-title">
                                <Subtitle2 as="h3" id="document-review-findings-title">
                                    {t("document_library.review_findings", { count: active.snapshot.occurrences.length })}
                                </Subtitle2>
                                {active.snapshot.occurrences.map((occurrence, index) => {
                                    const category = t(`document_library.guardrails_category_${occurrence.category}`);
                                    const label = t("document_library.review_occurrence", { number: index + 1, category });
                                    return (
                                        <div className={styles.finding} key={`${occurrence.start}-${occurrence.end}-${index}`}>
                                            <FluentButton
                                                appearance="subtle"
                                                className={styles.locationButton}
                                                onClick={() => {
                                                    const target = textRegion.current?.querySelector<HTMLElement>(`[data-occurrence-indices~="${index}"]`);
                                                    target?.focus();
                                                    target?.scrollIntoView({ block: "center" });
                                                }}
                                            >
                                                {label}
                                            </FluentButton>
                                            <RadioGroup
                                                layout="horizontal"
                                                value={decisions[index] ?? ""}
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
                            </section>
                        </div>
                        {active.snapshot.occurrences.length > 0 && submittedRevision !== active.snapshot.revision && (
                            <Text className={styles.status} role="status">
                                {allDecisionsMade ? t("document_library.review_decisions_ready") : t("document_library.review_decisions_required")}
                            </Text>
                        )}
                    </DialogContent>
                    <DialogActions>
                        <Button appearance="secondary" disabled={busy} onClick={() => void cancel()}>
                            {t("document_library.review_cancel")}
                        </Button>
                        {active.snapshot.occurrences.length > 0 && submittedRevision !== active.snapshot.revision && (
                            <Button appearance="secondary" disabled={busy || !allDecisionsMade} onClick={() => void submitDecisions()}>
                                {t("document_library.review_apply_decisions")}
                            </Button>
                        )}
                        <Button appearance="primary" disabled={busy || !canConfirm} onClick={() => void confirm()}>
                            {t("document_library.review_confirm")}
                        </Button>
                    </DialogActions>
                </DialogBody>
            </DialogSurface>
        </Dialog>
    );

    return { reviewDocument, dialog, isOpen: Boolean(active) };
}
