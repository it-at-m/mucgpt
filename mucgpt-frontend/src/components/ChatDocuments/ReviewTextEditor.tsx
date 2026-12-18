import { baseKeymap } from "@tiptap/pm/commands";
import { closeHistory, history, redo, undo, undoDepth } from "@tiptap/pm/history";
import { keymap } from "@tiptap/pm/keymap";
import { Schema, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { EditorState, Plugin, PluginKey, TextSelection, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, EditorView } from "@tiptap/pm/view";
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref } from "react";

import type { SensitiveContentOccurrence } from "../../api/models";
import styles from "./DocumentReviewDialog.module.css";
import {
    findTextMatches,
    GENERIC_REDACTION_TEXT,
    isRedactionMarker,
    normalizedCodePointOffsets,
    parseRedactionMarkerCategories,
    REDACTION_MARKER_PATTERN,
    redactionMarker,
    type ReviewDecision,
    type ReviewTextChange,
    type SurvivingFindingSpan
} from "./reviewRedaction";

const schema = new Schema({
    nodes: { doc: { content: "text*", whitespace: "pre" }, text: {} },
    marks: {
        finding: {
            attrs: { indices: {} },
            inclusive: false,
            parseDOM: [
                {
                    tag: "mark[data-occurrence-indices]",
                    getAttrs: element => {
                        const indices = (element as HTMLElement).getAttribute("data-occurrence-indices");
                        return indices && /^\d+( \d+)*$/.test(indices) ? { indices } : false;
                    }
                }
            ],
            toDOM: mark => ["mark", { class: styles.occurrence, "data-occurrence-indices": mark.attrs.indices }, 0]
        },
        // Ties a manual redaction marker to the exact text it replaced and to the action that created it,
        // so both follow edits and undo history.
        redaction: {
            attrs: { original: {}, group: {} },
            inclusive: false,
            toDOM: () => ["span", 0]
        }
    }
});

type RedactionOrigin = { original: string; group: string };
type RedactionChip = RedactionOrigin & { from: number; to: number };

export type ReviewEditorRedaction = { group: string; originalText: string; count: number };

export function redactTextRange(tr: Transaction, from: number, to: number, replacement: string, group: string): string {
    const original = tr.doc.textBetween(from, to);
    tr.replaceWith(from, to, schema.text(replacement, [schema.marks.redaction.create({ original, group })]));
    return original;
}

/** Returns the origin only when the whole range belongs to manual redactions of one original and one action. */
function redactionAt(doc: ProseMirrorNode, from: number, to: number): RedactionOrigin | undefined {
    if (from >= to || to > doc.content.size) return undefined;
    let origin: RedactionOrigin | undefined;
    let consistent = true;
    doc.nodesBetween(from, to, node => {
        const mark = node.marks.find(item => item.type === schema.marks.redaction);
        if (!mark || (origin && (mark.attrs.original !== origin.original || mark.attrs.group !== origin.group))) consistent = false;
        else origin = { original: String(mark.attrs.original), group: String(mark.attrs.group) };
    });
    return consistent ? origin : undefined;
}

export function redactionOriginalAt(doc: ProseMirrorNode, from: number, to: number): string | undefined {
    return redactionAt(doc, from, to)?.original;
}

function redactionChips(doc: ProseMirrorNode): RedactionChip[] {
    const chips: RedactionChip[] = [];
    const pattern = new RegExp(REDACTION_MARKER_PATTERN.source, REDACTION_MARKER_PATTERN.flags);
    for (const match of doc.textContent.matchAll(pattern)) {
        const from = match.index;
        const to = from + match[0].length;
        const origin = redactionAt(doc, from, to);
        if (origin) chips.push({ ...origin, from, to });
    }
    return chips;
}

/** Manual redactions still present in the document, grouped by the action that created them. */
export function summarizeRedactions(doc: ProseMirrorNode): ReviewEditorRedaction[] {
    const groups = new Map<string, ReviewEditorRedaction>();
    for (const chip of redactionChips(doc)) {
        const entry = groups.get(chip.group);
        if (entry) entry.count += 1;
        else groups.set(chip.group, { group: chip.group, originalText: chip.original, count: 1 });
    }
    return [...groups.values()];
}

