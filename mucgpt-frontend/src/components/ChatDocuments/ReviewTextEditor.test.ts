// @vitest-environment jsdom
import { redo, undo } from "@tiptap/pm/history";
import { DOMParser } from "@tiptap/pm/model";
import { expect, it } from "vitest";

import type { DocumentReviewSnapshot, SensitiveContentOccurrence } from "../../api/models";
import {
    buildFindingRedactionChanges,
    createReviewEditorState,
    getActiveFindingIndices,
    getSurvivingFindingSpans,
    redactionOriginalAt,
    redactTextRange,
    reviewFindingSpans,
    reviewTransactionChanges
} from "./ReviewTextEditor";
import { applyReviewTextChanges, findTextMatches, GENERIC_REDACTION_TEXT, groupFindings, preserveAcceptedDecisionsAfterEdit } from "./reviewRedaction";

const occurrence = (start: number, end: number, category: SensitiveContentOccurrence["category"] = "email"): SensitiveContentOccurrence => ({
    category,
    kind: "pii",
    confidence: "certain",
    start,
    end,
    provenance: { guardrail: "sensitive_content", detector: category }
});

it("maps code point offsets through emoji and mixed line endings", () => {
    expect(reviewFindingSpans("😀\r\nemail\rphone", [occurrence(3, 8), occurrence(9, 14, "phone")])).toEqual([
        { start: 3, end: 8, indices: [0] },
        { start: 9, end: 14, indices: [1] }
    ]);
});

it("allows direct editing anywhere and strips stale finding marks when a finding is modified", () => {
    let state = createReviewEditorState("a email and phone z", [occurrence(2, 7, "email"), occurrence(12, 17, "phone")]);
    expect([...getActiveFindingIndices(state.doc)]).toEqual([0, 1]);

    // Typing outside findings maps both marks cleanly
    state = state.apply(state.tr.insertText("prefix ", 0));
    expect(state.doc.textContent).toBe("prefix a email and phone z");
    expect([...getActiveFindingIndices(state.doc)]).toEqual([0, 1]);

    // Modifying inside the first finding removes only that finding's stale mark while keeping the second intact
    const emailStart = state.doc.textContent.indexOf("email");
    state = state.apply(state.tr.delete(emailStart, emailStart + 2));
    expect(state.doc.textContent).toBe("prefix a ail and phone z");
    expect([...getActiveFindingIndices(state.doc)]).toEqual([1]);

    // Undo restores the modified finding and its mark
    expect(
        undo(state, transaction => {
            state = state.apply(transaction);
        })
    ).toBe(true);
    expect(state.doc.textContent).toBe("prefix a email and phone z");
    expect([...getActiveFindingIndices(state.doc)]).toEqual([0, 1]);

    expect(
        redo(state, transaction => {
            state = state.apply(transaction);
        })
    ).toBe(true);
    expect([...getActiveFindingIndices(state.doc)]).toEqual([1]);
});

it("removes deleted findings cleanly and restores them on undo", () => {
    let state = createReviewEditorState("email", [occurrence(0, 5)]);
    state = state.apply(state.tr.delete(0, 5));
    expect(state.doc.textContent).toBe("");
    expect([...getActiveFindingIndices(state.doc)]).toEqual([]);

    expect(
        undo(state, transaction => {
            state = state.apply(transaction);
        })
    ).toBe(true);
    expect(state.doc.textContent).toBe("email");
    expect([...getActiveFindingIndices(state.doc)]).toEqual([0]);
});

it("preserves marks on DOM reparse", () => {
    const state = createReviewEditorState("email", [occurrence(0, 5)]);
    const container = document.createElement("div");
    container.innerHTML = '<mark data-occurrence-indices="0">email</mark>';
    const reparsed = DOMParser.fromSchema(state.schema).parse(container, { preserveWhitespace: true });
    expect(reparsed.eq(state.doc)).toBe(true);
});

