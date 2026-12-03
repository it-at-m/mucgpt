import { baseKeymap } from "@tiptap/pm/commands";
import { history, redo, undo } from "@tiptap/pm/history";
import { keymap } from "@tiptap/pm/keymap";
import { Schema, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { EditorState, Plugin, TextSelection, type Transaction } from "@tiptap/pm/state";
import { AddMarkStep, RemoveMarkStep } from "@tiptap/pm/transform";
import { EditorView } from "@tiptap/pm/view";
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref } from "react";

import type { SensitiveContentOccurrence } from "../../api/models";
import styles from "./DocumentReviewDialog.module.css";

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
        }
    }
});

type Span = { start: number; end: number; indices: number[] };

// Scanner offsets count Unicode code points. ProseMirror positions count UTF-16
// code units, and the browser editor normalizes line endings to LF.
export function reviewFindingSpans(text: string, occurrences: SensitiveContentOccurrence[]): Span[] {
    if (occurrences.length === 0) return [];
    const characters = Array.from(text);
    const offsets = [0];
    characters.forEach((character, index) => {
        const length = character === "\n" && characters[index - 1] === "\r" ? 0 : character === "\r" ? 1 : character.length;
        offsets.push(offsets[index] + length);
    });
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

function protectedSpans(doc: ProseMirrorNode): Array<{ start: number; end: number }> {
    const spans: Array<{ start: number; end: number; key: string }> = [];
    doc.forEach((node, offset) => {
        const mark = node.marks.find(item => item.type === schema.marks.finding);
        if (!mark) return;
        const key = String(mark.attrs.indices);
        const previous = spans.at(-1);
        if (previous && previous.end === offset && previous.key === key) previous.end += node.nodeSize;
        else spans.push({ start: offset, end: offset + node.nodeSize, key });
    });
    return spans;
}

/** Reject partial changes, including insertion into a finding and replacement. */
export function preservesFindings(transaction: Transaction): boolean {
    return transaction.steps.every((step, index) => {
        if ((step instanceof RemoveMarkStep || step instanceof AddMarkStep) && step.mark.type === schema.marks.finding) return false;
        const spans = protectedSpans(transaction.docs[index]);
        let valid = true;
        step.getMap().forEach((start, end, newStart, newEnd) => {
            for (const span of spans) {
                if (start === end) {
                    if (start > span.start && start < span.end) valid = false;
                } else if (start < span.end && end > span.start) {
                    if (start > span.start || end < span.end || newEnd > newStart) valid = false;
                }
            }
        });
        return valid;
    });
}

export function createReviewEditorState(text: string, occurrences: SensitiveContentOccurrence[], onBlocked: () => void) {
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
    return EditorState.create({
        schema,
        doc: schema.node("doc", null, nodes),
        plugins: [
            new Plugin({
                filterTransaction: transaction => {
                    const allowed = preservesFindings(transaction);
                    if (!allowed) onBlocked();
                    return allowed;
                }
            }),
            history(),
            keymap({
                "Mod-z": undo,
                "Mod-Shift-z": redo,
                "Mod-y": redo,
                Enter: (state, dispatch) => {
                    dispatch?.(state.tr.insertText("\n"));
                    return true;
                }
            }),
            keymap(baseKeymap)
        ]
    });
}

type Props = {
    text: string;
    occurrences: SensitiveContentOccurrence[];
    label: string;
    disabled: boolean;
    onChange: (changes: ReviewTextChange[]) => void;
    onBlocked: () => void;
    onFindingActivate: (indices: number[]) => void;
    ref?: Ref<ReviewTextEditorHandle>;
};

export type ReviewTextEditorHandle = { focusFinding: (index: number) => void };

export type ReviewTextChange = { from: number; to: number; insert: string };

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

export function ReviewTextEditor({ text, occurrences, label, disabled, onChange, onBlocked, onFindingActivate, ref }: Props) {
    const container = useRef<HTMLDivElement>(null);
    const view = useRef<EditorView>(null);
    const callbacks = useRef({ onChange, onBlocked, onFindingActivate });
    useLayoutEffect(() => {
        callbacks.current = { onChange, onBlocked, onFindingActivate };
    }, [onChange, onBlocked, onFindingActivate]);

    useImperativeHandle(
        ref,
        () => ({
            focusFinding(index) {
                const editor = view.current;
                const target = editor?.dom.querySelector<HTMLElement>(`[data-occurrence-indices~="${index}"]`);
                if (!editor || !target) return;
                const from = editor.posAtDOM(target, 0);
                const to = from + (target.textContent?.length ?? 0);
                editor.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)));
                editor.focus();
            }
        }),
        []
    );

    useEffect(() => {
        if (!container.current) return;
        const editor = new EditorView(container.current, {
            state: createReviewEditorState(text, occurrences, () => callbacks.current.onBlocked()),
            attributes: { role: "textbox", "aria-multiline": "true", "aria-readonly": "false", "aria-label": label, class: styles.reviewEditor },
            dispatchTransaction(transaction) {
                const result = editor.state.applyTransaction(transaction);
                if (result.transactions.length === 0) {
                    // Native input and IME may have already mutated the DOM before
                    // ProseMirror detects and rejects the attempted edit.
                    editor.updateState(editor.state);
                    return;
                }
                editor.updateState(result.state);
                const changes = result.transactions.flatMap(reviewTransactionChanges);
                if (changes.length > 0) callbacks.current.onChange(changes);
            },
            handlePaste(editorView, event) {
                const plain = event.clipboardData?.getData("text/plain");
                if (!plain) return true;
                editorView.dispatch(editorView.state.tr.insertText(plain.replace(/\r\n?/g, "\n")));
                return true;
            },
            // Internal drag/drop can otherwise move protected content around the check.
            handleDrop: () => true,
            handleDOMEvents: {
                click(_view, event) {
                    const target = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-occurrence-indices]") : null;
                    if (target && window.getSelection()?.isCollapsed !== false) {
                        callbacks.current.onFindingActivate((target.dataset.occurrenceIndices ?? "").split(" ").map(Number));
                    }
                    return false;
                }
            }
        });
        view.current = editor;
        return () => {
            editor.destroy();
            view.current = null;
        };
        // A new revision remounts the editor; ordinary draft updates must not reset undo or selection.
    }, []);

    useEffect(() => {
        view.current?.setProps({
            editable: () => !disabled,
            attributes: {
                role: "textbox",
                "aria-multiline": "true",
                "aria-readonly": String(disabled),
                "aria-label": label,
                class: styles.reviewEditor
            }
        });
    }, [disabled, label]);

    return <div ref={container} />;
}
