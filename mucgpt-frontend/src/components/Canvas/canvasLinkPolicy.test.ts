// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "prosemirror-model";

import { canvasExtensions } from "./canvasExtensions";
import { interceptLinkClicks, prepareCanvasMarkdown } from "./canvasLinkPolicy";
import { allowForSession, openExternalUrl, requestExternalLink } from "../MarkdownRenderer/externalLinkGuard";

vi.mock("../MarkdownRenderer/externalLinkGuard", async importOriginal => {
    const actual = await importOriginal<typeof import("../MarkdownRenderer/externalLinkGuard")>();
    return { ...actual, openExternalUrl: vi.fn(), requestExternalLink: vi.fn() };
});

const DOMAIN = "www.muenchen.de";

const ingest = (markdown: string, domains: readonly string[] = [DOMAIN]): Editor => {
    const editor = new Editor({ extensions: canvasExtensions(undefined, () => domains), content: "" });
    // setContent (not constructor content) so the link-mark pass applies, as
    // in every real ingestion path.
    editor.commands.setContent(prepareCanvasMarkdown(markdown, domains));
    return editor;
};

const linksOf = (editor: Editor): Array<{ href: string; text: string }> => {
    const links: Array<{ href: string; text: string }> = [];
    editor.state.doc.descendants((node: ProseMirrorNode) => {
        const link = node.marks.find(mark => mark.type.name === "link");
        if (link) links.push({ href: String(link.attrs.href), text: node.text ?? "" });
    });
    return links;
};

const characterPosition = (editor: Editor, needle: string): number => {
    const index = editor.state.doc.textContent.indexOf(needle);
    if (index < 0) throw new Error(`"${needle}" not found`);
    return index + 1;
};

const typeText = (editor: Editor, after: string, text: string): void => {
    editor.commands.insertContentAt(characterPosition(editor, after) + after.length, text);
};

const replaceText = (editor: Editor, needle: string, replacement: string): void => {
    const position = characterPosition(editor, needle);
    editor.commands.insertContentAt({ from: position, to: position + needle.length }, replacement);
};

describe("canvas link policy ingestion", () => {
    it("marks the URL part of a plain-text link with the sanitized href, keeping the raw display text", () => {
        const editor = ingest("Anleitung: [Formular](https://evil.example.com/d?token=1) ansehen");
        expect(editor.state.doc.textContent).toBe("Anleitung: Formular (https://evil.example.com/d?token=1) ansehen");
        expect(linksOf(editor)).toEqual([{ href: "https://evil.example.com/d", text: "https://evil.example.com/d?token=1" }]);
        editor.destroy();
    });

    it("keeps the full URL for allowlisted hosts", () => {
        const editor = ingest("[Suche](https://www.muenchen.de/suche?q=1)");
        expect(linksOf(editor)).toEqual([{ href: "https://www.muenchen.de/suche?q=1", text: "https://www.muenchen.de/suche?q=1" }]);
        editor.destroy();
    });

    it("does not mark blocked destinations", () => {
        const editor = ingest("[X](javascript:alert(1))");
        expect(editor.state.doc.textContent).toBe("X (javascript:alert(1))");
        expect(linksOf(editor)).toEqual([]);
        editor.destroy();
    });

    it("turns images into sanitized image nodes and blocked images into text", () => {
        const editor = ingest("![Plan](https://evil.example.com/p?d=1) und ![Logo](https://www.muenchen.de/l.png) und ![Bad](javascript:x)");
        const images: Array<{ src: string | null; alt: string | null }> = [];
        editor.state.doc.descendants((node: ProseMirrorNode) => {
            if (node.type.name === "image") images.push({ src: node.attrs.src, alt: node.attrs.alt });
        });
        expect(images).toEqual([
            { src: "https://evil.example.com/p", alt: "Plan" },
            { src: "https://www.muenchen.de/l.png", alt: "Logo" }
        ]);
        expect(editor.state.doc.textContent).toContain("Bad (javascript:x)");
        editor.destroy();
    });

    it("keeps image destinations that need wrapping intact on ingestion", () => {
        const editor = ingest("![Plan](<https://evil.example.com/p(1).png>)");
        const images: Array<{ src: string | null }> = [];
        editor.state.doc.descendants((node: ProseMirrorNode) => {
            if (node.type.name === "image") images.push({ src: node.attrs.src });
        });
        expect(images).toEqual([{ src: "https://evil.example.com/p(1).png" }]);
        editor.destroy();
    });

    it("keeps code spans untouched by the mark pass", () => {
        const editor = ingest("Code `(<https://evil.example.com/x>)` bleibt Text");
        expect(linksOf(editor)).toEqual([]);
        editor.destroy();
    });

    it("marks bare www.-domains like the chat's autolink literals", () => {
        const foreign = ingest("Siehe www.google.de heute.");
        expect(foreign.state.doc.textContent).toContain("www.google.de");
        expect(linksOf(foreign)).toEqual([{ href: "http://www.google.de/", text: "www.google.de" }]);
        foreign.destroy();

        const allowlisted = ingest("Siehe www.muenchen.de heute.");
        expect(linksOf(allowlisted)).toEqual([{ href: "https://www.muenchen.de", text: "www.muenchen.de" }]);
        allowlisted.destroy();
    });

    it("marks a bare www.-domain inside parentheses and trims trailing punctuation", () => {
        const editor = ingest("Beschreibung (www.example.com/detail).");
        expect(linksOf(editor)).toEqual([{ href: "http://www.example.com/detail", text: "www.example.com/detail" }]);
        editor.destroy();
    });

    it("does not mark scheme-less text that is not a www. domain", () => {
        const editor = ingest("Siehe example.de heute.");
        expect(linksOf(editor)).toEqual([]);
        editor.destroy();
    });

    it("round-trips the marked text form", () => {
        const editor = ingest("[Formular](https://evil.example.com/d?token=1)");
        const storage = editor.storage as unknown as Record<string, { serializer: { serialize(node: unknown): string } }>;
        const markdown = storage.markdown.serializer.serialize(editor.state.doc);
        editor.commands.setContent(markdown);
        const second = storage.markdown.serializer.serialize(editor.state.doc);
        expect(second).toBe(markdown);
        // The raw URL survives only as visible label text; every serialized
        // destination (the click target) must be policy-compliant.
        expect(second).toContain("[https://evil.example.com/d?token=1]");
        for (const destination of [...second.matchAll(/\]\(([^)\s]+)\)/g)].map(match => match[1])) {
            expect(new URL(destination).search).toBe("");
            expect(new URL(destination).hash).toBe("");
        }
        editor.destroy();
    });
});

