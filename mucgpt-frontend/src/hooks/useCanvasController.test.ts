// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Editor } from "@tiptap/core";
import { Fragment } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import * as prosemirrorModel from "prosemirror-model";

import { canvasExtensions } from "../components/Canvas/canvasExtensions";
import { caretMarkdownOffset, markdownStorage, tableSelectionMarkdownAt, useCanvasController, type CanvasControllerInstance } from "./useCanvasController";
import { CANVAS_STREAM_CONTENT_LIMIT, parseCanvasStreamEvent } from "../utils/canvasStream";
import { insertionHoverClass } from "../components/Canvas/canvasDiffReview";
import { DEFAULT_APP_CONFIG } from "../constants";
import type { CanvasRevisions } from "../service/canvasStorage";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const loadCanvasStateMock = vi.hoisted(() => vi.fn<(id: string) => Promise<string | null>>());
const loadCanvasRevisionsMock = vi.hoisted(() => vi.fn<(id: string) => Promise<CanvasRevisions | null>>());
const canvasLimitsMock = vi.hoisted(() => ({ editorLimitChars: 512 * 1024, contentLimitChars: 256 * 1024, warnChars: Math.floor((256 * 1024 * 95) / 100) }));

vi.mock("../components/Canvas/canvasLimits", () => ({
    useCanvasLimits: () => canvasLimitsMock,
    fallbackCanvasLimits: () => ({ ...canvasLimitsMock })
}));

vi.mock("../service/canvasStorage", async importOriginal => {
    const original = await importOriginal<typeof import("../service/canvasStorage")>();
    return {
        ...original,
        loadCanvasState: loadCanvasStateMock,
        loadCanvasRevisions: loadCanvasRevisionsMock
    };
});

const emptyRevisions = (): CanvasRevisions => ({ auto: [], manual: [] });

// Minimal renderHook replacement — @testing-library/react is not a project dependency.
const createdRoots: Root[] = [];
const renderController = () => {
    let latest: CanvasControllerInstance;
    let root: Root | undefined;
    const container = document.createElement("div");
    const Probe = ({ id }: { id: string | undefined }) => {
        latest = useCanvasController(id);
        return null;
    };
    return {
        render(id: string | undefined) {
            act(() => {
                if (!root) {
                    root = createRoot(container);
                    createdRoots.push(root);
                }
                root.render(createElement(Probe, { id }));
            });
        },
        async rerender(id: string | undefined) {
            await act(async () => {
                root?.render(createElement(Probe, { id }));
            });
        },
        async dispose() {
            const current = root;
            await act(async () => {
                current?.unmount();
                await new Promise(resolve => setTimeout(resolve, 5));
            });
            const index = current ? createdRoots.indexOf(current) : -1;
            if (index >= 0) createdRoots.splice(index, 1);
        },
        get current(): CanvasControllerInstance {
            return latest!;
        }
    };
};

// Buttons every editor created in this file, so any editor a test forgot to
// destroy is torn down in afterEach — a leaked editor's prosemirror DOMObserver
// keeps a timer alive and fires after the file's jsdom teardown with
// "ReferenceError: document is not defined".
const createdEditors: Editor[] = [];
const editorFor = (markdown: string): Editor => {
    const editor = new Editor({ extensions: canvasExtensions(), content: markdown });
    createdEditors.push(editor);
    return editor;
};

afterEach(async () => {
    for (const editor of createdEditors.splice(0)) {
        if (!editor.isDestroyed) editor.destroy();
    }
    // A leaked React root keeps the hook's tiptap editor (and its prosemirror
    // DOMObserver timer) alive past this file's jsdom teardown, producing an
    // unhandled "document is not defined" error that fails the whole run.
    for (const root of createdRoots.splice(0)) {
        await act(async () => {
            root.unmount();
        });
        await new Promise(resolve => setTimeout(resolve, 5));
    }
    localStorage.removeItem("canvas-draft");
    canvasLimitsMock.editorLimitChars = 512 * 1024;
    canvasLimitsMock.contentLimitChars = 256 * 1024;
    canvasLimitsMock.warnChars = Math.floor((256 * 1024 * 95) / 100);
});

const posOf = (editor: Editor, needle: string) => {
    let found: number | undefined;
    editor.state.doc.descendants((node, pos) => {
        if (found === undefined && node.isText && node.text?.includes(needle)) {
            found = pos + node.text.indexOf(needle);
            return false;
        }
        return true;
    });
    if (found === undefined) throw new Error(`not found: ${needle}`);
    return found;
};

describe("tableSelectionMarkdownAt", () => {
    const TABLE = "| Verfahren | Zuständigkeit | Frist |\n| --- | --- | --- |\n| Auskunft | Amt A | 2 Wochen |\n| Genehmigung | Amt B | 6 Wochen |";

    it("quotes a body-cell selection with row, column header and text", () => {
        const editor = editorFor(TABLE);
        const start = posOf(editor, "2 Wochen");
        const markdown = tableSelectionMarkdownAt(editor.state.doc, start, start + "2 Wochen".length);
        expect(markdown).toBe('[table, row 2, col "Frist", referenced text: "2 Wochen"]');
    });

    it("quotes a header-cell selection without a column header name", () => {
        const editor = editorFor(TABLE);
        const start = posOf(editor, "Zuständigkeit");
        const markdown = tableSelectionMarkdownAt(editor.state.doc, start, start + "Zuständigkeit".length);
        expect(markdown).toBe('[table, row 1, col 2, referenced text: "Zuständigkeit"]');
    });

    it("reports a coordinate range for a selection spanning cells", () => {
        const editor = editorFor(TABLE);
        const from = posOf(editor, "Auskunft");
        const to = posOf(editor, "Amt A") + "Amt".length;
        const markdown = tableSelectionMarkdownAt(editor.state.doc, from, to);
        expect(markdown).toMatch(/^\[table, row 2, cols 1-2, referenced text: ".+"\]$/);
    });

    it("returns null outside a table", () => {
        const editor = editorFor("Hello world");
        expect(tableSelectionMarkdownAt(editor.state.doc, 3, 8)).toBeNull();
        expect(markdownStorage(editor).serializer.serialize(editor.state.doc.cut(3, 8))).toBe("llo w");
    });

    it("keeps the generic serialization for a selection covering the table from outside", () => {
        const editor = editorFor(`Intro\n\n${TABLE}`);
        const markdown = tableSelectionMarkdownAt(editor.state.doc, 1, editor.state.doc.content.size);
        expect(markdown).toBeNull();
    });
});

const offsetAt = (markdown: string, pos: number) => {
    const editor = editorFor(markdown);
    editor.chain().setTextSelection(pos).run();
    return caretMarkdownOffset(editor, pos);
};

describe("caretMarkdownOffset", () => {
    it("is null without an editor", () => {
        expect(caretMarkdownOffset(null, 1)).toBeNull();
    });

    it("is 0 at the start of the document", () => {
        expect(offsetAt("Hello world", 1)).toBe(0);
    });

    it("counts the markdown characters before the caret within a paragraph", () => {
        expect(offsetAt("Hello world", 4)).toBe(3);
    });

    it("matches the full markdown length at the end of the document", () => {
        const editor = editorFor("First\n\nSecond");
        editor.chain().setTextSelection(editor.state.doc.content.size).run();
        expect(caretMarkdownOffset(editor, editor.state.selection.from)).toBe(markdownStorage(editor).serializer.serialize(editor.state.doc).length);
    });

    it("offsets the given position, e.g. a selection start", () => {
        const editor = editorFor("Hello world");
        editor.chain().setTextSelection({ from: 3, to: 8 }).run();
        expect(caretMarkdownOffset(editor, editor.state.selection.from)).toBe(2);
    });
});

