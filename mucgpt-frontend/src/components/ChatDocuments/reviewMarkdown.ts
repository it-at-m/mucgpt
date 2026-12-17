import { Editor, Extension, type Extensions } from "@tiptap/core";
import { Table } from "@tiptap/extension-table";
import { TableCell } from "@tiptap/extension-table-cell";
import { TableHeader } from "@tiptap/extension-table-header";
import { TableRow } from "@tiptap/extension-table-row";
import StarterKit from "@tiptap/starter-kit";
import { remark } from "remark";
import remarkGfm from "remark-gfm";
import { Markdown } from "tiptap-markdown";

// Links, images, raw HTML and definitions stay in source mode: they can contain
// hidden sensitive text, load remote resources, or be rewritten by the canvas
// policy. Do not pass them to TipTap, even temporarily in a detached element.
const supportedNodes = new Set([
    "root",
    "paragraph",
    "heading",
    "text",
    "strong",
    "emphasis",
    "delete",
    "inlineCode",
    "code",
    "blockquote",
    "list",
    "listItem",
    "break",
    "thematicBreak",
    "table",
    "tableRow",
    "tableCell"
]);

type MarkdownNode = { type: string; children?: MarkdownNode[]; [key: string]: unknown };

function semanticNode(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(semanticNode);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(
        Object.entries(value)
            .filter(([key]) => key !== "position" && key !== "data")
            .map(([key, child]) => [key, semanticNode(child)])
    );
}

function supported(node: MarkdownNode, source: string): boolean {
    if (node.type === "link") {
        // remark-gfm turns bare email addresses into links even though their
        // entire destination is visible source text. TipTap's link parser is
        // disabled, so keep those editable as inert text; explicit links with
        // hidden destinations still require source review.
        const position = node.position as { start?: { offset?: number }; end?: { offset?: number } } | undefined;
        const start = position?.start?.offset;
        const end = position?.end?.offset;
        const child = node.children?.[0];
        if (start === undefined || end === undefined || node.children?.length !== 1 || child?.type !== "text" || typeof child.value !== "string") return false;
        return source.slice(start, end) === child.value && node.url === `mailto:${child.value}`;
    }
    return supportedNodes.has(node.type) && (node.children?.every(child => supported(child, source)) ?? true);
}

export function markdownSemantics(markdown: string): unknown | null {
    try {
        const root = remark().use(remarkGfm).parse(markdown) as MarkdownNode;
        return supported(root, markdown) ? semanticNode(root) : null;
    } catch {
        return null;
    }
}

export function equivalentReviewMarkdown(original: string, serialized: string): boolean {
    const left = markdownSemantics(original);
    const right = markdownSemantics(serialized);
    return left !== null && right !== null && JSON.stringify(left) === JSON.stringify(right);
}

// Deliberately separate from canvasExtensions: canvas ingestion neutralizes
// links and images and can change the document being reviewed.
const reviewSafeMarkdownParser = Extension.create({
    name: "reviewSafeMarkdownParser",
    addStorage() {
        return {
            markdown: {
                parse: {
                    // Defense in depth if Markdown parsers disagree on syntax:
                    // never create a remote image or active link in the DOM.
                    setup(parser: { disable: (rules: string[]) => void }) {
                        parser.disable(["image", "link", "autolink"]);
                    }
                }
            }
        };
    }
});

export const reviewMarkdownExtensions = (): Extensions => [
    StarterKit.configure({ link: false, underline: false, trailingNode: false }),
    Table.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    Markdown.configure({ html: false, tightLists: true, bulletListMarker: "-", linkify: false, breaks: false }),
    reviewSafeMarkdownParser
];

export function serializeReviewMarkdown(editor: Editor): string {
    const storage = editor.storage as unknown as { markdown: { serializer: { serialize: (doc: typeof editor.state.doc) => string } } };
    return storage.markdown.serializer.serialize(editor.state.doc);
}

/** Refuse a save when the serialized Markdown cannot reproduce the editor state. */
export function canSerializeReviewEditor(editor: Editor, markdown: string): boolean {
    if (markdownSemantics(markdown) === null) return false;
    const parsed = new Editor({ extensions: reviewMarkdownExtensions(), content: markdown });
    try {
        // Each editor has its own schema instances, so compare after rebuilding
        // the parsed document with the live editor's schema.
        return editor.schema.nodeFromJSON(parsed.state.doc.toJSON()).eq(editor.state.doc);
    } finally {
        parsed.destroy();
    }
}