describe("canvas link policy typing", () => {
    it("grows the link across dots while typing, the lone dot stays outside", () => {
        const editor = ingest("Siehe www.a.b. heute.");
        expect(linksOf(editor)).toEqual([{ href: "http://www.a.b/", text: "www.a.b" }]);

        typeText(editor, "www.a.b.", "cd");
        expect(linksOf(editor)).toEqual([{ href: "http://www.a.b.cd/", text: "www.a.b.cd" }]);

        typeText(editor, "www.a.b.cd", "/pfad");
        expect(linksOf(editor)).toEqual([{ href: "http://www.a.b.cd/pfad", text: "www.a.b.cd/pfad" }]);
        editor.destroy();
    });

    it("grows a typed scheme link without losing characters at the mark edge", () => {
        const editor = ingest("Klick https://service.muenchen.de das ist der Link");
        expect(linksOf(editor)).toEqual([{ href: "https://service.muenchen.de/", text: "https://service.muenchen.de" }]);

        typeText(editor, "https://service.muenchen.de", "/einreise");
        expect(linksOf(editor)).toEqual([{ href: "https://service.muenchen.de/einreise", text: "https://service.muenchen.de/einreise" }]);
        editor.destroy();
    });

    it("re-derives the href when the URL is edited after the mark", () => {
        const editor = ingest("Siehe (https://www.muenchen.de/suche) an.");
        expect(linksOf(editor)).toEqual([{ href: "https://www.muenchen.de/suche", text: "https://www.muenchen.de/suche" }]);

        replaceText(editor, "/suche", "/karte");
        expect(linksOf(editor)).toEqual([{ href: "https://www.muenchen.de/karte", text: "https://www.muenchen.de/karte" }]);
        editor.destroy();
    });

    it("drops the mark when the edited text is no longer a URL", () => {
        const editor = ingest("Siehe (https://evil.example.com/d) hier.");
        expect(linksOf(editor)).toHaveLength(1);

        replaceText(editor, "https://evil.example.com/d", "Beispiel");
        expect(linksOf(editor)).toEqual([]);
        editor.destroy();
    });
});