function restoreChips(tr: Transaction, chips: RedactionChip[]): number {
    for (const chip of [...chips].sort((left, right) => right.from - left.from)) {
        tr.replaceWith(chip.from, chip.to, schema.text(chip.original));
    }
    return chips.length;
}

export function restoreRedactionGroup(tr: Transaction, group: string): number {
    return restoreChips(
        tr,
        redactionChips(tr.doc).filter(chip => chip.group === group)
    );
}

export function restoreRedactionAt(tr: Transaction, from: number, to: number): boolean {
    const origin = redactionAt(tr.doc, from, to);
    return origin ? restoreChips(tr, [{ ...origin, from, to }]) > 0 : false;
}

type Span = { start: number; end: number; indices: number[] };

export type ReviewEditorSelection = {
    from: number;
    to: number;
    text: string;
    rect: DOMRect;
    matchCount: number;
};

export type ReviewEditorFindingClick = {
    indices: number[];
    rect: DOMRect;
};

export type ReviewEditorRedactedChipClick = {
    from: number;
    to: number;
    marker: string;
    originalText?: string;
    rect: DOMRect;
};

export type ReviewEditorSearchMatchHover = {
    index: number;
    from: number;
    to: number;
    text: string;
    matchCount: number;
    rect: DOMRect;
};

type DecorationMeta = {
    decisions: Record<number, ReviewDecision>;
    occurrences: SensitiveContentOccurrence[];
    activeIndices: Set<number>;
    searchQuery: string;
    activeSearchIndex: number;
    formatRedactionLabel?: (categories: string[]) => string;
};

const decorationPluginKey = new PluginKey<DecorationMeta>("reviewDecorations");

// Scanner offsets count Unicode code points. ProseMirror positions count UTF-16
// code units, and the browser editor normalizes line endings to LF.
export function reviewFindingSpans(text: string, occurrences: SensitiveContentOccurrence[]): Span[] {
    if (occurrences.length === 0) return [];
    const offsets = normalizedCodePointOffsets(text);
    const spans = occurrences
        .map((occurrence, index) => ({ start: offsets[occurrence.start], end: offsets[occurrence.end], indices: [index] }))
        .sort((a, b) => a.start - b.start || a.end - b.end);
    return spans.reduce<Span[]>((merged, span) => {
        const previous = merged.at(-1);
        if (previous && span.start < previous.end) {
            previous.end = Math.max(previous.end, span.end);
            previous.indices.push(...span.indices);
        } else if (span.end > span.start) merged.push(span);
        return merged;
    }, []);
}

export function getSurvivingFindingSpans(doc: ProseMirrorNode): SurvivingFindingSpan[] {
    const spans: SurvivingFindingSpan[] = [];
    doc.forEach((node, offset) => {
        const mark = node.marks.find(item => item.type === schema.marks.finding);
        if (!mark) return;
        const indices = String(mark.attrs.indices)
            .split(" ")
            .map(Number)
            .filter(index => !Number.isNaN(index));
        const previous = spans.at(-1);
        if (previous && previous.to === offset && previous.indices.join(" ") === indices.join(" ")) {
            previous.to += node.nodeSize;
        } else {
            spans.push({ from: offset, to: offset + node.nodeSize, indices });
        }
    });
    return spans;
}

export function getActiveFindingIndices(doc: ProseMirrorNode): Set<number> {
    const active = new Set<number>();
    for (const span of getSurvivingFindingSpans(doc)) {
        for (const index of span.indices) active.add(index);
    }
    return active;
}

/**
 * Builds reverse-ordered editor changes that replace every still-intact finding
 * marked `"redact"` with its typed placeholder, so `applyReviewTextChanges`
 * preserves mixed source line endings.
 */
export function buildFindingRedactionChanges(
    doc: ProseMirrorNode,
    occurrences: SensitiveContentOccurrence[],
    decisions: Record<number, ReviewDecision>
): ReviewTextChange[] {
    const spans = getSurvivingFindingSpans(doc);
    const changes: ReviewTextChange[] = [];
    for (let index = spans.length - 1; index >= 0; index -= 1) {
        const span = spans[index];
        if (!span.indices.some(item => decisions[item] === "redact")) continue;
        const categories = span.indices.map(item => occurrences[item]?.category).filter((cat): cat is SensitiveContentOccurrence["category"] => Boolean(cat));
        changes.push({ from: span.from, to: span.to, insert: redactionMarker(categories) });
    }
    return changes;
}