it("builds reverse-ordered typed redaction changes that preserve mixed line endings", () => {
    const original = "Mail: a@b.de\r\nPhone: 555-1234\nEnd";
    const mailStart = original.indexOf("a@b.de");
    const phoneStart = original.indexOf("555-1234");
    // Code-point offsets for original with \r\n
    const occs = [occurrence(mailStart, mailStart + 6, "email"), occurrence(phoneStart, phoneStart + 8, "phone")];
    const state = createReviewEditorState(original, occs);
    const changes = buildFindingRedactionChanges(state.doc, occs, { 0: "redact", 1: "redact" });
    const updated = applyReviewTextChanges(original, changes);
    expect(updated).toBe("Mail: [REDACTED: EMAIL]\r\nPhone: [REDACTED: PHONE]\nEnd");
});

it("groups identical findings while preserving order and all occurrence indices", () => {
    const text = "a@b.de and 555-1234 and a@b.de";
    const occs = [occurrence(0, 6, "email"), occurrence(11, 19, "phone"), occurrence(24, 30, "email")];
    const groups = groupFindings(Array.from(text), occs);
    expect(groups).toEqual([
        { key: "email\u0000a@b.de", category: "email", value: "a@b.de", indices: [0, 2] },
        { key: "phone\u0000555-1234", category: "phone", value: "555-1234", indices: [1] }
    ]);
});

it("ties each generic redaction chip to its own original text through edits and history", () => {
    let state = createReviewEditorState("Alice met Bob", []);
    const chipRange = (occurrence: number) => {
        const text = state.doc.textContent;
        let from = -1;
        for (let index = 0; index <= occurrence; index += 1) from = text.indexOf(GENERIC_REDACTION_TEXT, from + 1);
        return [from, from + GENERIC_REDACTION_TEXT.length] as const;
    };
    const redact = (from: number, to: number) => {
        const tr = state.tr;
        redactTextRange(tr, from, to, GENERIC_REDACTION_TEXT, `group-${from}`);
        state = state.apply(tr);
    };
    const applyHistory = (command: typeof undo) =>
        command(state, transaction => {
            state = state.apply(transaction);
        });

    redact(10, 13);
    redact(0, 5);
    expect(state.doc.textContent).toBe("[REDACTED] met [REDACTED]");
    expect(redactionOriginalAt(state.doc, ...chipRange(0))).toBe("Alice");
    expect(redactionOriginalAt(state.doc, ...chipRange(1))).toBe("Bob");

    state = state.apply(state.tr.insertText("Hi ", 0));
    state = state.apply(state.tr.insertText("!", state.doc.content.size));
    expect(redactionOriginalAt(state.doc, ...chipRange(0))).toBe("Alice");
    expect(redactionOriginalAt(state.doc, ...chipRange(1))).toBe("Bob");

    const [restoreFrom, restoreTo] = chipRange(0);
    state = state.apply(state.tr.insertText("Alice", restoreFrom, restoreTo));
    expect(state.doc.textContent).toBe("Hi Alice met [REDACTED]!");
    expect(redactionOriginalAt(state.doc, state.doc.textContent.indexOf("Alice"), state.doc.textContent.indexOf("Alice") + 5)).toBeUndefined();
    expect(redactionOriginalAt(state.doc, ...chipRange(0))).toBe("Bob");

    expect(applyHistory(undo)).toBe(true);
    expect(redactionOriginalAt(state.doc, ...chipRange(0))).toBe("Alice");
    expect(applyHistory(redo)).toBe(true);
    expect(redactionOriginalAt(state.doc, ...chipRange(0))).toBe("Bob");

    state = state.apply(state.tr.insertText(` ${GENERIC_REDACTION_TEXT}`, state.doc.content.size));
    expect(redactionOriginalAt(state.doc, ...chipRange(1))).toBeUndefined();
});

