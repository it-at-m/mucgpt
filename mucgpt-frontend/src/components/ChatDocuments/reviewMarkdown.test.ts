// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";

import { canSerializeReviewEditor, equivalentReviewMarkdown, markdownSemantics, reviewMarkdownExtensions, serializeReviewMarkdown } from "./reviewMarkdown";

describe("rich review Markdown compatibility", () => {
    it.each([
        "# Report\n\nA **bold** and *italic* sentence.",
        "- One\n- Two",
        "| A | B |\n| --- | --- |\n| One | Two |",
        "A paragraph with 😀 and accents: München.",
        "Contact: alice@example.org"
    ])("round-trips supported content: %s", source => {
        const editor = new Editor({ extensions: reviewMarkdownExtensions(), content: source });
        try {
            const serialized = serializeReviewMarkdown(editor);
            expect(equivalentReviewMarkdown(source, serialized)).toBe(true);
            expect(canSerializeReviewEditor(editor, serialized)).toBe(true);
        } finally {
            editor.destroy();
        }
    });

    it.each([
        "[name](https://example.com/?email=a@b.de)",
        "![photo](https://example.com/picture.png)",
        "<script>alert(1)</script>",
        "[name][id]\n\n[id]: https://example.com"
    ])("rejects links, images and HTML before creating an editor: %s", source => {
        expect(markdownSemantics(source)).toBeNull();
    });

    it("permits syntax normalization but detects lost or altered text and structure", () => {
        expect(equivalentReviewMarkdown("# Heading\n", "# Heading")).toBe(true);
        expect(equivalentReviewMarkdown("a  b", "a b")).toBe(false);
        expect(equivalentReviewMarkdown("**text**", "text")).toBe(false);
        expect(equivalentReviewMarkdown("| A |\n| :-: |\n| B |", "| A |\n| --- |\n| B |")).toBe(false);
    });

    it("never builds live image or link elements even if parser preflight is bypassed", () => {
        const source = "![image](https://example.com/image.png) [link](https://example.com)";
        const editor = new Editor({ extensions: reviewMarkdownExtensions(), content: source });
        try {
            expect(editor.getHTML()).not.toMatch(/<(img|a)\b/i);
        } finally {
            editor.destroy();
        }
    });

    it("can serialize an edited heading above a list", () => {
        const source = "# Report\n\n- First item\n- Contact `alice@example.org`\n- Third item";
        const editor = new Editor({ extensions: reviewMarkdownExtensions(), content: source });
        try {
            editor.commands.insertContentAt(1, "X");
            expect(canSerializeReviewEditor(editor, serializeReviewMarkdown(editor))).toBe(true);
        } finally {
            editor.destroy();
        }
    });
});