function buildDecorations(doc: ProseMirrorNode, meta: DecorationMeta): DecorationSet {
    const decorations: Decoration[] = [];
    const findingSpans = getSurvivingFindingSpans(doc);

    for (const span of findingSpans) {
        const hasRedact = span.indices.some(index => meta.decisions[index] === "redact");
        const allAccepted = !hasRedact && span.indices.every(index => meta.decisions[index] === "accept");
        const isActive = span.indices.some(index => meta.activeIndices.has(index));
        const categories = span.indices
            .map(index => meta.occurrences[index]?.category)
            .filter((cat): cat is SensitiveContentOccurrence["category"] => Boolean(cat));

        const stateClass = hasRedact ? styles.occurrenceRedacted : allAccepted ? styles.occurrenceAccepted : styles.occurrenceOpen;
        const attrs: Record<string, string> = {
            class: isActive ? `${stateClass} ${styles.occurrenceActive}` : stateClass,
            "data-decision": hasRedact ? "redact" : allAccepted ? "accept" : "open"
        };
        if (isActive) {
            attrs["aria-current"] = "location";
        }
        if (hasRedact) {
            attrs["data-redaction-label"] = meta.formatRedactionLabel ? meta.formatRedactionLabel(categories) : redactionMarker(categories);
        }
        decorations.push(Decoration.inline(span.from, span.to, attrs));
    }

    const fullText = doc.textContent;

    // Style literal `[REDACTED]` and `[REDACTED: ...]` markers as crisp inline chips
    REDACTION_MARKER_PATTERN.lastIndex = 0;
    let markerMatch: RegExpExecArray | null;
    while ((markerMatch = REDACTION_MARKER_PATTERN.exec(fullText)) !== null) {
        const from = markerMatch.index;
        const to = from + markerMatch[0].length;
        const markerCategories = parseRedactionMarkerCategories(markerMatch[0]);
        decorations.push(
            Decoration.inline(from, to, {
                class: styles.redactedChip,
                "data-redacted-chip": "true",
                "data-redaction-label": meta.formatRedactionLabel ? meta.formatRedactionLabel(markerCategories) : markerMatch[0],
                "data-chip-from": String(from),
                "data-chip-to": String(to)
            })
        );
    }

    // Highlight live search matches
    if (meta.searchQuery.trim()) {
        const matches = findTextMatches(fullText, meta.searchQuery);
        matches.forEach((match, index) => {
            const isCurrent = index === meta.activeSearchIndex;
            decorations.push(
                Decoration.inline(
                    match.from,
                    match.to,
                    isCurrent
                        ? {
                              class: `${styles.searchMatch} ${styles.searchMatchActive}`,
                              "data-search-match": String(index),
                              "data-search-from": String(match.from),
                              "data-search-to": String(match.to),
                              "aria-current": "location"
                          }
                        : {
                              class: styles.searchMatch,
                              "data-search-match": String(index),
                              "data-search-from": String(match.from),
                              "data-search-to": String(match.to)
                          }
                )
            );
        });
    }

    return DecorationSet.create(doc, decorations);
}

/**
 * When a user directly edits text inside a finding mark, remove that finding mark
 * from the modified range so stale marks never stay attached to unrelated text.
 */
function stripModifiedFindingMarksPlugin() {
    return new Plugin({
        appendTransaction(transactions, oldState, newState) {
            const docChanged = transactions.some(tr => tr.docChanged);
            if (!docChanged) return null;

            const tr = newState.tr;
            let modified = false;

            const oldFindingSpans = new Map<string, string>();
            oldState.doc.forEach(node => {
                const mark = node.marks.find(item => item.type === schema.marks.finding);
                if (!mark) return;
                const key = String(mark.attrs.indices);
                oldFindingSpans.set(key, (oldFindingSpans.get(key) ?? "") + (node.text ?? ""));
            });

            const newFindingSpans = new Map<string, { text: string; ranges: Array<{ from: number; to: number }> }>();
            newState.doc.forEach((node, offset) => {
                const mark = node.marks.find(item => item.type === schema.marks.finding);
                if (!mark) return;
                const key = String(mark.attrs.indices);
                const entry = newFindingSpans.get(key) ?? { text: "", ranges: [] };
                entry.text += node.text ?? "";
                entry.ranges.push({ from: offset, to: offset + node.nodeSize });
                newFindingSpans.set(key, entry);
            });

            for (const [key, entry] of newFindingSpans.entries()) {
                const previousText = oldFindingSpans.get(key);
                if (previousText !== undefined && entry.text !== previousText) {
                    for (const range of entry.ranges) {
                        tr.removeMark(range.from, range.to, schema.marks.finding);
                        modified = true;
                    }
                }
            }

            return modified ? tr : null;
        }
    });
}