describe("parseCanvasStreamEvent", () => {
    it("accepts a valid event with revision metadata", () => {
        expect(parseCanvasStreamEvent({ state: "UPDATE", content: "# Doc", metadata: { canvas_revision: 3 } })).toEqual({
            state: "UPDATE",
            content: "# Doc",
            metadata: { canvas_revision: 3 }
        });
    });

    it("accepts events without metadata and all four states", () => {
        for (const state of ["STARTED", "UPDATE", "APPEND", "ENDED"] as const) {
            expect(parseCanvasStreamEvent({ state, content: "" })).toEqual({ state, content: "" });
        }
    });

    it("ignores non-string content", () => {
        expect(parseCanvasStreamEvent({ state: "UPDATE", content: 5 })).toBeNull();
        expect(parseCanvasStreamEvent({ state: "APPEND", content: null })).toBeNull();
    });

    it("ignores content beyond the size cap", () => {
        expect(parseCanvasStreamEvent({ state: "APPEND", content: "A".repeat(CANVAS_STREAM_CONTENT_LIMIT) })).not.toBeNull();
        expect(parseCanvasStreamEvent({ state: "APPEND", content: "A".repeat(CANVAS_STREAM_CONTENT_LIMIT + 1) })).toBeNull();
    });

    it("honours a configured content limit instead of the hardcoded default", () => {
        // The backend tools accept content up to the configured
        // CANVAS_CONTENT_MAX_CHARS; a raised limit must not silently drop
        // legitimate full-document UPDATE events.
        const limit = CANVAS_STREAM_CONTENT_LIMIT + 4096;
        const big = { state: "UPDATE", content: "A".repeat(CANVAS_STREAM_CONTENT_LIMIT + 1024), metadata: { canvas_revision: 1 } };
        expect(parseCanvasStreamEvent(big)).toBeNull();
        expect(parseCanvasStreamEvent(big, limit)).not.toBeNull();
        expect(parseCanvasStreamEvent({ state: "APPEND", content: "x".repeat(limit + 1) }, limit)).toBeNull();
    });

    it("treats null metadata like absent metadata (canvas_edit UPDATE wire shape)", () => {
        expect(parseCanvasStreamEvent({ state: "UPDATE", content: "x", metadata: null })).toEqual({
            state: "UPDATE",
            content: "x",
            metadata: undefined
        });
    });

    it("ignores events with a non-finite canvas_revision", () => {
        expect(parseCanvasStreamEvent({ state: "UPDATE", content: "x", metadata: { canvas_revision: "1" } })).toBeNull();
        expect(parseCanvasStreamEvent({ state: "UPDATE", content: "x", metadata: { canvas_revision: Number.NaN } })).toBeNull();
        expect(parseCanvasStreamEvent({ state: "UPDATE", content: "x", metadata: 5 })).toBeNull();
    });

    it("ignores unknown states and non-object values", () => {
        expect(parseCanvasStreamEvent({ state: "BROKEN", content: "x" })).toBeNull();
        expect(parseCanvasStreamEvent(null)).toBeNull();
        expect(parseCanvasStreamEvent("UPDATE")).toBeNull();
    });
});

describe("applyStreamEvent", () => {
    it("appends valid APPEND events to the document", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("First");
            harness.current.applyStreamEvent({ state: "APPEND", content: " Second" });
        });
        expect(harness.current.getMarkdown()).toBe("First Second");
    });

    it("applies UPDATE events only with a rising canvas_revision", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.applyStreamEvent({ state: "UPDATE", content: "newest", metadata: { canvas_revision: 2 } });
        });
        expect(harness.current.getMarkdown()).toBe("newest");
        act(() => {
            harness.current.applyStreamEvent({ state: "UPDATE", content: "stale", metadata: { canvas_revision: 1 } });
        });
        expect(harness.current.getMarkdown()).toBe("newest");
    });

    it("applies a first-of-run UPDATE with canvas_revision 0 after beginRun()", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.beginRun();
            harness.current.applyStreamEvent({ state: "UPDATE", content: "zeroth", metadata: { canvas_revision: 0 } });
        });
        expect(harness.current.getMarkdown()).toBe("zeroth");
        act(() => {
            harness.current.applyStreamEvent({ state: "UPDATE", content: "replayed", metadata: { canvas_revision: 0 } });
        });
        expect(harness.current.getMarkdown()).toBe("zeroth");
    });

    it("beginRun resets the revision guard and locks even with the canvas closed", () => {
        // Regression: a run starting with a closed canvas previously kept the
        // guard from the previous run, so the new run's revision-1 UPDATE was
        // dropped and the auto-opened canvas stayed unlocked.
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.beginRun();
            harness.current.applyStreamEvent({ state: "UPDATE", content: "run one", metadata: { canvas_revision: 1 } });
        });
        expect(harness.current.getMarkdown()).toBe("run one");
        act(() => {
            harness.current.unlock();
            // Canvas never opened; a new run starts.
            harness.current.beginRun();
            harness.current.applyStreamEvent({ state: "UPDATE", content: "run two doc", metadata: { canvas_revision: 1 } });
        });
        expect(harness.current.getMarkdown()).toBe("run two doc");
        expect(harness.current.isLocked).toBe(true);
    });

    it("applies a canvas_edit UPDATE whose metadata serialized as null", () => {
        const harness = renderController();
        harness.render(undefined);
        const wireEvent = parseCanvasStreamEvent({ state: "UPDATE", content: "edited", metadata: null });
        expect(wireEvent).not.toBeNull();
        act(() => {
            harness.current.applyStreamEvent(wireEvent!);
        });
        expect(harness.current.getMarkdown()).toBe("edited");
    });
});

describe("loading stored revisions", () => {
    it("degrades malformed revision rings to empty rings without crashing", async () => {
        loadCanvasStateMock.mockResolvedValue(null);
        loadCanvasRevisionsMock.mockResolvedValue({ auto: null, manual: [] } as unknown as CanvasRevisions);

        const harness = renderController();
        harness.render(undefined);

        await harness.rerender("conv-1");

        expect(harness.current.revisions).toEqual({ auto: [], manual: [] });
    });

    it("drops malformed ring entries when loading revisions", async () => {
        loadCanvasStateMock.mockResolvedValue(null);
        loadCanvasRevisionsMock.mockResolvedValue({
            auto: [{ revision: 2, doc_json: { type: "doc" }, timestamp: 2, source: "agent" }, { revision: "x" }, null],
            manual: "nope"
        } as unknown as CanvasRevisions);

        const harness = renderController();
        harness.render(undefined);

        await harness.rerender("conv-1");

        expect(harness.current.revisions).toEqual({
            auto: [{ revision: 2, doc_json: { type: "doc" }, timestamp: 2, source: "agent" }],
            manual: []
        });
    });

    it("restores the newest revision when the current canvas is empty", async () => {
        loadCanvasStateMock.mockResolvedValue("");
        loadCanvasRevisionsMock.mockResolvedValue({
            auto: [
                {
                    revision: 1,
                    doc_json: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Older" }] }] },
                    timestamp: 1,
                    source: "agent"
                },
                {
                    revision: 2,
                    doc_json: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Newest" }] }] },
                    timestamp: 2,
                    source: "agent"
                }
            ],
            manual: []
        });

        const harness = renderController();
        harness.render(undefined);

        await harness.rerender("conv-1");
        await new Promise(resolve => setTimeout(resolve, 0));

        expect(harness.current.isOpen).toBe(true);
        expect(harness.current.getMarkdown()).toBe("Newest");
    });

    it("re-scenes stored link marks against the policy when loading revisions", async () => {
        loadCanvasStateMock.mockResolvedValue("");
        loadCanvasRevisionsMock.mockResolvedValue({
            auto: [
                {
                    revision: 1,
                    doc_json: {
                        type: "doc",
                        content: [
                            { type: "paragraph", content: [{ type: "text", text: "Label", marks: [{ type: "link", attrs: { href: "https://example.com" } }] }] }
                        ]
                    },
                    timestamp: 1,
                    source: "agent"
                }
            ],
            manual: []
        });

        const harness = renderController();
        harness.render(undefined);

        await harness.rerender("conv-1");
        await new Promise(resolve => setTimeout(resolve, 0));

        expect(harness.current.isOpen).toBe(true);
        expect(harness.current.getMarkdown()).toBe("[Label](https://example.com/)");
    });
});

