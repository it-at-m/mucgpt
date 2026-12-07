// @vitest-environment jsdom
import { redo, undo } from "@tiptap/pm/history";
import { DOMParser } from "@tiptap/pm/model";
import { expect, it, vi } from "vitest";

import type { SensitiveContentOccurrence } from "../../api/models";
import { createReviewEditorState, reviewFindingSpans, reviewTransactionChanges } from "./ReviewTextEditor";
import { applyReviewTextChanges } from "./useDocumentReview";

const occurrence = (start: number, end: number): SensitiveContentOccurrence => ({
    category: "email",
    kind: "pii",
    confidence: "certain",
    start,
    end,
    provenance: { guardrail: "sensitive_content", detector: "email" }
});

it("maps code point offsets through emoji and mixed line endings", () => {
    expect(reviewFindingSpans("😀\r\nemail\rphone", [occurrence(3, 8), occurrence(9, 14)])).toEqual([
        { start: 3, end: 8, indices: [0] },
        { start: 9, end: 14, indices: [1] }
    ]);
});

it("blocks partial deletion, replacement and insertion while allowing whole deletion", () => {
    const blocked = vi.fn();
    let state = createReviewEditorState("a email z", [occurrence(2, 7)], blocked);
    for (const transaction of [state.tr.delete(2, 4), state.tr.insertText("x", 4), state.tr.insertText("x", 2, 7)]) {
        expect(state.applyTransaction(transaction).transactions).toHaveLength(0);
    }
    expect(blocked).toHaveBeenCalledTimes(3);
    state = state.apply(state.tr.delete(2, 7));
    expect(state.doc.textContent).toBe("a  z");
});

it("treats overlapping findings as one protected span but keeps adjacent findings separate", () => {
    const blocked = vi.fn();
    const state = createReviewEditorState("abcdefgh", [occurrence(0, 3), occurrence(2, 5), occurrence(5, 8)], blocked);
    expect(state.applyTransaction(state.tr.delete(0, 3)).transactions).toHaveLength(0);
    expect(state.applyTransaction(state.tr.delete(0, 5)).state.doc.textContent).toBe("fgh");
    expect(state.applyTransaction(state.tr.delete(5, 8)).state.doc.textContent).toBe("abcde");
});

it("restores protected findings on undo and preserves protection on redo", () => {
    const blocked = vi.fn();
    let state = createReviewEditorState("email", [occurrence(0, 5)], blocked);
    state = state.apply(state.tr.delete(0, 5));
    expect(
        undo(state, transaction => {
            state = state.apply(transaction);
        })
    ).toBe(true);
    expect(state.doc.textContent).toBe("email");
    expect(state.applyTransaction(state.tr.delete(0, 2)).transactions).toHaveLength(0);
    expect(
        redo(state, transaction => {
            state = state.apply(transaction);
        })
    ).toBe(true);
    expect(state.doc.textContent).toBe("");
});

it("preserves marks on DOM reparse and rejects explicit mark changes", () => {
    const blocked = vi.fn();
    const state = createReviewEditorState("email", [occurrence(0, 5)], blocked);
    const container = document.createElement("div");
    container.innerHTML = '<mark data-occurrence-indices="0">email</mark>';
    const reparsed = DOMParser.fromSchema(state.schema).parse(container, { preserveWhitespace: true });
    expect(reparsed.eq(state.doc)).toBe(true);
    expect(state.applyTransaction(state.tr.removeMark(0, 5, state.schema.marks.finding)).transactions).toHaveLength(0);
    expect(blocked).toHaveBeenCalledOnce();
});

it("applies multi-step transactions using successive editor coordinates", () => {
    const original = "one\r\ntwo\nthree";
    const state = createReviewEditorState(original, [], vi.fn());
    const transaction = state.tr.insertText("X", 1).insertText("Y", 8);
    const updated = applyReviewTextChanges(original, reviewTransactionChanges(transaction));
    expect(updated.replace(/\r\n?/g, "\n")).toBe(transaction.doc.textContent);
    expect(updated).toBe("oXne\r\ntwoY\nthree");
});

it("keeps replacement line breaks in the saved payload and aligned for later edits", () => {
    const original = "a\rb\nc";
    let source = original;
    let state = createReviewEditorState(original, [], vi.fn());

    const replacement = state.tr.insertText("\n", 2, 3);
    source = applyReviewTextChanges(source, reviewTransactionChanges(replacement));
    state = state.apply(replacement);
    expect(source.replace(/\r\n?/g, "\n")).toBe(state.doc.textContent);
    expect(state.doc.textContent).toBe("a\n\n\nc");

    const subsequentEdit = state.tr.insertText("updated", 4, 5);
    source = applyReviewTextChanges(source, reviewTransactionChanges(subsequentEdit));
    state = state.apply(subsequentEdit);
    expect(source.replace(/\r\n?/g, "\n")).toBe(state.doc.textContent);
    expect(state.doc.textContent).toBe("a\n\n\nupdated");
});

it("keeps an inserted newline separate from a following LF through later edits", () => {
    const original = "a\rbx\nc";
    let source = original;
    let state = createReviewEditorState(original, [], vi.fn());

    const replacement = state.tr.insertText("\n", 3, 4);
    source = applyReviewTextChanges(source, reviewTransactionChanges(replacement));
    state = state.apply(replacement);
    expect(source.replace(/\r\n?/g, "\n")).toBe(state.doc.textContent);
    expect(state.doc.textContent).toBe("a\nb\n\nc");

    const subsequentEdit = state.tr.insertText("updated", 5, 6);
    source = applyReviewTextChanges(source, reviewTransactionChanges(subsequentEdit));
    state = state.apply(subsequentEdit);
    expect(source.replace(/\r\n?/g, "\n")).toBe(state.doc.textContent);
    expect(state.doc.textContent).toBe("a\nb\n\nupdated");
});

it("keeps the source and editor synchronized across varied incremental edits", () => {
    let source = "one\r\ntwo\nthree\rfour";
    let state = createReviewEditorState(source, [], vi.fn());
    let seed = 12345;
    const random = (limit: number) => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed % limit;
    };
    for (let index = 0; index < 150; index += 1) {
        const start = random(state.doc.content.size + 1);
        const end = start + random(state.doc.content.size - start + 1);
        const insert = ["", "x", "y\nz"][random(3)];
        const transaction = state.tr.insertText(insert, start, end);
        source = applyReviewTextChanges(source, reviewTransactionChanges(transaction));
        state = state.apply(transaction);
        expect(source.replace(/\r\n?/g, "\n")).toBe(state.doc.textContent);
    }
});