export function createReviewEditorState(
    text: string,
    occurrences: SensitiveContentOccurrence[],
    initialMeta?: Partial<DecorationMeta>,
    historyKeyHandlers?: { onUndo?: () => boolean; onRedo?: () => boolean }
): EditorState {
    const normalized = text.replace(/\r\n?/g, "\n");
    const spans = reviewFindingSpans(text, occurrences);
    const nodes: ProseMirrorNode[] = [];
    let cursor = 0;
    for (const span of spans) {
        if (span.start > cursor) nodes.push(schema.text(normalized.slice(cursor, span.start)));
        nodes.push(schema.text(normalized.slice(span.start, span.end), [schema.marks.finding.create({ indices: span.indices.join(" ") })]));
        cursor = span.end;
    }
    if (cursor < normalized.length) nodes.push(schema.text(normalized.slice(cursor)));

    const defaultMeta: DecorationMeta = {
        decisions: initialMeta?.decisions ?? {},
        occurrences,
        activeIndices: initialMeta?.activeIndices ?? new Set<number>(),
        searchQuery: initialMeta?.searchQuery ?? "",
        activeSearchIndex: initialMeta?.activeSearchIndex ?? 0,
        formatRedactionLabel: initialMeta?.formatRedactionLabel
    };

    const deleteAdjacentRedactionChip = (direction: "backward" | "forward") => (state: EditorState, dispatch?: (tr: Transaction) => void) => {
        if (!state.selection.empty) return false;
        const pos = state.selection.from;
        const fullText = state.doc.textContent;
        REDACTION_MARKER_PATTERN.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = REDACTION_MARKER_PATTERN.exec(fullText)) !== null) {
            const from = match.index;
            const to = from + match[0].length;
            const hit = direction === "backward" ? pos > from && pos <= to : pos >= from && pos < to;
            if (hit) {
                dispatch?.(state.tr.delete(from, to));
                return true;
            }
        }
        return false;
    };

    return EditorState.create({
        schema,
        doc: schema.node("doc", null, nodes),
        plugins: [
            new Plugin<DecorationMeta>({
                key: decorationPluginKey,
                state: {
                    init: () => defaultMeta,
                    apply(tr, prev) {
                        const updated = tr.getMeta(decorationPluginKey) as Partial<DecorationMeta> | undefined;
                        return updated ? { ...prev, ...updated } : prev;
                    }
                },
                props: {
                    decorations(state) {
                        const meta = decorationPluginKey.getState(state);
                        return meta ? buildDecorations(state.doc, meta) : DecorationSet.empty;
                    }
                }
            }),
            stripModifiedFindingMarksPlugin(),
            history(),
            keymap({
                "Mod-z": (state, dispatch, editorView) => {
                    if (historyKeyHandlers?.onUndo) return historyKeyHandlers.onUndo();
                    return undo(state, dispatch, editorView);
                },
                "Mod-Shift-z": (state, dispatch, editorView) => {
                    if (historyKeyHandlers?.onRedo) return historyKeyHandlers.onRedo();
                    return redo(state, dispatch, editorView);
                },
                "Mod-y": (state, dispatch, editorView) => {
                    if (historyKeyHandlers?.onRedo) return historyKeyHandlers.onRedo();
                    return redo(state, dispatch, editorView);
                },
                Backspace: deleteAdjacentRedactionChip("backward"),
                Delete: deleteAdjacentRedactionChip("forward"),
                Enter: (state, dispatch) => {
                    dispatch?.(state.tr.insertText("\n"));
                    return true;
                }
            }),
            keymap(baseKeymap)
        ]
    });
}