describe("conversation id assignment", () => {
    it("does not crash when the editor is destroyed during a conversation switch", async () => {
        loadCanvasRevisionsMock.mockResolvedValue(emptyRevisions());
        loadCanvasStateMock.mockResolvedValue(null);
        const harness = renderController();

        harness.render(undefined);
        harness.current.editor?.destroy();

        await harness.rerender("conv-1");

        expect(harness.current.isOpen).toBe(false);
        await harness.dispose();
    });

    it("restores stored content when a reload assigns the existing conversation id", async () => {
        loadCanvasStateMock.mockResolvedValue("# Stored");
        loadCanvasRevisionsMock.mockResolvedValue(emptyRevisions());

        const harness = renderController();
        harness.render(undefined);

        await harness.rerender("conv-1");

        expect(harness.current.isOpen).toBe(true);
        expect(harness.current.getMarkdown()).toBe("# Stored");
    });

    it("keeps live content when the first prompt of a new chat assigns the id", async () => {
        loadCanvasStateMock.mockResolvedValue("# Stored");
        loadCanvasRevisionsMock.mockResolvedValue(emptyRevisions());

        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("# Mine");
            harness.current.setIsOpen(true);
        });
        // The page announces the adoption before makeApiRequest assigns the id.
        const capture = harness.current.capturePreChatDraft();
        act(() => harness.current.beginAdoption(capture));

        await harness.rerender("conv-1");

        expect(harness.current.isOpen).toBe(true);
        expect(harness.current.getMarkdown()).toBe("# Mine");
    });

    it("keeps the canvas closed while content is typed and clears it on conversation switch", async () => {
        loadCanvasStateMock.mockResolvedValue(null);
        loadCanvasRevisionsMock.mockResolvedValue(emptyRevisions());

        const harness = renderController();
        harness.render("conv-1");
        await harness.rerender("conv-1");
        expect(harness.current.isOpen).toBe(false);

        act(() => harness.current.setMarkdown("# Draft"));
        expect(harness.current.isOpen).toBe(false);
        expect(harness.current.getMarkdown()).toBe("# Draft");

        // switching to a conversation without a stored canvas clears it
        await harness.rerender("conv-2");
        expect(harness.current.getMarkdown()).toBe("");
        expect(harness.current.isOpen).toBe(false);
    });

    it("clears a canvas holding only a horizontal rule when switching conversations", async () => {
        loadCanvasStateMock.mockResolvedValue(null);
        loadCanvasRevisionsMock.mockResolvedValue(emptyRevisions());

        const harness = renderController();
        harness.render("old-conv");
        await harness.rerender("old-conv");
        act(() => harness.current.setMarkdown("---"));

        // A horizontal-rule-only document has no textContent; it must still not
        // leak into the next conversation.
        await harness.rerender("new-conv");

        expect(harness.current.getMarkdown().trim()).toBe("");
    });

    it("clears a canvas holding an empty code block when switching conversations", async () => {
        loadCanvasStateMock.mockResolvedValue(null);
        loadCanvasRevisionsMock.mockResolvedValue(emptyRevisions());

        const harness = renderController();
        harness.render("old-conv");
        await harness.rerender("old-conv");
        act(() => harness.current.setMarkdown("```\n```"));

        await harness.rerender("new-conv");

        expect(harness.current.getMarkdown().trim()).toBe("");
    });

    it("keeps a closed canvas with a horizontal rule when the first prompt assigns the id", async () => {
        loadCanvasStateMock.mockResolvedValue(null);
        loadCanvasRevisionsMock.mockResolvedValue(emptyRevisions());

        const harness = renderController();
        harness.render(undefined);
        let capture: ReturnType<typeof harness.current.capturePreChatDraft>;
        act(() => {
            harness.current.setMarkdown("---");
            capture = harness.current.capturePreChatDraft();
            harness.current.beginAdoption(capture);
        });

        await harness.rerender("conv-1");

        expect(harness.current.getMarkdown().trim()).not.toBe("");
    });

    it("treats an unannounced id assignment as a switch and leaves the stored draft alone", async () => {
        localStorage.setItem("canvas-draft", "# pre-chat draft");
        loadCanvasStateMock.mockResolvedValue("# Stored");
        loadCanvasRevisionsMock.mockResolvedValue(emptyRevisions());

        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("# Mine");
            harness.current.setIsOpen(true);
        });

        await harness.rerender("conv-1");

        // Live pre-chat content must not leak into the other conversation.
        expect(harness.current.getMarkdown()).toBe("# Stored");
        expect(localStorage.getItem("canvas-draft")).toBe("# pre-chat draft");
    });
});

describe("cursor anchor sampling", () => {
    const clickAt = (harness: ReturnType<typeof renderController>, docPos: number) => {
        act(() => {
            harness.current.editor!.chain().setTextSelection(docPos).run();
        });
    };

    it("samples the clicked caret position and follows it to a new click", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("Hello world");
            harness.current.setIsOpen(true);
        });

        clickAt(harness, 3);
        expect(harness.current.toCanvasState()?.cursor).toBe(2);

        clickAt(harness, 9);
        expect(harness.current.toCanvasState()?.cursor).toBe(8);
    });

    it("sends no cursor after an agent rewrite until the user places the caret again", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("Hello world");
            harness.current.setIsOpen(true);
            harness.current.editor!.chain().setTextSelection(5).run();
        });
        expect(harness.current.toCanvasState()?.cursor).toBe(4);

        act(() => {
            harness.current.applyStreamEvent({
                state: "UPDATE",
                content: "Agent wrote a fresh document",
                metadata: { canvas_revision: 1 }
            });
        });

        expect(harness.current.toCanvasState()?.cursor).toBeNull();

        act(() => {
            harness.current.editor!.chain().setTextSelection(7).run();
        });
        expect(harness.current.toCanvasState()?.cursor).toBe(6);
    });

    it("sends the canvas state with a closed panel when it has content", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("Hello world");
            clickAt(harness, 3);
        });

        // closed with content: the document and the 'here' caret ride along,
        // the view-only selection does not
        const closed = harness.current.toCanvasState();
        expect(closed?.content).toBe("Hello world");
        expect(closed?.selection).toBeNull();
        expect(closed?.cursor).toBe(2);

        act(() => {
            harness.current.setMarkdown("");
        });
        expect(harness.current.toCanvasState()).toBeNull();
    });

    it("clips oversized documents and drops the caret beyond the clip point", () => {
        const harness = renderController();
        harness.render(undefined);
        const big = "x".repeat(DEFAULT_APP_CONFIG.canvas_content_max_chars + 10_000);
        act(() => {
            harness.current.setMarkdown(big);
            harness.current.editor!.chain().setTextSelection(harness.current.editor!.state.doc.content.size).run();
        });

        const state = harness.current.toCanvasState();
        expect(state?.content).toBe(big.slice(0, DEFAULT_APP_CONFIG.canvas_content_max_chars));
        expect(state?.truncated).toBe(true);
        expect(state?.cursor).toBeNull();
        expect(state?.selection).toBeNull();
    });

    it("does not flag content within the persistence limit as truncated", () => {
        const harness = renderController();
        harness.render(undefined);
        const small = "x".repeat(DEFAULT_APP_CONFIG.canvas_content_max_chars - 1);
        act(() => {
            harness.current.setMarkdown(small);
        });
        const state = harness.current.toCanvasState();
        expect(state?.truncated).toBeUndefined();
        expect(state?.content).toBe(small);
    });
});

/** Selection serialization: operators belong to the selection only when the
 * selection covers their boundary side. */
describe("selection markdown", () => {
    const selectRange = (harness: ReturnType<typeof renderController>, markdown: string, from: string, to: string) => {
        act(() => {
            harness.current.setMarkdown(markdown);
            harness.current.setIsOpen(true);
            const editor = harness.current.editor!;
            const fromPos = posOf(editor, from);
            const toPos = posOf(editor, to) + to.length;
            editor.chain().setTextSelection({ from: fromPos, to: toPos }).run();
        });
        return harness.current.getSelectionMarkdown();
    };

    it("reports a plain word inside a bullet without the list prefix", () => {
        const harness = renderController();
        harness.render(undefined);
        expect(selectRange(harness, "- this is my text", "my", "my")).toBe("my");
    });

    it("delivers a trailing space in a mid-line selection", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("Katzen und Hunde");
            harness.current.setIsOpen(true);
            const editor = harness.current.editor!;
            const from = posOf(editor, "und");
            editor
                .chain()
                .setTextSelection({ from, to: from + "und ".length })
                .run();
        });
        expect(harness.current.getSelectionMarkdown()).toBe("und ");
    });

    it("keeps the list prefix only when the selection starts at the item's beginning", () => {
        const harness = renderController();
        harness.render(undefined);
        expect(selectRange(harness, "- this is my text", "this", "text")).toBe("- this is my text");
    });

    it("reports a mid-heading word without the marker", () => {
        const harness = renderController();
        harness.render(undefined);
        expect(selectRange(harness, "# My heading", "head", "head")).toBe("head");
    });

    it("keeps the heading marker when the selection starts at the heading's beginning", () => {
        const harness = renderController();
        harness.render(undefined);
        expect(selectRange(harness, "# My heading", "My", "heading")).toBe("# My heading");
    });

    it("does not add inline operators for a partial bold run", () => {
        const harness = renderController();
        harness.render(undefined);
        expect(selectRange(harness, "**bold one** and more", "old", "old")).toBe("old");
    });

    it("adds inline operators when the selection covers the full mark", () => {
        const harness = renderController();
        harness.render(undefined);
        expect(selectRange(harness, "**bold one** and more", "bold", "one")).toBe("**bold one**");
    });

    it("covers operators the selection spans across", () => {
        const harness = renderController();
        harness.render(undefined);
        expect(selectRange(harness, "plain **bold face** tail", "plain", "bold")).toBe("plain **bold");
    });

    it("renders a multi-block selection exactly as it appears in the markdown", () => {
        const harness = renderController();
        harness.render(undefined);
        expect(selectRange(harness, "- alpha\n- beta tail", "lph", "be")).toBe("lpha\n- be");
    });

    it("reports text inside a code block verbatim", () => {
        const harness = renderController();
        harness.render(undefined);
        expect(selectRange(harness, "```\ncode line\n```", "code", "line")).toBe("code line");
    });

    it("sends the selection with the selection-start cursor on the canvas state", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("Hello world");
            harness.current.setIsOpen(true);
            harness.current.editor!.chain().setTextSelection({ from: 3, to: 9 }).run();
        });
        const state = harness.current.toCanvasState();
        expect(state?.selection).toBe("llo wo");
        expect(state?.cursor).toBe(2);
    });

    it("aligns the cursor with the line start when the selection begins a whole block", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("- this is my text");
            harness.current.setIsOpen(true);
            const editor = harness.current.editor!;
            const from = posOf(editor, "this");
            const to = posOf(editor, "text") + 4;
            editor.chain().setTextSelection({ from, to }).run();
        });
        const state = harness.current.toCanvasState();
        expect(state?.selection).toBe("- this is my text");
        expect(state?.cursor).toBe(0);
    });

    it("keeps the collapsed caret at the line-prefix end when nothing is selected", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("- item text");
            harness.current.setIsOpen(true);
            harness.current.editor!.chain().setTextSelection(posOf(harness.current.editor!, "item")).run();
        });
        const state = harness.current.toCanvasState();
        expect(state?.selection).toBeNull();
        expect(state?.cursor).toBe(2);
    });

    it("serializes a select-all selection as the full document", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("- this is my text");
            harness.current.setIsOpen(true);
            harness.current.editor!.commands.selectAll();
        });
        const state = harness.current.toCanvasState();
        expect(state?.selection).toBe("- this is my text");
    });

    it("serializes doc-boundary selections when the sentinel path has no textblock boundary", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("- this is my text");
            harness.current.setIsOpen(true);
            const editor = harness.current.editor!;
            // from = doc start (0), to = after "my" (inside the textblock)
            const to = posOf(editor, "my") + 2;
            editor.chain().setTextSelection({ from: 0, to }).run();
        });
        const state = harness.current.toCanvasState();
        expect(state?.selection).toBe("- this is my");
    });

    it("falls back to exact serialization when a line-start escape breaks the sentinel doc", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            // Markdown "\- literal tail" parses to a paragraph whose text
            // starts with "- "; the full serialization escapes it as "\-".
            harness.current.setMarkdown("\\- literal tail");
            harness.current.setIsOpen(true);
            const editor = harness.current.editor!;
            const from = posOf(editor, "literal");
            const to = posOf(editor, "tail") + 4;
            editor.chain().setTextSelection({ from, to }).run();
        });
        const state = harness.current.toCanvasState();
        expect(state?.selection).toBe("literal tail");
        expect(state?.selection!.length).toBeGreaterThan(9);
    });

    it("keeps the escaped marker when the selection starts at the block start", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("\\- literal tail");
            harness.current.setIsOpen(true);
            const editor = harness.current.editor!;
            const to = posOf(editor, "literal") + "literal".length;
            editor.chain().setTextSelection({ from: 0, to }).run();
        });
        const state = harness.current.toCanvasState();
        expect(state?.selection).toBe("\\- literal");
    });

    it("slices a doc-end boundary without fabricating mark delimiters", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("**Alpha Beta**\n\nTail");
            harness.current.setIsOpen(true);
            const editor = harness.current.editor!;
            const from = posOf(editor, "Beta");
            editor.chain().setTextSelection({ from, to: editor.state.doc.content.size }).run();
        });
        const state = harness.current.toCanvasState();
        expect(state?.selection).toBe("Beta**\n\nTail");
    });

    it("aligns the doc-end fallback with the line start", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("- item text");
            harness.current.setIsOpen(true);
            const editor = harness.current.editor!;
            const from = posOf(editor, "item");
            editor.chain().setTextSelection({ from, to: editor.state.doc.content.size }).run();
        });
        const state = harness.current.toCanvasState();
        expect(state?.selection).toBe("- item text");
        expect(state?.cursor).toBe(0);
    });

    it("reports the cursor in code-point offsets for astral characters", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("😀 cat");
            harness.current.setIsOpen(true);
            const editor = harness.current.editor!;
            editor.chain().setTextSelection(posOf(editor, "cat")).run();
        });
        const state = harness.current.toCanvasState();
        expect(state?.cursor).toBe(2);
    });
});

