// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { Editor } from "@tiptap/core";
import { Fragment } from "@tiptap/pm/model";

import { fallbackCanvasLimits } from "./canvasLimits";
import { CANVAS_PASTE_CLIPPED_EVENT, canvasTextLimitKey, textLength, textPosForCharIndex } from "./canvasTextLimit";
import { canvasExtensions } from "./canvasExtensions";

const { editorLimitChars: CANVAS_EXPORT_LIMIT_CHARS, warnChars: CANVAS_WARN_CHARS } = fallbackCanvasLimits();

// The initial editor content bypasses transactions, so the guard only sees
// content that arrives via setContent/insert — exactly like the production
// controller, which creates the editor empty and loads documents afterwards.
// Tracks every editor created in this file, so any editor a test forgot to
// destroy is torn down in afterEach — a leaked editor's prosemirror DOMObserver
// keeps a timer alive and fires after the file's jsdom teardown with
// "ReferenceError: document is not defined".
const createdEditors: Editor[] = [];
const editorWith = (markdown: string): Editor => {
    const editor = new Editor({ extensions: canvasExtensions(), content: "" });
    createdEditors.push(editor);
    editor.commands.setContent(markdown);
    return editor;
};

afterEach(() => {
    for (const editor of createdEditors.splice(0)) {
        if (!editor.isDestroyed) editor.destroy();
    }
});

const docText = (editor: Editor): string => editor.state.doc.textBetween(0, editor.state.doc.content.size, "\n", "\n");

describe("canvas text limit", () => {
    it("clips oversized content to the export limit", () => {
        const editor = editorWith("x".repeat(CANVAS_EXPORT_LIMIT_CHARS + 10_000));

        expect(textLength(editor.state.doc)).toBe(CANVAS_EXPORT_LIMIT_CHARS);
        editor.destroy();
    });

    it("clips multi-paragraph paste to the limit counting block separators", () => {
        // One paragraph boundary alone must not overflow, so the paste uses
        // many short paragraphs: the old single-pass clip undershot by the
        // separator count and locked the document against further edits.
        const paragraph = `${"p".repeat(1000)}\n\n`;
        const editor = editorWith(paragraph.repeat(Math.ceil(CANVAS_EXPORT_LIMIT_CHARS / 1000) + 20));

        expect(textLength(editor.state.doc)).toBeLessThanOrEqual(CANVAS_EXPORT_LIMIT_CHARS);
        // the clipped document still accepts ordinary deletions (the rejected-edit trap)
        const before = textLength(editor.state.doc);
        editor.commands.deleteRange({ from: 1, to: 20 });
        expect(textLength(editor.state.doc)).toBeLessThan(before);
        editor.destroy();
    });

    it("does not clip existing end content when no appended paragraphs fit", () => {
        const editor = new Editor({
            extensions: canvasExtensions({ exportLimitChars: 6, warnChars: 5 }),
            content: ""
        });
        createdEditors.push(editor);
        editor.commands.setContent("A\n\nBCDE");
        const before = docText(editor);
        const paragraph = (text: string) => editor.schema.node("paragraph", null, editor.schema.text(text));
        const transaction = editor.state.tr.insert(editor.state.doc.content.size, Fragment.fromArray([paragraph("F"), paragraph("G")]));

        editor.view.dispatch(transaction);

        expect(before).toBe("A\nBCDE");
        expect(docText(editor)).toBe(before);
    });

    it("fires the paste-clipped event when a paste transaction is clipped", () => {
        const listener = vi.fn();
        window.addEventListener(CANVAS_PASTE_CLIPPED_EVENT, listener);
        const editor = editorWith("");
        try {
            // ProseMirror marks real paste transactions with the "paste" meta
            const tr = editor.state.tr.insertText("y".repeat(CANVAS_EXPORT_LIMIT_CHARS + 1));
            tr.setMeta("paste", true);
            editor.view.dispatch(tr);

            expect(textLength(editor.state.doc)).toBe(CANVAS_EXPORT_LIMIT_CHARS);
            expect(listener).toHaveBeenCalled();
        } finally {
            window.removeEventListener(CANVAS_PASTE_CLIPPED_EVENT, listener);
            editor.destroy();
        }
    });

    it("rejects mid-document insertions that would exceed the limit", () => {
        const editor = editorWith("a".repeat(CANVAS_EXPORT_LIMIT_CHARS - 4_000));
        const before = docText(editor);

        editor.commands.insertContentAt(0, "b".repeat(10_000));

        expect(docText(editor)).toBe(before);
        expect(docText(editor)).not.toContain("b");
        editor.destroy();
    });

    it("allows insertions within the limit", () => {
        const editor = editorWith("a".repeat(CANVAS_EXPORT_LIMIT_CHARS - 4_000));

        editor.commands.insertContentAt(0, "b".repeat(1_000));

        expect(docText(editor)).toContain("b".repeat(1_000));
        editor.destroy();
    });

    it("decorates content beyond the warning threshold without changing it", () => {
        const editor = editorWith("a".repeat(CANVAS_WARN_CHARS + 1_000));

        const decorations = canvasTextLimitKey.getState(editor.state)?.find() ?? [];
        expect(decorations.length).toBe(1);
        const [decoration] = decorations;
        expect(decoration.from).toBe(textPosForCharIndex(editor.state.doc, CANVAS_WARN_CHARS));
        expect(decoration.to).toBe(editor.state.doc.content.size);
        // decoration only: the document text is unchanged
        expect(textLength(editor.state.doc)).toBe(CANVAS_WARN_CHARS + 1_000);
        editor.destroy();
    });

    it("does not decorate below the warning threshold", () => {
        const editor = editorWith("a".repeat(CANVAS_WARN_CHARS - 1_000));

        const decorations = canvasTextLimitKey.getState(editor.state)?.find() ?? [];
        expect(decorations.length).toBe(0);
        editor.destroy();
    });
});

describe("text helpers", () => {
    it("counts plain text across paragraphs", () => {
        const editor = editorWith("First\n\nSecond");
        // two paragraphs with one block separator
        expect(textLength(editor.state.doc)).toBe(12);
    });

    it("maps a text char index to its position", () => {
        const editor = editorWith("Hello world");
        // the text node starts one position after the paragraph opening
        expect(textPosForCharIndex(editor.state.doc, 5)).toBe(6);
    });
});