/** Coordinates are relative to each successive step, in normalized UTF-16 text. */
export function reviewTransactionChanges(transaction: Transaction): ReviewTextChange[] {
    const changes: ReviewTextChange[] = [];
    transaction.steps.forEach((step, index) => {
        const nextDoc = transaction.docs[index + 1] ?? transaction.doc;
        const stepChanges: ReviewTextChange[] = [];
        step.getMap().forEach((from, to, newFrom, newTo) => {
            stepChanges.push({ from, to, insert: nextDoc.textBetween(newFrom, newTo) });
        });
        changes.push(...stepChanges.reverse());
    });
    return changes;
}

export type ReviewTextEditorHandle = {
    focusFinding: (index: number, focusEditor?: boolean) => DOMRect | null;
    focusSearchMatch: (matchIndex: number) => void;
    undo: () => boolean;
    redo: () => boolean;
    closeHistoryGroup: () => void;
    redactRange: (from: number, to: number, replacement?: string) => string | null;
    redactAllMatches: (query: string, replacement?: string) => number;
    restoreRedaction: (from: number, to: number) => boolean;
    restoreRedactionGroup: (group: string) => number;
    getFindingRedactionChanges: (decisions: Record<number, ReviewDecision>) => ReviewTextChange[];
    getSurvivingFindingSpans: () => SurvivingFindingSpan[];
};

type Props = {
    text: string;
    occurrences: SensitiveContentOccurrence[];
    decisions: Record<number, ReviewDecision>;
    activeFindingIndices: number[];
    searchQuery: string;
    activeSearchIndex: number;
    formatRedactionLabel?: (categories: string[]) => string;
    label: string;
    disabled: boolean;
    onChange: (changes: ReviewTextChange[], activeIndices: Set<number>) => void;
    onHistoryPush?: () => void;
    onUndoRequest?: () => boolean;
    onRedoRequest?: () => boolean;
    onFindingClick: (payload: ReviewEditorFindingClick) => void;
    onSelectionChange?: (selection: ReviewEditorSelection | null) => void;
    onRedactedChipClick?: (payload: ReviewEditorRedactedChipClick) => void;
    onSearchMatchHover?: (payload: ReviewEditorSearchMatchHover | null) => void;
    onSearchMatchClick?: (index: number) => void;
    onRedactionsChange?: (redactions: ReviewEditorRedaction[]) => void;
    ref?: Ref<ReviewTextEditorHandle>;
};