describe("canvas HTML whitelist integration", () => {
    const markNames = (harness: ReturnType<typeof renderController>): string[] => {
        const names: string[] = [];
        harness.current.editor!.state.doc.descendants(node =>
            node.marks.forEach(mark => {
                if (!names.includes(mark.type.name)) names.push(mark.type.name);
            })
        );
        return names;
    };

    it("keeps whitelisted <u> as a mark and renders other HTML as literal text", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("Hello <u>world</u> and <b>bold</b>");
        });
        expect(harness.current.getMarkdown()).toContain("<u>world</u>");
        expect(markNames(harness)).toContain("underline");
        expect(markNames(harness)).not.toContain("bold");
        expect(harness.current.editor!.state.doc.textContent).toContain("<b>bold</b>");
    });

    it("keeps underline through the store/restore cycle", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("Before <u>marked</u> rest");
        });
        act(() => {
            harness.current.snapshot("manual");
        });
        const revision = harness.current.listRevisions().manual[0].revision;
        act(() => {
            harness.current.setMarkdown("Replaced entirely");
        });
        act(() => {
            harness.current.restore(revision);
        });
        expect(harness.current.getMarkdown()).toBe("Before <u>marked</u> rest");
        expect(markNames(harness)).toContain("underline");
    });

    it("sanitizes stream UPDATE content the same way", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.applyStreamEvent({
                state: "UPDATE",
                content: "Agent <u>wrote</u> <b>this</b>",
                metadata: { canvas_revision: 1 }
            });
        });
        expect(harness.current.getMarkdown()).toContain("<u>wrote</u>");
        expect(markNames(harness)).not.toContain("bold");
    });
});

describe("selection markdown and caret offsets with whitelisted HTML", () => {
    const selectRange = (harness: ReturnType<typeof renderController>, markdown: string, from: string, to: string) => {
        act(() => {
            harness.current.setMarkdown(markdown);
            harness.current.setIsOpen(true);
            const editor = harness.current.editor!;
            const fromPos = posOf(editor, from);
            const toPos = posOf(editor, to) + to.length;
            editor.chain().setTextSelection({ from: fromPos, to: toPos }).run();
        });
        return harness.current.getSelectionMarkdown();
    };

    it("quotes an inner underlined segment without the enclosing tags", () => {
        const harness = renderController();
        harness.render(undefined);
        expect(selectRange(harness, "Vor <u>unterstrichener Welt hier</u> nach", "strichener", "Welt")).toBe("strichener Welt");
    });

    it("keeps the opening tag when the selection starts at the mark's start (contract)", () => {
        const harness = renderController();
        harness.render(undefined);
        expect(selectRange(harness, "Vor <u>unterstrichener Welt hier</u> nach", "unterstrichener", "Welt")).toBe("<u>unterstrichener Welt");
    });

    it("keeps the underline tags when the selection covers the whole mark", () => {
        const harness = renderController();
        harness.render(undefined);
        expect(selectRange(harness, "Vor <u>unterstrichener Welt</u> nach", "unterstrichener", "Welt")).toBe("<u>unterstrichener Welt</u>");
    });

    it("keeps verbatim markdown when the selection crosses the closing tag", () => {
        const harness = renderController();
        harness.render(undefined);
        expect(selectRange(harness, "Vor <u>unterstrichener Welt</u> nach", "strichener", "nach")).toBe("strichener Welt</u> nach");
    });

    it("reports exact caret offsets inside underlined text", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("Vor <u>hallo Welt</u> nach");
        });
        const editor = harness.current.editor!;
        const offset = caretMarkdownOffset(editor, posOf(editor, "hallo") + 2);
        const markdown = harness.current.getMarkdown();
        expect(offset).toBe(markdown.indexOf("llo Welt"));
        expect(markdown.slice(offset!, offset! + 3)).toBe("llo");
    });

    it("reports exact caret offsets inside bold text", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("Vor **krasser Welt** nach");
        });
        const editor = harness.current.editor!;
        const offset = caretMarkdownOffset(editor, posOf(editor, "krasser") + 3);
        const markdown = harness.current.getMarkdown();
        expect(offset).toBe(markdown.indexOf("sser Welt"));
        expect(markdown.slice(offset!, offset! + 3)).toBe("sse");
    });
});

describe("image paste handling", () => {
    const firePaste = (harness: ReturnType<typeof renderController>, text: string) => {
        const editor = harness.current.editor!;
        const event = {
            clipboardData: { getData: () => text },
            preventDefault: () => {}
        } as unknown as ClipboardEvent;
        let handled = false;
        editor.view.someProp("handlePaste", pasteHandler => {
            handled = pasteHandler(editor.view, event, prosemirrorModel.Slice.empty) === true;
            return true;
        });
        return handled;
    };

    it("keeps image-url pastes literal inside a code block", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("```\ncode line\n```");
            harness.current.setIsOpen(true);
            const editor = harness.current.editor!;
            const pos = posOf(editor, "code line") + 2;
            editor.chain().setTextSelection({ from: pos, to: pos }).run();
        });
        expect(firePaste(harness, "https://example.com/plan.png")).toBe(false);
        // the conversion is skipped: no image node may appear in the code block
        expect(harness.current.getMarkdown()).not.toContain("![");
    });

    it("keeps image-url pastes literal inside a code span", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("a `x` b");
            harness.current.setIsOpen(true);
            const editor = harness.current.editor!;
            const pos = posOf(editor, "x") + 1;
            editor.chain().setTextSelection({ from: pos, to: pos }).run();
        });
        expect(firePaste(harness, "https://example.com/plan.png")).toBe(false);
        expect(harness.current.getMarkdown()).not.toContain("![");
    });

    it("converts image-url pastes outside code contexts", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("");
            harness.current.setIsOpen(true);
        });
        expect(firePaste(harness, "https://example.com/plan.png")).toBe(true);
        expect(harness.current.getMarkdown()).toContain("![");
    });
});

