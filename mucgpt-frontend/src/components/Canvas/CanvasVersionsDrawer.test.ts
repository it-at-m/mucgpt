// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("react-i18next", () => ({
    useTranslation: () => ({ t: (key: string) => key, i18n: { language: "de" } })
}));
vi.mock("../../context/ConfigContext", () => ({ useConfigContext: () => ({ allowed_link_domains: [] }) }));

import { CanvasVersionsDrawer } from "./CanvasVersionsDrawer";
import { canvasExtensions } from "./canvasExtensions";
import { getSchema } from "@tiptap/core";
import { parseCanvasRevisions, type CanvasRevisions } from "../../service/canvasStorage";
import type { CanvasControllerInstance } from "../../hooks/useCanvasController";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const controllerFor = (revisions: CanvasRevisions): CanvasControllerInstance => ({ revisions, restore: () => {} }) as unknown as CanvasControllerInstance;

const cleanups: (() => void)[] = [];
afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()!();
    document.body.innerHTML = "";
});

const renderDrawerWith = (controller: CanvasControllerInstance): HTMLElement[] => {
    act(() => {
        const container = document.createElement("div");
        document.body.appendChild(container);
        const root: Root = createRoot(container);
        root.render(createElement(CanvasVersionsDrawer, { open: true, onClose: () => {}, controller }));
        cleanups.push(() => act(() => root.unmount()));
    });
    return Array.from(document.body.querySelectorAll("article"));
};

const renderDrawer = (revisions: CanvasRevisions): HTMLElement[] => renderDrawerWith(controllerFor(revisions));

const previewOf = (article: HTMLElement): string => (article.querySelectorAll("div")[1] as HTMLElement).innerHTML;
const visibleDiffText = (node: Element | null): string | null => {
    if (!node) return null;
    const clone = node.cloneNode(true) as HTMLElement;
    clone.querySelectorAll("[data-canvas-diff-a11y]").forEach(label => label.remove());
    return clone.textContent;
};