export function ReviewTextEditor({
    text,
    occurrences,
    decisions,
    activeFindingIndices,
    searchQuery,
    activeSearchIndex,
    formatRedactionLabel,
    label,
    disabled,
    onChange,
    onHistoryPush,
    onUndoRequest,
    onRedoRequest,
    onFindingClick,
    onSelectionChange,
    onRedactedChipClick,
    onSearchMatchHover,
    onSearchMatchClick,
    onRedactionsChange,
    ref
}: Props) {
    const container = useRef<HTMLDivElement>(null);
    const view = useRef<EditorView>(null);
    const occurrencesRef = useRef(occurrences);
    const replayingHistoryRef = useRef(false);
    const callbacks = useRef({
        onChange,
        onHistoryPush,
        onUndoRequest,
        onRedoRequest,
        onFindingClick,
        onSelectionChange,
        onRedactedChipClick,
        onSearchMatchHover,
        onSearchMatchClick,
        onRedactionsChange
    });

    useLayoutEffect(() => {
        occurrencesRef.current = occurrences;
        callbacks.current = {
            onChange,
            onHistoryPush,
            onUndoRequest,
            onRedoRequest,
            onFindingClick,
            onSelectionChange,
            onRedactedChipClick,
            onSearchMatchHover,
            onSearchMatchClick,
            onRedactionsChange
        };
    }, [
        occurrences,
        onChange,
        onHistoryPush,
        onUndoRequest,
        onRedoRequest,
        onFindingClick,
        onSelectionChange,
        onRedactedChipClick,
        onSearchMatchHover,
        onSearchMatchClick,
        onRedactionsChange
    ]);

    const emitSelection = (editor: EditorView) => {
        const { from, to, empty } = editor.state.selection;
        if (empty || to - from < 2) {
            callbacks.current.onSelectionChange?.(null);
            return;
        }
        const selected = editor.state.doc.textBetween(from, to).trim();
        if (selected.length < 2 || isRedactionMarker(selected)) {
            callbacks.current.onSelectionChange?.(null);
            return;
        }
        // Don't offer manual selection redaction when the exact selection is just a single automatic finding
        let insideOnlyFinding = true;
        editor.state.doc.nodesBetween(from, to, node => {
            if (!node.marks.some(mark => mark.type === schema.marks.finding)) {
                insideOnlyFinding = false;
            }
        });
        if (insideOnlyFinding) {
            callbacks.current.onSelectionChange?.(null);
            return;
        }
        const domSelection = window.getSelection();
        if (!domSelection || domSelection.rangeCount === 0) {
            callbacks.current.onSelectionChange?.(null);
            return;
        }
        const rect = domSelection.getRangeAt(0).getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) {
            callbacks.current.onSelectionChange?.(null);
            return;
        }
        const matchCount = findTextMatches(editor.state.doc.textContent, selected).length;
        callbacks.current.onSelectionChange?.({ from, to, text: selected, rect, matchCount });
    };

    useImperativeHandle(
        ref,
        () => ({
            focusFinding(index, focusEditor = false) {
                const editor = view.current;
                const target = editor?.dom.querySelector<HTMLElement>(`[data-occurrence-indices~="${index}"]`);
                if (!editor || !target) return null;
                target.scrollIntoView?.({ block: "center", behavior: "auto" });
                try {
                    const from = editor.posAtDOM(target, 0);
                    const to = Math.min(editor.state.doc.content.size, from + (target.textContent?.length ?? 0));
                    editor.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)));
                    if (focusEditor) editor.focus();
                } catch {
                    // Position lookup can fail in synthetic environments; scrolling still succeeded.
                }
                return target.getBoundingClientRect();
            },
            focusSearchMatch(matchIndex) {
                const editor = view.current;
                const target = editor?.dom.querySelector<HTMLElement>(`[data-search-match="${matchIndex}"]`);
                target?.scrollIntoView?.({ block: "center", behavior: "auto" });
            },
            undo() {
                const editor = view.current;
                if (!editor) return false;
                replayingHistoryRef.current = true;
                try {
                    return undo(editor.state, tr => editor.dispatch(tr));
                } finally {
                    replayingHistoryRef.current = false;
                }
            },
            redo() {
                const editor = view.current;
                if (!editor) return false;
                replayingHistoryRef.current = true;
                try {
                    return redo(editor.state, tr => editor.dispatch(tr));
                } finally {
                    replayingHistoryRef.current = false;
                }
            },
            closeHistoryGroup() {
                const editor = view.current;
                if (!editor) return;
                editor.dispatch(closeHistory(editor.state.tr));
            },
            redactRange(from, to, replacement = GENERIC_REDACTION_TEXT) {
                const editor = view.current;
                if (!editor || from >= to || to > editor.state.doc.content.size) return null;
                const tr = editor.state.tr;
                const original = redactTextRange(tr, from, to, replacement, crypto.randomUUID());
                editor.dispatch(tr);
                callbacks.current.onSelectionChange?.(null);
                return original;
            },
            redactAllMatches(query, replacement = GENERIC_REDACTION_TEXT) {
                const editor = view.current;
                if (!editor) return 0;
                const matches = findTextMatches(editor.state.doc.textContent, query);
                if (matches.length === 0) return 0;
                const tr = editor.state.tr;
                const group = crypto.randomUUID();
                for (let index = matches.length - 1; index >= 0; index -= 1) {
                    const match = matches[index];
                    redactTextRange(tr, match.from, match.to, replacement, group);
                }
                editor.dispatch(tr);
                callbacks.current.onSelectionChange?.(null);
                return matches.length;
            },
            restoreRedaction(from, to) {
                const editor = view.current;
                if (!editor) return false;
                const tr = editor.state.tr;
                if (!restoreRedactionAt(tr, from, to)) return false;
                editor.dispatch(tr);
                return true;
            },
            restoreRedactionGroup(group) {
                const editor = view.current;
                if (!editor) return 0;
                const tr = editor.state.tr;
                const count = restoreRedactionGroup(tr, group);
                if (count > 0) editor.dispatch(tr);
                return count;
            },
            getFindingRedactionChanges(currentDecisions) {
                const editor = view.current;
                if (!editor) return [];
                return buildFindingRedactionChanges(editor.state.doc, occurrencesRef.current, currentDecisions);
            },
            getSurvivingFindingSpans() {
                const editor = view.current;
                if (!editor) return [];
                return getSurvivingFindingSpans(editor.state.doc);
            }
        }),
        [text]
    );

    useEffect(() => {
        if (!container.current) return;
        const editor = new EditorView(container.current, {
            state: createReviewEditorState(
                text,
                occurrences,
                {
                    decisions,
                    activeIndices: new Set(activeFindingIndices),
                    searchQuery,
                    activeSearchIndex,
                    formatRedactionLabel
                },
                {
                    onUndo: () => (callbacks.current.onUndoRequest ? callbacks.current.onUndoRequest() : false),
                    onRedo: () => (callbacks.current.onRedoRequest ? callbacks.current.onRedoRequest() : false)
                }
            ),
            attributes: {
                role: "textbox",
                "aria-multiline": "true",
                "aria-readonly": String(disabled),
                "aria-label": label,
                spellcheck: "false",
                class: styles.reviewEditor
            },
            dispatchTransaction(transaction) {
                const prevDepth = undoDepth(editor.state);
                const result = editor.state.applyTransaction(transaction);
                editor.updateState(result.state);
                const changes = result.transactions.flatMap(reviewTransactionChanges);
                if (changes.length > 0) {
                    if (!replayingHistoryRef.current && undoDepth(result.state) > prevDepth) {
                        callbacks.current.onHistoryPush?.();
                    }
                    callbacks.current.onChange(changes, getActiveFindingIndices(result.state.doc));
                    callbacks.current.onRedactionsChange?.(summarizeRedactions(result.state.doc));
                    callbacks.current.onSelectionChange?.(null);
                }
            },
            handlePaste(editorView, event) {
                const plain = event.clipboardData?.getData("text/plain");
                if (!plain) return true;
                editorView.dispatch(editorView.state.tr.insertText(plain.replace(/\r\n?/g, "\n")));
                return true;
            },
            handleDOMEvents: {
                mouseover(editorView, event) {
                    const targetElement = event.target instanceof Element ? event.target : null;
                    if (!targetElement) return false;

                    const matchEl = targetElement.closest<HTMLElement>("[data-search-match]");
                    if (!matchEl || targetElement.closest("[data-redacted-chip]")) return false;

                    const from = Number(matchEl.dataset.searchFrom);
                    const to = Number(matchEl.dataset.searchTo);
                    const index = Number(matchEl.dataset.searchMatch);
                    if (Number.isNaN(from) || Number.isNaN(to) || Number.isNaN(index) || to <= from) return false;

                    const safeFrom = Math.max(0, Math.min(from, editorView.state.doc.content.size));
                    const safeTo = Math.max(safeFrom, Math.min(to, editorView.state.doc.content.size));
                    if (safeTo <= safeFrom) return false;

                    const text = editorView.state.doc.textBetween(safeFrom, safeTo);
                    const matchCount = findTextMatches(editorView.state.doc.textContent, text).length;
                    callbacks.current.onSearchMatchHover?.({
                        index,
                        from: safeFrom,
                        to: safeTo,
                        text,
                        matchCount,
                        rect: matchEl.getBoundingClientRect()
                    });
                    return false;
                },
                mouseout(_editorView, event) {
                    const targetElement = event.target instanceof Element ? event.target : null;
                    const matchEl = targetElement?.closest<HTMLElement>("[data-search-match]");
                    if (!matchEl) return false;

                    const related = event.relatedTarget instanceof Element ? event.relatedTarget : null;
                    if (related?.closest<HTMLElement>("[data-search-match]") === matchEl) return false;

                    callbacks.current.onSearchMatchHover?.(null);
                    return false;
                },
                click(editorView, event) {
                    const targetElement = event.target instanceof Element ? event.target : null;
                    if (!targetElement) return false;

                    const chipEl = targetElement.closest<HTMLElement>("[data-redacted-chip]");
                    if (chipEl && window.getSelection()?.isCollapsed !== false) {
                        const from = Number(chipEl.dataset.chipFrom);
                        const to = Number(chipEl.dataset.chipTo);
                        if (!Number.isNaN(from) && !Number.isNaN(to)) {
                            callbacks.current.onRedactedChipClick?.({
                                from,
                                to,
                                marker: chipEl.textContent ?? GENERIC_REDACTION_TEXT,
                                originalText: redactionOriginalAt(editorView.state.doc, from, to),
                                rect: chipEl.getBoundingClientRect()
                            });
                        }
                        return false;
                    }

                    const findingEl = targetElement.closest<HTMLElement>("[data-occurrence-indices]");
                    if (findingEl && window.getSelection()?.isCollapsed !== false) {
                        const indices = (findingEl.dataset.occurrenceIndices ?? "")
                            .split(" ")
                            .map(Number)
                            .filter(index => !Number.isNaN(index));
                        const isRedacted =
                            findingEl.closest('[data-decision="redact"]') !== null ||
                            findingEl.querySelector('[data-decision="redact"]') !== null;
                        if (!isRedacted) {
                            try {
                                const from = editorView.posAtDOM(findingEl, 0);
                                const to = Math.min(editorView.state.doc.content.size, from + (findingEl.textContent?.length ?? 0));
                                if (to > from) {
                                    editorView.dispatch(editorView.state.tr.setSelection(TextSelection.create(editorView.state.doc, from, to)));
                                    editorView.focus();
                                }
                            } catch {
                                // Ignore DOM offset errors if the node is mid-update
                            }
                        }
                        callbacks.current.onFindingClick({ indices, rect: findingEl.getBoundingClientRect() });
                        return false;
                    }

                    const matchEl = targetElement.closest<HTMLElement>("[data-search-match]");
                    if (matchEl && window.getSelection()?.isCollapsed !== false) {
                        const from = Number(matchEl.dataset.searchFrom);
                        const to = Number(matchEl.dataset.searchTo);
                        const index = Number(matchEl.dataset.searchMatch);
                        if (!Number.isNaN(from) && !Number.isNaN(to) && to > from) {
                            const safeFrom = Math.max(0, Math.min(from, editorView.state.doc.content.size));
                            const safeTo = Math.max(safeFrom, Math.min(to, editorView.state.doc.content.size));
                            if (safeTo > safeFrom) {
                                editorView.dispatch(editorView.state.tr.setSelection(TextSelection.create(editorView.state.doc, safeFrom, safeTo)));
                                editorView.focus();
                            }
                            if (!Number.isNaN(index)) callbacks.current.onSearchMatchClick?.(index);
                            return true;
                        }
                    }

                    return false;
                },
                mouseup(editorView) {
                    window.requestAnimationFrame(() => emitSelection(editorView));
                    return false;
                },
                keyup(editorView, event) {
                    if (event.shiftKey || event.key === "ArrowLeft" || event.key === "ArrowRight" || event.key === "ArrowUp" || event.key === "ArrowDown") {
                        window.requestAnimationFrame(() => emitSelection(editorView));
                    }
                    return false;
                }
            }
        });
        view.current = editor;
        replayingHistoryRef.current = false;
        return () => {
            editor.destroy();
            view.current = null;
        };
        // A new revision or seed remounts the editor; ordinary draft updates must not reset undo or selection.
    }, []);

    // Push decoration updates (decisions, active finding, search highlights) without remounting
    useEffect(() => {
        const editor = view.current;
        if (!editor) return;
        const meta: DecorationMeta = {
            decisions,
            occurrences,
            activeIndices: new Set(activeFindingIndices),
            searchQuery,
            activeSearchIndex,
            formatRedactionLabel
        };
        editor.dispatch(editor.state.tr.setMeta(decorationPluginKey, meta));
    }, [decisions, occurrences, activeFindingIndices, searchQuery, activeSearchIndex, formatRedactionLabel]);

    useEffect(() => {
        view.current?.setProps({
            editable: () => !disabled,
            attributes: {
                role: "textbox",
                "aria-multiline": "true",
                "aria-readonly": String(disabled),
                "aria-label": label,
                spellcheck: "false",
                class: styles.reviewEditor
            }
        });
    }, [disabled, label]);

    return <div ref={container} />;
}

export type { ReviewTextChange };
