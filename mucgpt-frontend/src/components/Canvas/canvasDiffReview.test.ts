// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { EditorState, Plugin } from "@tiptap/pm/state";
import { EditorView } from "@tiptap/pm/view";
import { getSchema } from "@tiptap/core";

import { canvasExtensions } from "./canvasExtensions";
import { buildReviewDecorations, type CanvasReviewLabels } from "./canvasDiffReview";
import type { CanvasChange } from "./canvasDiff";

const labels: CanvasReviewLabels = {
    addedText: "Added text:",
    removedText: "Removed text:",
    acceptNew: "Accept new text",
    keepOld: "Keep old text",
    removeOld: "Remove old text",
    removeNew: "Remove new text"
};

describe("canvas diff review accessibility", () => {
    let view: EditorView | undefined;

    afterEach(() => {
        view?.destroy();
        view = undefined;
        document.body.innerHTML = "";
    });

    it("labels added and removed text for screen readers", () => {
        const schema = getSchema(canvasExtensions());
        const doc = schema.nodeFromJSON({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "new" }] }] });
        const change: CanvasChange = {
            id: "change-1",
            level: "inline",
            kind: "replace",
            from: 1,
            to: 4,
            oldSliceJson: null,
            oldText: "old",
            newText: "new"
        };
        const decorations = buildReviewDecorations(doc, [change], labels, schema, []);
        const plugin = new Plugin({ props: { decorations: () => decorations } });
        const container = document.createElement("div");
        document.body.append(container);
        view = new EditorView(container, { state: EditorState.create({ doc, plugins: [plugin] }) });

        expect(container.querySelector('[data-canvas-review-label="added"]')?.textContent).toBe("Added text: ");
        expect(container.querySelector('[aria-label^="Removed text:"]')?.getAttribute("aria-label")).toBe("Removed text: old. Keep old text");
    });

    it("exposes locked rejection controls as disabled", () => {
        const schema = getSchema(canvasExtensions());
        const doc = schema.nodeFromJSON({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "new" }] }] });
        const change: CanvasChange = {
            id: "change-locked",
            level: "inline",
            kind: "replace",
            from: 1,
            to: 4,
            oldSliceJson: null,
            oldText: "old",
            newText: "new"
        };
        const decorations = buildReviewDecorations(doc, [change], labels, schema, [], true);
        const plugin = new Plugin({ props: { decorations: () => decorations } });
        const container = document.createElement("div");
        document.body.append(container);
        view = new EditorView(container, { state: EditorState.create({ doc, plugins: [plugin] }) });

        expect(container.querySelector<HTMLButtonElement>('[data-canvas-review-action="reject"]')?.disabled).toBe(true);
        expect(container.querySelector<HTMLButtonElement>('button[data-canvas-review-action="accept"]')?.disabled).toBe(false);
    });

    it("wraps a block screen-reader label in a list item", () => {
        const schema = getSchema(canvasExtensions());
        const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
        const doc = schema.nodeFromJSON({
            type: "doc",
            content: [
                {
                    type: "bulletList",
                    content: [
                        { type: "listItem", content: [paragraph("A")] },
                        { type: "listItem", content: [paragraph("B")] }
                    ]
                }
            ]
        });
        const change: CanvasChange = {
            id: "change-list",
            level: "block",
            kind: "replace",
            from: 6,
            to: 11,
            oldSliceJson: null,
            oldText: "old",
            newText: "new"
        };
        const decorations = buildReviewDecorations(doc, [change], labels, schema, []);
        const plugin = new Plugin({ props: { decorations: () => decorations } });
        const container = document.createElement("div");
        document.body.append(container);
        view = new EditorView(container, { state: EditorState.create({ doc, plugins: [plugin] }) });

        const label = container.querySelector('[data-canvas-review-label="added"]');
        expect(label?.parentElement?.tagName).toBe("LI");
        expect(label?.parentElement?.parentElement?.tagName).toBe("UL");
    });

    it("keeps full removed block content readable outside the short reject name", () => {
        const schema = getSchema(canvasExtensions());
        const reason = "The final cell contains the complete reason the change must be rejected.";
        const table = schema.node("table", null, [
            schema.node("tableRow", null, [
                schema.node("tableCell", null, [schema.node("paragraph", null, schema.text(`${"Long explanation ".repeat(5)}${reason}`))])
            ])
        ]);
        const doc = schema.node("doc", null, [schema.node("paragraph", null, schema.text("new"))]);
        const change: CanvasChange = {
            id: "change-table",
            level: "block",
            kind: "replace",
            from: 0,
            to: doc.content.size,
            oldSliceJson: null,
            oldText: table.textContent,
            newText: "new",
            oldFragmentJson: [table.toJSON()]
        };
        const decorations = buildReviewDecorations(doc, [change], labels, schema, []);
        const plugin = new Plugin({ props: { decorations: () => decorations } });
        const container = document.createElement("div");
        document.body.append(container);
        view = new EditorView(container, { state: EditorState.create({ doc, plugins: [plugin] }) });

        const removed = Array.from(container.querySelectorAll<HTMLElement>('[contenteditable="false"]')).find(element => element.textContent?.includes(reason));
        const reject = container.querySelector<HTMLButtonElement>('button[data-canvas-review-action="reject"]');
        expect(removed?.querySelector("table")).not.toBeNull();
        expect(removed?.getAttribute("role")).toBeNull();
        expect(removed?.getAttribute("aria-label")).toBeNull();
        expect(removed?.textContent).toContain(reason);
        expect(reject?.getAttribute("aria-label")).not.toContain(reason);
    });
});