it("finds case-insensitive search matches outside existing redaction markers", () => {
    const text = "Max Mustermann [REDACTED: EMAIL] max mustermann [REDACTED] redacted";
    const matches = findTextMatches(text, "max mustermann");
    expect(matches).toHaveLength(2);
    expect(matches[0]).toEqual({ from: 0, to: 14, text: "Max Mustermann" });
    expect(matches[1]).toEqual({ from: 33, to: 47, text: "max mustermann" });
    expect(findTextMatches(text, "REDACTED")).toEqual([{ from: 59, to: 67, text: "redacted" }]);
});

it("applies multi-step transactions using successive editor coordinates", () => {
    const original = "one\r\ntwo\nthree";
    const state = createReviewEditorState(original, []);
    const transaction = state.tr.insertText("X", 1).insertText("Y", 8);
    const updated = applyReviewTextChanges(original, reviewTransactionChanges(transaction));
    expect(updated.replace(/\r\n?/g, "\n")).toBe(transaction.doc.textContent);
    expect(updated).toBe("oXne\r\ntwoY\nthree");
});

it("keeps replacement line breaks in the saved payload and aligned for later edits", () => {
    const original = "a\rb\nc";
    let source = original;
    let state = createReviewEditorState(original, []);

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
    let state = createReviewEditorState(original, []);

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
    let state = createReviewEditorState(source, []);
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

it("preserves exact UTF-16 offsets in findTextMatches after Unicode case-folding characters and excludes markers", () => {
    // U+0130 (İ) expands to two UTF-16 code units under .toLowerCase() ("i\u0307")
    const text = "İstanbul [REDACTED: EMAIL] Alice and ALICE [REDACTED]";
    const matches = findTextMatches(text, "alice");
    expect(matches).toEqual([
        { from: text.indexOf("Alice"), to: text.indexOf("Alice") + 5, text: "Alice" },
        { from: text.indexOf("ALICE"), to: text.indexOf("ALICE") + 5, text: "ALICE" }
    ]);
    expect(findTextMatches(text, "email")).toEqual([]);
    expect(findTextMatches(text, "redacted")).toEqual([]);
});

it("preserves accepted decisions only when the reviewed occurrence survives edits at its mapped range", () => {
    const baseSnapshot = (text: string, occurrences: SensitiveContentOccurrence[]): DocumentReviewSnapshot => ({
        id: "doc-1",
        filename: "report.txt",
        revision: "rev-1",
        edited: false,
        text,
        original_text: text,
        redacted: false,
        edited_by: null,
        edited_at: null,
        occurrences,
        findings: []
    });

    // Prefix edit shifts the intact finding mark -> acceptance is preserved
    const original = baseSnapshot("Hello a@b.com", [occurrence(6, 13)]);
    let state = createReviewEditorState(original.text, original.occurrences);
    state = state.apply(state.tr.insertText("Note: ", 0, 0));
    const shiftedNext = baseSnapshot("Note: Hello a@b.com", [occurrence(12, 19)]);
    expect(
        preserveAcceptedDecisionsAfterEdit(
            original,
            shiftedNext,
            { 0: "accept" },
            { survivingSpans: getSurvivingFindingSpans(state.doc), submittedText: shiftedNext.text }
        )
    ).toEqual({ 0: "accept" });

    // Deleting the accepted occurrence and typing the same value elsewhere -> requires fresh review
    let deletedState = createReviewEditorState(original.text, original.occurrences);
    deletedState = deletedState.apply(deletedState.tr.delete(6, 13));
    deletedState = deletedState.apply(deletedState.tr.insertText(" world a@b.com", deletedState.doc.content.size));
    const reinsertedNext = baseSnapshot("Hello  world a@b.com", [occurrence(13, 20)]);
    expect(
        preserveAcceptedDecisionsAfterEdit(
            original,
            reinsertedNext,
            { 0: "accept" },
            { survivingSpans: getSurvivingFindingSpans(deletedState.doc), submittedText: reinsertedNext.text }
        )
    ).toEqual({});
});