describe("CanvasVersionsDrawer", () => {
    it("renders an empty preview instead of crashing on malformed doc_json", () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        const articles = renderDrawer({
            auto: [{ revision: 1, doc_json: { type: "doc", content: [{ type: "doesNotExist" }] }, timestamp: 1, source: "agent" }],
            manual: []
        });
        expect(articles).toHaveLength(1);
        expect(previewOf(articles[0])).toBe("");
        consoleError.mockRestore();
    });

    it("renders a sanitized preview for valid doc_json", () => {
        const articles = renderDrawer({
            auto: [
                {
                    revision: 1,
                    doc_json: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello preview" }] }] },
                    timestamp: 1,
                    source: "agent"
                }
            ],
            manual: []
        });
        expect(articles).toHaveLength(1);
        expect(previewOf(articles[0])).toContain("Hello preview");
    });

    it("renders a diff to the current text, the close action and the diff caption", () => {
        const schema = getSchema(canvasExtensions());
        const currentDoc = schema.nodeFromJSON({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Aktueller Text" }] }] });
        renderDrawerWith({
            revisions: {
                auto: [
                    {
                        revision: 1,
                        doc_json: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Alter Text" }] }] },
                        timestamp: 1,
                        source: "agent"
                    }
                ],
                manual: []
            },
            restore: () => {},
            editor: { state: { doc: currentDoc, schema } }
        } as unknown as CanvasControllerInstance);

        const text = document.body.textContent ?? "";
        expect(text).toContain("canvas.versions.diff_caption");
        expect(text).toContain("Alter");
        expect(text).toContain("Aktueller");
        expect(document.querySelector('[aria-label="canvas.versions.close"]')).not.toBeNull();
    });

    it("renders an image-only difference as visible alt (url) text in the diff", () => {
        const schema = getSchema(canvasExtensions());
        const currentDoc = schema.nodeFromJSON({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Aktueller Text" }] }] });
        renderDrawerWith({
            revisions: {
                auto: [
                    {
                        revision: 1,
                        doc_json: {
                            type: "doc",
                            content: [
                                { type: "paragraph", content: [{ type: "text", text: "Aktueller Text" }] },
                                { type: "paragraph", content: [{ type: "image", attrs: { src: "https://example.com/bild.png", alt: "Bild" } }] }
                            ]
                        },
                        timestamp: 1,
                        source: "agent"
                    }
                ],
                manual: []
            },
            restore: () => {},
            editor: { state: { doc: currentDoc, schema } }
        } as unknown as CanvasControllerInstance);

        const text = document.body.textContent ?? "";
        expect(text).toContain("canvas.versions.diff_caption");
        // The deleted image must not vanish into the non-fetching span serialization.
        expect(text).toContain("Bild (https://example.com/bild.png)");
    });

    it("renders a no-difference line for a revision equal to the current text", () => {
        const schema = getSchema(canvasExtensions());
        const docJson = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Aktueller Text" }] }] };
        const currentDoc = schema.nodeFromJSON(docJson);
        renderDrawerWith({
            revisions: {
                auto: [{ revision: 1, doc_json: docJson, timestamp: 1, source: "autosave" }],
                manual: []
            },
            restore: () => {},
            editor: { state: { doc: currentDoc, schema } }
        } as unknown as CanvasControllerInstance);

        const text = document.body.textContent ?? "";
        expect(text).toContain("canvas.versions.no_difference");
        expect(text).not.toContain("canvas.versions.diff_caption");
        // The full content preview is replaced by the compact line.
        expect(text).not.toContain("Aktueller Text");
    });

    it("compares a revision after applying the same link policy as restore", () => {
        const schema = getSchema(canvasExtensions());
        const doc = (href: string) => schema.node("doc", null, [schema.node("paragraph", null, [schema.text("link", [schema.mark("link", { href })])])]);
        const currentDoc = doc("https://external.example/path");
        const storedRevision = {
            type: "doc",
            content: [
                {
                    type: "paragraph",
                    content: [{ type: "text", text: "link", marks: [{ type: "link", attrs: { href: "https://external.example/path?secret=1#part" } }] }]
                }
            ]
        };

        renderDrawerWith({
            revisions: { auto: [{ revision: 1, doc_json: storedRevision, timestamp: 1, source: "manual" }], manual: [] },
            restore: () => {},
            editor: { state: { doc: currentDoc, schema } }
        } as unknown as CanvasControllerInstance);

        expect(document.body.textContent).toContain("canvas.versions.no_difference");
        expect(document.body.textContent).not.toContain("canvas.versions.diff_caption");
    });

    it("marks exactly the changed word inside formatted text (review parity)", () => {
        const schema = getSchema(canvasExtensions());
        const bold = { type: "bold" };
        const italic = { type: "italic" };
        const underline = { type: "underline" };
        const paragraphWith = (word: string) => ({
            type: "paragraph",
            content: [
                { type: "text", text: "Test", marks: [bold] },
                { type: "text", text: " " },
                { type: "text", text: word, marks: [italic] },
                { type: "text", text: " " },
                { type: "text", text: "different", marks: [underline] },
                { type: "text", text: " alt" }
            ]
        });
        const currentDoc = schema.nodeFromJSON({ type: "doc", content: [paragraphWith("with")] });
        const revisionDocJson = { type: "doc", content: [paragraphWith("without")] };

        renderDrawerWith({
            revisions: { auto: [{ revision: 1, doc_json: revisionDocJson, timestamp: 1, source: "agent" }], manual: [] },
            restore: () => {},
            editor: { state: { doc: currentDoc, schema } }
        } as unknown as CanvasControllerInstance);

        const greenSpan = document.querySelectorAll('[data-canvas-diff-word="insert"]');
        expect(greenSpan).toHaveLength(1);
        expect(visibleDiffText(greenSpan[0])).toBe("without");
        // No band styling on the entry: only the words carry the marks.
        const mergedEntry = document.querySelector('[data-canvas-diff-kind="replace"]')!;
        expect(mergedEntry?.className).not.toContain("diffInsertion");
        expect(visibleDiffText(mergedEntry)).toBe("Test withwithout different alt");
    });

    it("marks the changed words inside an otherwise unchanged bullet item", () => {
        const schema = getSchema(canvasExtensions());
        const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
        const currentDoc = schema.nodeFromJSON({
            type: "doc",
            content: [paragraph("Bleibt"), { type: "bulletList", content: [{ type: "listItem", content: [paragraph("Der Hund läuft schnell.")] }] }]
        });
        const revisionDocJson = {
            type: "doc",
            content: [paragraph("Bleibt"), { type: "bulletList", content: [{ type: "listItem", content: [paragraph("Der Hund rennt schnell.")] }] }]
        };

        renderDrawerWith({
            revisions: { auto: [{ revision: 1, doc_json: revisionDocJson, timestamp: 1, source: "agent" }], manual: [] },
            restore: () => {},
            editor: { state: { doc: currentDoc, schema } }
        } as unknown as CanvasControllerInstance);

        // One inline-pass entry (review parity): the item shows once, with the
        // removed "läuft" struck before the added "rennt"; marker and context
        // words stay unmarked.
        expect(document.querySelectorAll('[data-canvas-diff-kind]:not([data-canvas-diff-kind="equal"])')).toHaveLength(1);
        const redWords = Array.from(document.querySelectorAll('[data-canvas-diff-word="delete"]')).map(visibleDiffText);
        const greenWords = Array.from(document.querySelectorAll('[data-canvas-diff-word="insert"]')).map(visibleDiffText);
        expect(redWords).toEqual(["läuft"]);
        expect(greenWords).toEqual(["rennt"]);
        expect(Array.from(document.querySelectorAll("[data-canvas-diff-a11y]")).map(node => node.textContent)).toEqual([
            "canvas.review.removed_text ",
            "canvas.review.added_text "
        ]);
        const mergedEntry = document.querySelector('[data-canvas-diff-kind="replace"]')!;
        expect(visibleDiffText(mergedEntry)).toBe("Der Hund läuftrennt schnell.");
        expect(mergedEntry.querySelector("ul li")).not.toBeNull();
    });

    it("coalesces several word ranges of one paragraph into one diff entry", () => {
        const schema = getSchema(canvasExtensions());
        const textWithWords = (a: string, b: string) => ({
            type: "paragraph",
            content: [{ type: "text", text: `Erste ${a} und viele weitere Worte dann ${b} als Ende.` }]
        });
        const currentDoc = schema.nodeFromJSON({ type: "doc", content: [textWithWords("eins", "zwei")] });
        const revisionDocJson = { type: "doc", content: [textWithWords("drei", "vier")] };

        renderDrawerWith({
            revisions: { auto: [{ revision: 1, doc_json: revisionDocJson, timestamp: 1, source: "agent" }], manual: [] },
            restore: () => {},
            editor: { state: { doc: currentDoc, schema } }
        } as unknown as CanvasControllerInstance);

        // One inline-pass entry with both word pairs struck/marked; equal
        // entries stay single.
        expect(document.querySelectorAll('[data-canvas-diff-kind="replace"]')).toHaveLength(1);
        expect(document.querySelectorAll('[data-canvas-diff-word="delete"]').length).toBe(2);
        expect(document.querySelectorAll('[data-canvas-diff-word="insert"]').length).toBe(2);
        expect(visibleDiffText(document.querySelector('[data-canvas-diff-kind="replace"]'))).toBe(
            "Erste einsdrei und viele weitere Worte dann zweivier als Ende."
        );
    });

    it("renders removed list content formatted in the diff", () => {
        const schema = getSchema(canvasExtensions());
        const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
        const currentDoc = schema.nodeFromJSON({
            type: "doc",
            content: [paragraph("Bleibt"), { type: "bulletList", content: [{ type: "listItem", content: [paragraph("Entfallener Punkt")] }] }]
        });
        const revisionDocJson = { type: "doc", content: [paragraph("Bleibt")] };

        renderDrawerWith({
            revisions: { auto: [{ revision: 1, doc_json: revisionDocJson, timestamp: 1, source: "agent" }], manual: [] },
            restore: () => {},
            editor: { state: { doc: currentDoc, schema } }
        } as unknown as CanvasControllerInstance);

        const redEntry = document.querySelector('[data-canvas-diff-kind="delete"]');
        expect(redEntry?.querySelector("ul li")).not.toBeNull();
        expect(visibleDiffText(redEntry)).toContain("Entfallener Punkt");
    });

    it("renders removed text when the target is an empty list item", () => {
        const schema = getSchema(canvasExtensions());
        const paragraph = (text: string) => ({ type: "paragraph", ...(text ? { content: [{ type: "text", text }] } : {}) });
        const currentDoc = schema.nodeFromJSON({
            type: "doc",
            content: [{ type: "bulletList", content: [{ type: "listItem", content: [paragraph("Entfallener Punkt")] }] }]
        });
        const revisionDocJson = {
            type: "doc",
            content: [{ type: "bulletList", content: [{ type: "listItem", content: [paragraph("")] }] }]
        };

        renderDrawerWith({
            revisions: { auto: [{ revision: 1, doc_json: revisionDocJson, timestamp: 1, source: "agent" }], manual: [] },
            restore: () => {},
            editor: { state: { doc: currentDoc, schema } }
        } as unknown as CanvasControllerInstance);

        const redEntry = document.querySelector('[data-canvas-diff-kind="delete"]');
        expect(redEntry?.querySelector("ul li")).not.toBeNull();
        expect(visibleDiffText(redEntry)).toContain("Entfallener Punkt");
        expect(document.querySelector('[data-canvas-diff-kind="insert"]')).toBeNull();
        expect(redEntry?.querySelector('[data-canvas-diff-word="delete"]')).not.toBeNull();
        expect(redEntry?.querySelector('[data-canvas-diff-word="insert"]')).toBeNull();
    });

    it("only marks the changed block and keeps unchanged blocks plain", () => {
        const schema = getSchema(canvasExtensions());
        const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
        const currentDoc = schema.nodeFromJSON({ type: "doc", content: [paragraph("Bleibt"), paragraph("Aktueller Text")] });
        const revisionDocJson = { type: "doc", content: [paragraph("Bleibt"), paragraph("Alter Text")] };

        renderDrawerWith({
            revisions: { auto: [{ revision: 1, doc_json: revisionDocJson, timestamp: 1, source: "agent" }], manual: [] },
            restore: () => {},
            editor: { state: { doc: currentDoc, schema } }
        } as unknown as CanvasControllerInstance);

        const lines = (kind: string) => Array.from(document.querySelectorAll(`[data-canvas-diff-kind="${kind}"]`)).map(visibleDiffText);
        expect(lines("equal")).toEqual(["Bleibt"]);
        // Inline changes render in one inline pass: struck old word before the added word.
        expect(lines("replace")).toEqual(["AktuellerAlter Text"]);
        expect(document.querySelectorAll('[data-canvas-diff-word="delete"]')).toHaveLength(1);
        expect(document.querySelectorAll('[data-canvas-diff-word="insert"]')).toHaveLength(1);
        // Equal entries stay plain, no repetition of the changed block.
        const order = Array.from(document.querySelectorAll("[data-canvas-diff-kind]")).map(node => node.getAttribute("data-canvas-diff-kind"));
        expect(order).toEqual(["equal", "replace"]);
    });

    it("drops malformed-timestamp entries before render and renders the valid ones", () => {
        const rings = parseCanvasRevisions({
            auto: [
                { revision: 1, doc_json: { type: "doc" }, timestamp: "garbage", source: "agent" },
                {
                    revision: 2,
                    doc_json: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Valid entry" }] }] },
                    timestamp: 1,
                    source: "agent"
                }
            ],
            manual: []
        });
        const articles = renderDrawer(rings);
        expect(articles).toHaveLength(1);
        expect(previewOf(articles[0])).toContain("Valid entry");
    });

    it("renders a revision containing a link mark without a navigable anchor", () => {
        const articles = renderDrawer({
            auto: [
                {
                    revision: 1,
                    doc_json: {
                        type: "doc",
                        content: [
                            {
                                type: "paragraph",
                                content: [{ type: "text", text: "link", marks: [{ type: "link", attrs: { href: "https://example.com" } }] }]
                            }
                        ]
                    },
                    timestamp: 1,
                    source: "agent"
                }
            ],
            manual: []
        });
        expect(articles).toHaveLength(1);
        const preview = previewOf(articles[0]);
        // Anchors are unwrapped entirely: the text stays, nothing can navigate.
        expect(preview).toContain("link");
        expect(preview).not.toContain("<a");
        expect(preview).not.toContain("href");
    });

    it("renders images as alt (url) text instead of fetching them", () => {
        const articles = renderDrawer({
            auto: [
                {
                    revision: 1,
                    doc_json: {
                        type: "doc",
                        content: [
                            {
                                type: "paragraph",
                                content: [
                                    { type: "text", text: "Schaubild " },
                                    { type: "image", attrs: { src: "https://example.com/p?d=1", alt: "Plan" } }
                                ]
                            }
                        ]
                    },
                    timestamp: 1,
                    source: "agent"
                }
            ],
            manual: []
        });
        const preview = previewOf(articles[0]);
        expect(preview).not.toContain("<img");
        expect(preview).not.toContain("d=1");
        expect(preview).toContain("Plan");
        expect(preview).toContain("https://example.com/p");
    });
});