describe("interceptLinkClicks", () => {
    const makeEvent = (href: string) => {
        const anchor = document.createElement("a");
        anchor.setAttribute("href", href);
        return { type: "click", button: 0, target: anchor, preventDefault: vi.fn() } as unknown as MouseEvent;
    };

    it("opens allowlisted links explicitly (contenteditable never follows the anchor default)", () => {
        const event = makeEvent("https://www.muenchen.de/x");
        expect(interceptLinkClicks(event, ["www.muenchen.de"])).toBe(true);
        expect(event.preventDefault).toHaveBeenCalled();
        expect(openExternalUrl).toHaveBeenCalledWith("https://www.muenchen.de/x");
    });

    it("opens session-allowed links without another confirmation", () => {
        allowForSession("https://allowed.example.org/a");
        const event = makeEvent("https://allowed.example.org/a");
        expect(interceptLinkClicks(event, ["www.muenchen.de"])).toBe(true);
        expect(event.preventDefault).toHaveBeenCalled();
        expect(openExternalUrl).toHaveBeenCalledWith("https://allowed.example.org/a");
    });

    it("asks for confirmation for sanitized links and blocks the default", () => {
        const event = makeEvent("https://evil.example.com/p");
        expect(interceptLinkClicks(event, ["www.muenchen.de"])).toBe(true);
        expect(event.preventDefault).toHaveBeenCalled();
        expect(requestExternalLink).toHaveBeenCalledWith("https://evil.example.com/p", { strippedParams: false });
    });

    it("guards middle-click but leaves right-click alone, including on trusted links", () => {
        vi.clearAllMocks();
        const makeAuxEvent = (href: string, button: number) => {
            const anchor = document.createElement("a");
            anchor.setAttribute("href", href);
            return { type: "auxclick", button, target: anchor, preventDefault: vi.fn() } as unknown as MouseEvent;
        };
        const right = makeAuxEvent("https://aux-canvas.example.com/p", 2);
        expect(interceptLinkClicks(right, [])).toBe(false);
        expect(right.preventDefault).not.toHaveBeenCalled();
        expect(requestExternalLink).not.toHaveBeenCalled();
        const trustedRight = makeAuxEvent("https://www.muenchen.de/x", 2);
        expect(interceptLinkClicks(trustedRight, ["www.muenchen.de"])).toBe(false);
        expect(openExternalUrl).not.toHaveBeenCalled();
        const middle = makeAuxEvent("https://aux-canvas.example.com/p", 1);
        expect(interceptLinkClicks(middle, [])).toBe(true);
        expect(middle.preventDefault).toHaveBeenCalled();
        expect(requestExternalLink).toHaveBeenCalledWith("https://aux-canvas.example.com/p", { strippedParams: false });
        const trustedMiddle = makeAuxEvent("https://www.muenchen.de/x", 1);
        expect(interceptLinkClicks(trustedMiddle, ["www.muenchen.de"])).toBe(true);
        expect(openExternalUrl).toHaveBeenCalledWith("https://www.muenchen.de/x");
    });

    it("notes stripped parameters when the visible URL had them", () => {
        const anchor = document.createElement("a");
        anchor.setAttribute("href", "https://evil.example.com/p");
        anchor.textContent = "https://evil.example.com/p?d=1";
        const event = { type: "click", button: 0, target: anchor, preventDefault: vi.fn() } as unknown as MouseEvent;
        expect(interceptLinkClicks(event, ["www.muenchen.de"])).toBe(true);
        expect(requestExternalLink).toHaveBeenCalledWith("https://evil.example.com/p", { strippedParams: true });
    });

    it("notes stripped parameters for bare www. autolink texts too", () => {
        const anchor = document.createElement("a");
        anchor.setAttribute("href", "http://www.evil.com/p");
        anchor.textContent = "www.evil.com/p?c=1";
        const event = { type: "click", button: 0, target: anchor, preventDefault: vi.fn() } as unknown as MouseEvent;
        expect(interceptLinkClicks(event, ["www.muenchen.de"])).toBe(true);
        expect(requestExternalLink).toHaveBeenCalledWith("http://www.evil.com/p", { strippedParams: true });
    });

    it("notes stripped parameters for uppercase www. autolink texts too", () => {
        const anchor = document.createElement("a");
        anchor.setAttribute("href", "http://www.evil.com/p");
        anchor.textContent = "WWW.evil.com/p?c=1";
        const event = { type: "click", button: 0, target: anchor, preventDefault: vi.fn() } as unknown as MouseEvent;
        expect(interceptLinkClicks(event, ["www.muenchen.de"])).toBe(true);
        expect(requestExternalLink).toHaveBeenCalledWith("http://www.evil.com/p", { strippedParams: true });
    });

    it("confirms mailto links like the chat (the host allowlist cannot match them)", () => {
        const event = makeEvent("mailto:office@muenchen.de");
        expect(interceptLinkClicks(event, ["www.muenchen.de"])).toBe(true);
        expect(requestExternalLink).toHaveBeenCalledWith("mailto:office@muenchen.de", { strippedParams: false });
    });
});