describe("bare www link reload stability", () => {
    it("does not duplicate the invented-scheme URL when reloading stored canvas markdown", async () => {
        // simulates the persisted TipTap serialization of an agent-written
        // bare www.-link with its invented http:// mark
        loadCanvasStateMock.mockResolvedValue("[www.google.de](http://www.google.de/)");
        loadCanvasRevisionsMock.mockResolvedValue(emptyRevisions());

        const harness = renderController();
        harness.render(undefined);
        await harness.rerender("conv-1");

        const editor = harness.current.editor!;
        // the visible text stays the label; the click-mark pass re-marks it
        expect(editor.getText()).toBe("www.google.de");
        // a second ingest of the re-serialized markdown is text-stable
        harness.current.setMarkdown(harness.current.getMarkdown());
        expect(harness.current.editor!.getText()).toBe("www.google.de");
    });
});

describe("agent change review", () => {
    const runCanvasTurn = (harness: ReturnType<typeof renderController>, before: string, after: string) => {
        act(() => {
            harness.current.setMarkdown(before);
            harness.current.beginRun();
            harness.current.beginAgentCanvasWrite();
            harness.current.applyStreamEvent({ state: "UPDATE", content: after, metadata: { canvas_revision: 1 } });
            harness.current.finishAgentCanvasWrite();
            harness.current.unlock();
        });
    };

    const reviewElement = (harness: ReturnType<typeof renderController>, action: "accept" | "reject") =>
        harness.current.editor!.view.dom.querySelector(`[data-canvas-review-action="${action}"]`) as HTMLElement | null;

    it("shows pending changes after a canvas turn and keeps the document semantic", () => {
        const harness = renderController();
        harness.render(undefined);

        runCanvasTurn(harness, "Der Hund läuft schnell.", "Der Hund rennt sehr schnell.");

        // Most of the sentence changed: one decision between the complete strings.
        expect(harness.current.pendingChangeCount).toBe(1);
        // Review markup is view-only: the agent and snapshots only ever see the new text.
        expect(harness.current.getMarkdown()).toBe("Der Hund rennt sehr schnell.");
        expect(harness.current.toCanvasState()?.content).toBe("Der Hund rennt sehr schnell.");
        // One baseline revision (the pre-turn document) is stored per turn.
        expect(harness.current.revisions.auto).toHaveLength(2);
        expect(harness.current.revisions.auto.map(entry => entry.source)).toEqual(["agent", "agent_result"]);
        expect(reviewElement(harness, "accept")).not.toBeNull();
        expect(reviewElement(harness, "reject")).not.toBeNull();
    });

    it("auto-accepts pending changes when the agent writes again", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "Alt", "Neu");

        act(() => {
            harness.current.beginRun();
            harness.current.beginAgentCanvasWrite();
        });
        expect(harness.current.pendingChangeCount).toBe(0);

        act(() => {
            harness.current.applyStreamEvent({ state: "UPDATE", content: "Noch neuer", metadata: { canvas_revision: 1 } });
            harness.current.finishAgentCanvasWrite();
        });
        expect(harness.current.pendingChangeCount).toBe(1);
        expect(harness.current.getMarkdown()).toBe("Noch neuer");
        // Without user edits between the turns the unchanged state merges:
        // turn 1's "after" entry is retagged to the new "before" role.
        expect(harness.current.revisions.auto.map(entry => entry.source)).toEqual(["agent", "agent", "agent_result"]);
    });

    it("stores one generated-content entry for create and immediate agent edit", () => {
        const harness = renderController();
        harness.render(undefined);

        // First write into a blank canvas: generated content is the "after" entry.
        act(() => {
            harness.current.beginAgentCanvasWrite();
            harness.current.applyStreamEvent({ state: "UPDATE", content: "Erster Agententwurf", metadata: { canvas_revision: 1 } });
            harness.current.finishAgentCanvasWrite();
        });
        expect(harness.current.revisions.auto.map(entry => entry.source)).toEqual(["agent_result"]);

        // Direct agent edit: the unchanged draft retags to the "before" role,
        // the edit itself becomes the new "after" entry — no duplicate.
        runCanvasTurn(harness, "Erster Agententwurf", "Erster Agententwurf mit Änderung");
        expect(harness.current.revisions.auto).toHaveLength(2);
        expect(harness.current.revisions.auto.map(entry => entry.source)).toEqual(["agent", "agent_result"]);
    });

    it("keeps the after-entry visible for a fully rejected change", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "Alt", "Neu");

        act(() => {
            harness.current.rejectAllChanges();
        });
        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.getMarkdown()).toBe("Alt");
        // Rejections store nothing new: the raw agent output stays in the ring
        // and the drawer shows its diff against the reverted document.
        expect(harness.current.revisions.auto).toHaveLength(2);
        expect(harness.current.revisions.auto.map(entry => entry.source)).toEqual(["agent", "agent_result"]);
    });

    it("reviews an agent edit on an image-only canvas instead of auto-approving it", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "![Bild](https://example.com/bild.png)", "Text statt Bild");
        // Image nodes are content: the edit needs a review and its version pair.
        expect(harness.current.pendingChangeCount).toBe(1);
        expect(harness.current.revisions.auto.map(entry => entry.source)).toEqual(["agent", "agent_result"]);
    });

    it("auto-approves a first write that inserts only an image", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "", "![Bild](https://example.com/bild.png)");
        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.revisions.auto.map(entry => entry.source)).toEqual(["agent_result"]);
    });

    it("keeps a pending review when a restore reproduces the current document", () => {
        const storeManualSnapshotOfCurrent = (harness: ReturnType<typeof renderController>) => {
            harness.current.snapshot("manual");
        };
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "Alt", "Neu");
        expect(harness.current.pendingChangeCount).toBe(1);
        act(() => {
            storeManualSnapshotOfCurrent(harness);
        });
        const revision = harness.current.revisions.manual[0].revision;
        act(() => {
            harness.current.restore(revision);
        });
        // A no-op restore must not settle the open review.
        expect(harness.current.pendingChangeCount).toBe(1);
    });

    it("retags a restored document as the before-agent baseline", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("Version B");
            harness.current.snapshot("manual");
            harness.current.setMarkdown("Version A");
            harness.current.snapshot("manual");
            harness.current.setMarkdown("Version B");
        });
        const revisionA = harness.current.revisions.manual.find(entry => JSON.stringify(entry.doc_json).includes("Version A"))!.revision;
        act(() => harness.current.restore(revisionA));
        expect(harness.current.revisions.auto.at(-1)?.source).toBe("restore");
        harness.current.unlock();
        runCanvasTurn(harness, "Version A", "Version C");

        expect(harness.current.revisions.auto.map(entry => entry.source)).toEqual(["restore_before", "agent", "agent_result"]);
        expect(JSON.stringify(harness.current.revisions.auto[1].doc_json)).toContain("Version A");
    });

    it("stores nothing when an agent write changes nothing", () => {
        const harness = renderController();
        harness.render(undefined);

        runCanvasTurn(harness, "Selber Text", "Selber Text");
        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.revisions.auto).toHaveLength(0);
    });

    it("leaves pending changes alone when the run does not touch the canvas", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "Alt", "Neu");

        act(() => {
            harness.current.beginRun();
            harness.current.unlock();
        });
        expect(harness.current.pendingChangeCount).toBe(1);
    });

    it("accepts a change by clicking its green markup", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "Alt", "Neu");

        act(() => {
            reviewElement(harness, "accept")!.click();
        });
        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.getMarkdown()).toBe("Neu");
        expect(reviewElement(harness, "accept")).toBeNull();
    });

    it("rejects a change by clicking its red strikethrough markup", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "Der Hund läuft schnell.", "Der Hund rennt sehr schnell.");

        act(() => {
            reviewElement(harness, "reject")!.click();
        });
        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.getMarkdown()).toBe("Der Hund läuft schnell.");
    });

    it("disables and guards individual rejection while a run is locked", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "Alt", "Neu");

        act(() => harness.current.beginRun());
        const reject = reviewElement(harness, "reject") as HTMLButtonElement;
        expect(reject.disabled).toBe(true);
        const changeId = reject.getAttribute("data-canvas-review-change")!;
        act(() => harness.current.rejectChange(changeId));
        expect(harness.current.getMarkdown()).toBe("Neu");
        expect(harness.current.pendingChangeCount).toBe(1);

        act(() => harness.current.unlock());
        const unlockedReject = reviewElement(harness, "reject") as HTMLButtonElement;
        expect(unlockedReject.disabled).toBe(false);
        act(() => unlockedReject.click());
        expect(harness.current.getMarkdown()).toBe("Alt");
        expect(harness.current.pendingChangeCount).toBe(0);
    });

    it("exposes a locked block rejection widget as disabled", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "A\n\nB", "New");
        act(() => harness.current.beginRun());
        const reject = harness.current.editor!.view.dom.querySelector<HTMLButtonElement>('button[data-canvas-review-action="reject"]');
        expect(reject).not.toBeNull();

        expect(reject?.disabled).toBe(true);
        const changeId = reject!.getAttribute("data-canvas-review-change")!;
        act(() => harness.current.rejectChange(changeId));
        expect(harness.current.pendingChangeCount).toBe(1);
        expect(harness.current.getMarkdown()).toBe("New");
    });

    it("does not accept a block change when its link is clicked", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "Old [link](https://example.com)", "# New [link](https://example.com)");
        expect(harness.current.pendingChangeCount).toBe(1);

        const markedBlock = harness.current.editor!.view.dom.querySelector('[data-canvas-review-action="accept"]');
        const link = markedBlock?.querySelector("a");
        expect(link).not.toBeNull();
        act(() => link!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));

        expect(harness.current.pendingChangeCount).toBe(1);
        expect(harness.current.getMarkdown()).toContain("New");
    });

    it("preserves document order when tied deletions are rejected individually", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "A\n\nB\n\nC\n\nD", "B\n\nD");
        expect(harness.current.pendingChangeCount).toBe(2);

        const editor = harness.current.editor!;
        act(() => editor.view.dispatch(editor.state.tr.delete(0, 3)));
        expect(harness.current.getMarkdown()).toBe("D");

        const rejectC = Array.from(editor.view.dom.querySelectorAll<HTMLButtonElement>('button[data-canvas-review-action="reject"]')).find(element =>
            element.getAttribute("aria-label")?.includes("C")
        );
        expect(rejectC).toBeDefined();
        act(() => rejectC!.click());
        const rejectA = Array.from(editor.view.dom.querySelectorAll<HTMLButtonElement>('button[data-canvas-review-action="reject"]')).find(element =>
            element.getAttribute("aria-label")?.includes("A")
        );
        expect(rejectA).toBeDefined();
        act(() => rejectA!.click());

        expect(harness.current.getMarkdown()).toBe("A\n\nC\n\nD");
        expect(harness.current.pendingChangeCount).toBe(0);
    });

    it("keeps a text-limit-blocked rejection pending and retryable", () => {
        canvasLimitsMock.editorLimitChars = 15;
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "Start new extra", "Start new");
        const editor = harness.current.editor!;
        act(() => editor.commands.insertContentAt(editor.state.doc.content.size - 1, "123456"));
        expect(harness.current.getMarkdown()).toBe("Start new123456");

        const blocked = vi.fn();
        window.addEventListener("mucgpt-canvas-reject-blocked", blocked);
        act(() => reviewElement(harness, "reject")!.click());
        expect(blocked).toHaveBeenCalledOnce();
        expect(harness.current.pendingChangeCount).toBe(1);
        expect(harness.current.getMarkdown()).toBe("Start new123456");

        act(() => editor.commands.deleteRange({ from: posOf(editor, "123456"), to: posOf(editor, "123456") + 6 }));
        act(() => reviewElement(harness, "reject")!.click());
        window.removeEventListener("mucgpt-canvas-reject-blocked", blocked);

        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.getMarkdown()).toBe("Start new extra");
    });

    it("keeps the review when copy-in is rejected by the editor text limit", () => {
        canvasLimitsMock.editorLimitChars = 12;
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "Old", "New");
        expect(harness.current.pendingChangeCount).toBe(1);

        act(() => harness.current.setMarkdown("This replacement is far too long"));

        expect(harness.current.getMarkdown()).toBe("New");
        expect(harness.current.pendingChangeCount).toBe(1);
        act(() => reviewElement(harness, "reject")!.click());
        expect(harness.current.getMarkdown()).toBe("Old");
        expect(harness.current.pendingChangeCount).toBe(0);
    });

    it("preserves pending review ranges when an end paste has no room", () => {
        canvasLimitsMock.editorLimitChars = 6;
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "A\n\nBCDE", "Z\n\nBCDE");
        const editor = harness.current.editor!;
        const paragraph = (text: string) => editor.schema.node("paragraph", null, editor.schema.text(text));
        const append = editor.state.tr.insert(editor.state.doc.content.size, Fragment.fromArray([paragraph("F"), paragraph("G")]));

        act(() => editor.view.dispatch(append));

        expect(harness.current.getMarkdown()).toBe("Z\n\nBCDE");
        expect(harness.current.pendingChangeCount).toBe(1);
        act(() => reviewElement(harness, "reject")!.click());
        expect(harness.current.getMarkdown()).toBe("A\n\nBCDE");
    });

    it("drops only pending changes whose ranges no longer fit after limit-driven editor recreation", async () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "Start old", "Start replacement");
        expect(harness.current.pendingChangeCount).toBe(1);

        canvasLimitsMock.editorLimitChars = 9;
        canvasLimitsMock.warnChars = 8;
        await harness.rerender(undefined);

        expect(harness.current.getMarkdown()).toBe("Start rep");
        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.editor!.view.dom.querySelector("[data-canvas-review-change]")).toBeNull();
    });

    it("auto-accepts only the edited phrase hunk and rejects another independently", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "Der Hund läuft schnell und bellt laut.", "Der Hund rennt schnell und bellt leise.");
        expect(harness.current.pendingChangeCount).toBe(2);

        act(() => {
            const editor = harness.current.editor!;
            editor
                .chain()
                .insertContentAt(posOf(editor, "rennt") + 2, "X")
                .run();
        });
        expect(harness.current.pendingChangeCount).toBe(1);
        expect(harness.current.getMarkdown()).toContain("reXnnt");

        act(() => {
            reviewElement(harness, "reject")!.click();
        });
        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.getMarkdown()).toBe("Der Hund reXnnt schnell und bellt laut.");
    });

    it("rejects all changes by restoring the whole pre-turn document", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "Erster Absatz\n\nZweiter Absatz", "Geändert\n\nZweiter Absatz\n\nNeu");

        act(() => {
            harness.current.rejectAllChanges();
        });
        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.getMarkdown()).toBe("Erster Absatz\n\nZweiter Absatz");
    });

    it("reviews a paragraph edit that introduces an image and keeps the image on accept and reject", () => {
        const harness = renderController();
        harness.render(undefined);
        // The serializer emits bare destinations for URLs that need no wrapping.
        const image = "![Bild](https://example.com/bild.png)";

        runCanvasTurn(harness, "Ein Paragraf ohne Bild.", "Ein Paragraf mit ![Bild](https://example.com/bild.png) im Text.");
        // The image makes the paragraph non-inline-diffable: one whole-block decision.
        expect(harness.current.pendingChangeCount).toBe(1);
        const countImages = () => {
            let images = 0;
            harness.current.editor!.state.doc.descendants(node => {
                if (node.type.name === "image") images += 1;
                return true;
            });
            return images;
        };
        expect(countImages()).toBe(1);
        expect(reviewElement(harness, "accept")).not.toBeNull();

        act(() => {
            reviewElement(harness, "accept")!.click();
        });
        expect(harness.current.pendingChangeCount).toBe(0);
        expect(countImages()).toBe(1);
        expect(harness.current.getMarkdown()).toContain(image);

        runCanvasTurn(harness, `Ein Paragraf mit ${image} im Text.`, "Ein Paragraf ohne Bild.");
        expect(harness.current.pendingChangeCount).toBe(1);
        act(() => {
            reviewElement(harness, "reject")!.click();
        });
        expect(harness.current.pendingChangeCount).toBe(0);
        expect(countImages()).toBe(1);
        expect(harness.current.getMarkdown()).toContain(image);
    });

    it("describes image-only changes in the control tooltips", () => {
        const harness = renderController();
        harness.render(undefined);

        runCanvasTurn(harness, "Ein Satz.\n\n![Bild](https://example.com/bild.png)", "Ein Satz.");
        expect(harness.current.pendingChangeCount).toBe(1);
        const acceptTooltip = reviewElement(harness, "accept")!.getAttribute("aria-label");
        const rejectTooltip = reviewElement(harness, "reject")!.getAttribute("aria-label");
        expect(acceptTooltip).toContain("Bild (https://example.com/bild.png)");
        expect(rejectTooltip).toContain("Bild (https://example.com/bild.png)");
        // The red widget must show the removed image visibly, not as the
        // editor's contentless non-fetching span serialization.
        const deletionWidget = Array.from(harness.current.editor!.view.dom.querySelectorAll<HTMLElement>('[contenteditable="false"]')).find(element =>
            element.textContent?.includes("Bild (https://example.com/bild.png)")
        );
        expect(deletionWidget?.textContent).toContain("Bild (https://example.com/bild.png)");
        expect(harness.current.editor!.view.dom.querySelector('button[data-canvas-review-action="reject"]')).not.toBeNull();

        act(() => {
            reviewElement(harness, "accept")!.click();
        });
        expect(harness.current.getMarkdown()).toBe("Ein Satz.");

        runCanvasTurn(harness, "Ein Satz.", "Ein Satz.\n\n![Foto](https://example.com/foto.png)");
        expect(harness.current.pendingChangeCount).toBe(1);
        expect(reviewElement(harness, "reject")!.getAttribute("aria-label")).toContain("Foto (https://example.com/foto.png)");
        act(() => {
            reviewElement(harness, "reject")!.click();
        });
        expect(harness.current.getMarkdown()).toBe("Ein Satz.");
    });

    it("describes link changes in tooltips and widgets", () => {
        const harness = renderController();
        harness.render(undefined);

        // Labeled link inside a rewritten block.
        runCanvasTurn(harness, "Vorher mit [München](https://www.muenchen.de) drin", "Jetzt ohne Link");
        expect(harness.current.pendingChangeCount).toBe(1);
        const rejectLabel = reviewElement(harness, "reject")!.getAttribute("aria-label")!;
        expect(rejectLabel).toContain("München");
        expect(rejectLabel).not.toMatch(/:\s*$/);

        // A bare unlabeled URL keeps its visible text.
        runCanvasTurn(harness, "Schau auf www.google.de dort", "Schau auf dort");
        expect(harness.current.pendingChangeCount).toBe(1);
        expect(reviewElement(harness, "reject")!.getAttribute("aria-label")).toContain("www.google.de");

        // Mixed paragraph: link and image both appear in the snippet.
        runCanvasTurn(harness, "Siehe [Doku](https://example.de/doku.pdf) und ![Bild](https://example.com/bild.png)", "Siehe beide");
        expect(harness.current.pendingChangeCount).toBe(1);
        const mixedReject = reviewElement(harness, "reject")!.getAttribute("aria-label")!;
        expect(mixedReject).toContain("Doku (https://example.de/doku.pdf)");
        const deletionWidget = Array.from(harness.current.editor!.view.dom.querySelectorAll<HTMLElement>('[contenteditable="false"]')).find(element =>
            element.textContent?.includes("Bild (https://example.com/bild.png)")
        );
        expect(deletionWidget?.textContent).toContain("Bild (https://example.com/bild.png)");
        expect(deletionWidget?.textContent).toContain("Doku (https://example.de/doku.pdf)");
    });

    it("keeps bare-url list items intact through ingestion and review", () => {
        const harness = renderController();
        harness.render(undefined);
        const candidates = [
            "- www.google.de",
            "- www.google.de\n",
            "Intro\n\n- www.google.de",
            "- [](<www.google.de>)",
            "- [](www.google.de)",
            "- first\n- www.google.de"
        ];
        for (const after of candidates) {
            runCanvasTurn(harness, "Alt", after);
            const markdown = harness.current.getMarkdown();
            // Unlabeled URLs keep their text; no empty-label "(url)" form may appear.
            expect(markdown).toContain("www.google.de");
            expect(markdown).not.toContain("(www.google.de)");
            expect(markdown).not.toContain("[](www");
        }
    });

    it("renders and resolves block-level changes", () => {
        const harness = renderController();
        harness.render(undefined);
        const table = "| A |\n| --- |\n| 1 |";

        runCanvasTurn(harness, "Text", `Text\n\n${table}`);
        expect(harness.current.pendingChangeCount).toBe(1);
        act(() => {
            reviewElement(harness, "accept")!.click();
        });
        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.getMarkdown()).toContain("| A |");

        runCanvasTurn(harness, `Text\n\n${table}`, "Text");
        expect(harness.current.pendingChangeCount).toBe(1);
        act(() => {
            reviewElement(harness, "reject")!.click();
        });
        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.getMarkdown()).toContain("| A |");
    });

    it("rejects all changes without discarding edits outside the changed blocks", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "Erster Absatz\n\nZweiter Absatz", "Erster Absatz\n\nGeänderter Absatz");

        act(() => {
            const editor = harness.current.editor!;
            editor.chain().insertContentAt(3, "X").run();
        });
        expect(harness.current.pendingChangeCount).toBe(1);

        act(() => {
            harness.current.rejectAllChanges();
        });
        expect(harness.current.getMarkdown()).toBe("ErXster Absatz\n\nZweiter Absatz");
    });

    it("auto-approves the initial write into a canvas without text", () => {
        const harness = renderController();
        harness.render(undefined);

        act(() => {
            harness.current.beginAgentCanvasWrite();
            harness.current.applyStreamEvent({ state: "UPDATE", content: "Erster Agententwurf", metadata: { canvas_revision: 1 } });
            harness.current.finishAgentCanvasWrite();
        });

        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.getMarkdown()).toBe("Erster Agententwurf");
        expect(harness.current.editor!.view.dom.querySelector("[data-canvas-review-change]")).toBeNull();
        // The new document is kept as the recovery revision (empty-server reload fallback).
        expect(harness.current.revisions.auto).toHaveLength(1);
        expect(JSON.stringify(harness.current.revisions.auto[0].doc_json)).toContain("Erster Agententwurf");
    });

    it("also auto-approves the initial write when the canvas only holds whitespace", () => {
        const harness = renderController();
        harness.render(undefined);

        act(() => {
            harness.current.setMarkdown("   ");
            harness.current.beginAgentCanvasWrite();
            harness.current.applyStreamEvent({ state: "UPDATE", content: "Erster Agententwurf", metadata: { canvas_revision: 1 } });
            harness.current.finishAgentCanvasWrite();
        });

        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.getMarkdown()).toBe("Erster Agententwurf");
    });

    it("auto-approves a first write after literal whitespace was typed into the blank paragraph", () => {
        const harness = renderController();
        harness.render(undefined);

        act(() => {
            const editor = harness.current.editor!;
            editor.view.dispatch(editor.state.tr.insertText("   ", 1));
            harness.current.beginAgentCanvasWrite();
            harness.current.applyStreamEvent({ state: "UPDATE", content: "First draft", metadata: { canvas_revision: 1 } });
            harness.current.finishAgentCanvasWrite();
        });

        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.revisions.auto.map(entry => entry.source)).toEqual(["agent_result"]);
    });

    it("does not add a revision or review when a restore restores the current document", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("Version A");
            harness.current.snapshot("manual");
        });
        const revision = harness.current.revisions.manual[0].revision;

        act(() => {
            harness.current.restore(revision);
        });
        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.revisions.auto).toHaveLength(0);
    });

    it("accepts all changes without touching the document", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "Alt", "Neu");

        act(() => {
            harness.current.acceptAllChanges();
        });
        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.getMarkdown()).toBe("Neu");
    });

    it("auto-accepts a change the user edits and keeps unrelated changes pending", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "Erster Absatz\n\nZweiter Absatz", "Erster Absatz\n\nGeänderter Absatz");
        expect(harness.current.pendingChangeCount).toBe(1);

        act(() => {
            const editor = harness.current.editor!;
            editor.chain().insertContentAt(3, "X").run();
        });
        // Editing the unchanged block must not settle the pending change.
        expect(harness.current.pendingChangeCount).toBe(1);

        act(() => {
            const editor = harness.current.editor!;
            editor
                .chain()
                .insertContentAt(posOf(editor, "Geänderter") + 2, "Y")
                .run();
        });
        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.getMarkdown()).toContain("GeYänderter");
    });

    it("auto-accepts a change the user formats and keeps unrelated changes pending", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "Erster Absatz\n\nZweiter Absatz\n\nDritter Absatz", "Erster Teil eins\n\nZweiter Teil zwei\n\nDritter Absatz");
        // Two word-level changes; the unchanged third paragraph is outside them.
        expect(harness.current.pendingChangeCount).toBe(2);

        act(() => {
            const editor = harness.current.editor!;
            // Bold a word inside the first pending replacement: mark steps keep
            // all positions, so only the range intersection can settle it.
            editor
                .chain()
                .setTextSelection({ from: posOf(editor, "Teil"), to: posOf(editor, "Teil") + 4 })
                .toggleBold()
                .run();
        });
        expect(harness.current.pendingChangeCount).toBe(1);

        act(() => {
            const editor = harness.current.editor!;
            // Bolding the unchanged paragraph outside both ranges leaves the
            // remaining change pending.
            editor
                .chain()
                .setTextSelection({ from: posOf(editor, "Dritter"), to: posOf(editor, "Dritter") + 4 })
                .toggleBold()
                .run();
        });
        expect(harness.current.pendingChangeCount).toBe(1);

        act(() => {
            const editor = harness.current.editor!;
            // "zwei" sits inside the second change's replacement hunk.
            editor
                .chain()
                .setTextSelection({ from: posOf(editor, "zwei"), to: posOf(editor, "zwei") + 4 })
                .toggleBold()
                .run();
        });
        expect(harness.current.pendingChangeCount).toBe(0);
    });

    it("reviews and rejects only the changed bullet of a list", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "- Der Hund läuft schnell\n- Zweiter Punkt", "- Der Hund rennt schnell\n- Zweiter Punkt");

        expect(harness.current.pendingChangeCount).toBe(1);
        act(() => {
            reviewElement(harness, "reject")!.click();
        });
        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.getMarkdown()).toBe("- Der Hund läuft schnell\n- Zweiter Punkt");
    });

    it("accepts an inserted bullet without touching the rest of the list", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "- A\n- B", "- A\n- Neuer Punkt\n- B");
        expect(harness.current.pendingChangeCount).toBe(1);
        const addedLabel = harness.current.editor!.view.dom.querySelector('[data-canvas-review-label="added"]');
        expect(addedLabel?.parentElement?.tagName).toBe("LI");
        expect(addedLabel?.parentElement?.parentElement?.tagName).toBe("UL");

        act(() => {
            reviewElement(harness, "accept")!.click();
        });
        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.getMarkdown()).toContain("Neuer Punkt");
        expect(harness.current.getMarkdown()).toContain("- A");
        expect(harness.current.getMarkdown()).toContain("- B");
    });

    it("renders block removals as readable content beside a separate reject button", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "- Erster Punkt\n- Zweiter Punkt", "Ersetzt");

        expect(harness.current.pendingChangeCount).toBe(1);
        // The red removal box renders the real list structure, not plain text.
        const redBox = Array.from(harness.current.editor!.view.dom.querySelectorAll<HTMLElement>('[contenteditable="false"]')).find(element =>
            element.textContent?.includes("Erster Punkt")
        );
        expect(redBox?.querySelector("ul li")).not.toBeNull();
        expect(redBox?.hasAttribute("aria-label")).toBe(false);
        const reject = harness.current.editor!.view.dom.querySelector<HTMLButtonElement>('button[data-canvas-review-action="reject"]');
        expect(reject?.getAttribute("aria-label")).toContain("Erster Punkt");
        act(() => reject!.click());
        expect(harness.current.pendingChangeCount).toBe(0);
        expect(harness.current.getMarkdown()).toBe("- Erster Punkt\n- Zweiter Punkt");
    });

    it("keeps full removed table content readable beyond the reject button excerpt", () => {
        const harness = renderController();
        harness.render(undefined);
        const finalReason = "The complete legal reason remains available in the final table cell.";
        const table = `| Reason |\n| --- |\n| ${"A detailed explanation ".repeat(4)}${finalReason} |`;
        runCanvasTurn(harness, table, "Replacement");

        const editorDom = harness.current.editor!.view.dom;
        const removedContent = Array.from(editorDom.querySelectorAll<HTMLElement>('[contenteditable="false"]')).find(element =>
            element.textContent?.includes(finalReason)
        );
        const reject = editorDom.querySelector<HTMLButtonElement>('button[data-canvas-review-action="reject"]');
        expect(removedContent?.querySelector("table")).not.toBeNull();
        expect(removedContent?.textContent).toContain(finalReason);
        expect(removedContent?.getAttribute("role")).toBeNull();
        expect(removedContent?.getAttribute("aria-label")).toBeNull();
        expect(reject?.getAttribute("aria-label")).toContain("canvas.review.keep_old:");
        expect(reject?.getAttribute("aria-label")).not.toContain(finalReason);
    });

    it("highlights all green parts of a change on hover", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "Eins", "Eins\n\nZwei\n\nDrei");
        expect(harness.current.pendingChangeCount).toBe(1);

        const greenParts = Array.from(harness.current.editor!.view.dom.querySelectorAll<HTMLElement>('[data-canvas-review-action="accept"]:not(button)'));
        expect(greenParts.length).toBeGreaterThan(1);

        act(() => {
            greenParts[0].dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        });
        const hovered = greenParts.filter(element => element.classList.contains(insertionHoverClass));
        expect(hovered).toHaveLength(greenParts.length);

        act(() => {
            greenParts[0].dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
        });
        expect(greenParts.some(element => element.classList.contains(insertionHoverClass))).toBe(false);
    });

    it("uses context-aware control tooltips per change kind", () => {
        const harness = renderController();
        harness.render(undefined);

        // Delete-only: accepting removes the old text, rejecting keeps it.
        runCanvasTurn(harness, "Erster Absatz\n\nZweiter Absatz", "Erster Absatz");
        const redBox = Array.from(harness.current.editor!.view.dom.querySelectorAll<HTMLElement>('[contenteditable="false"]')).find(element =>
            element.textContent?.includes("Zweiter Absatz")
        ) as HTMLElement;
        expect(redBox.title).toContain("canvas.review.keep_old:");
        expect(redBox.title).toContain("Zweiter Absatz");
        const check = harness.current.editor!.view.dom.querySelector('[data-canvas-review-action="accept"]') as HTMLElement;
        expect(check.title).toContain("canvas.review.remove_old:");
        expect(check.title).toContain("Zweiter Absatz");

        act(() => {
            harness.current.rejectAllChanges();
        });

        // Insert-only: rejecting removes the new text, accepting keeps it; the
        // green block announces the same acceptance.
        runCanvasTurn(harness, "Erster Absatz", "Erster Absatz\n\nNeuer Absatz");
        const cross = harness.current.editor!.view.dom.querySelector('[data-canvas-review-action="reject"]') as HTMLElement;
        expect(cross.title).toContain("canvas.review.remove_new:");
        expect(cross.title).toContain("Neuer Absatz");
        const acceptElements = Array.from(harness.current.editor!.view.dom.querySelectorAll<HTMLElement>('[data-canvas-review-action="accept"]'));
        expect(acceptElements.length).toBeGreaterThan(1);
        for (const element of acceptElements) {
            expect(element.title).toContain("canvas.review.accept_new:");
            expect(element.title).toContain("Neuer Absatz");
        }
    });

    it("reviews a version restore and reverts it when rejected", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("Version A");
            harness.current.snapshot("manual");
            harness.current.setMarkdown("Version B");
        });
        const revision = harness.current.revisions.manual[0].revision;

        act(() => {
            harness.current.restore(revision);
        });
        expect(harness.current.getMarkdown()).toBe("Version A");
        expect(harness.current.pendingChangeCount).toBe(1);

        act(() => {
            harness.current.rejectAllChanges();
        });
        expect(harness.current.getMarkdown()).toBe("Version B");
        expect(harness.current.pendingChangeCount).toBe(0);
    });

    it("stores the pre-restore state as its own version pair", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("Version A");
            harness.current.snapshot("manual");
            harness.current.setMarkdown("Version B");
        });
        const revision = harness.current.revisions.manual[0].revision;

        act(() => {
            harness.current.restore(revision);
        });
        expect(harness.current.revisions.auto).toHaveLength(2);
        expect(harness.current.revisions.auto.map(entry => entry.source)).toEqual(["restore_before", "restore"]);
        expect(JSON.stringify(harness.current.revisions.auto[0].doc_json)).toContain("Version B");
        expect(JSON.stringify(harness.current.revisions.auto[1].doc_json)).toContain("Version A");

        // Accepting the restore keeps the pre-restore state restorable.
        act(() => {
            harness.current.acceptAllChanges();
        });
        expect(harness.current.getMarkdown()).toBe("Version A");
        const preRestoreRevision = harness.current.revisions.auto[0].revision;
        act(() => {
            harness.current.restore(preRestoreRevision);
        });
        expect(harness.current.getMarkdown()).toBe("Version B");
        expect(harness.current.pendingChangeCount).toBe(1);
        act(() => {
            harness.current.acceptAllChanges();
        });
        expect(harness.current.getMarkdown()).toBe("Version B");
    });

    it("retags an identical restore checkpoint before a consecutive restore", () => {
        const harness = renderController();
        harness.render(undefined);
        act(() => {
            harness.current.setMarkdown("Version A");
            harness.current.snapshot("manual");
            harness.current.setMarkdown("Version B");
            harness.current.snapshot("manual");
            harness.current.setMarkdown("Version C");
            harness.current.snapshot("manual");
            harness.current.setMarkdown("Version B");
        });
        const revisionA = harness.current.revisions.manual.find(entry => JSON.stringify(entry.doc_json).includes("Version A"))!.revision;
        const revisionC = harness.current.revisions.manual.find(entry => JSON.stringify(entry.doc_json).includes("Version C"))!.revision;

        act(() => harness.current.restore(revisionA));
        expect(harness.current.revisions.auto.map(entry => entry.source)).toEqual(["restore_before", "restore"]);
        act(() => harness.current.restore(revisionC));

        expect(harness.current.revisions.auto.map(entry => entry.source)).toEqual(["restore_before", "restore_before", "restore"]);
        expect(JSON.stringify(harness.current.revisions.auto[1].doc_json)).toContain("Version A");
        expect(harness.current.getMarkdown()).toBe("Version C");
    });

    it("keeps the active review and revision history when the editor filters a restore", () => {
        const harness = renderController();
        harness.render(undefined);
        runCanvasTurn(harness, "Alt", "Neu");
        const editor = harness.current.editor!;
        editor.registerPlugin(
            new Plugin({
                filterTransaction: tr => !tr.docChanged || !tr.doc.textContent.includes("Blocked revision")
            })
        );
        harness.current.revisions.manual.push({
            revision: 99,
            doc_json: editor.schema.node("doc", null, [editor.schema.node("paragraph", null, [editor.schema.text("Blocked revision")])]).toJSON(),
            timestamp: Date.now(),
            source: "manual"
        });
        const revisionsBefore = harness.current.revisions.auto.map(entry => entry.source);

        act(() => harness.current.restore(99));

        expect(harness.current.getMarkdown()).toBe("Neu");
        expect(harness.current.pendingChangeCount).toBe(1);
        expect(harness.current.revisions.auto.map(entry => entry.source)).toEqual(revisionsBefore);
    });
});
