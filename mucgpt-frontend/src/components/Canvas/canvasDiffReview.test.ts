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
});
