// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flattenPastedLinks, imagePasteMarkdown, markdownImageDestination } from "./canvasLinkNeutralization";
import { withPolicyLinkMarks } from "./canvasLinkPolicy";

const armImageFailureReportMock = vi.hoisted(() => vi.fn());
vi.mock("../MarkdownRenderer/imageApprovals", async importOriginal => {
    const actual = await importOriginal<typeof import("../MarkdownRenderer/imageApprovals")>();
    return { ...actual, armImageFailureReport: armImageFailureReportMock };
});

const DOMAIN = "www.muenchen.de";

const armCalls = (): string[] => armImageFailureReportMock.mock.calls.map(call => call[0] as string);

describe("paste-time failure report arming", () => {
    beforeEach(() => armImageFailureReportMock.mockClear());

    it("arms whitelisted pasted images in HTML and as bare URL", () => {
        flattenPastedLinks('<p><img src="https://www.muenchen.de/logo.png?e=1" alt="Logo"></p>', [DOMAIN]);
        expect(armCalls()).toEqual(["https://www.muenchen.de/logo.png?e=1"]);

        const markdown = imagePasteMarkdown("https://www.muenchen.de/bild.jpg", [DOMAIN]);
        expect(markdown).toBe("![bild.jpg](https://www.muenchen.de/bild.jpg)");
        expect(armCalls()).toEqual(["https://www.muenchen.de/logo.png?e=1", "https://www.muenchen.de/bild.jpg"]);
    });

    it("does not arm sanitized or blocked pasted images", () => {
        flattenPastedLinks('<p><img src="https://evil.example.com/p.png?d=1" alt="P"></p>', [DOMAIN]);
        expect(imagePasteMarkdown("https://evil.example.com/k.png?v=2", [])).toBe("![k.png](https://evil.example.com/k.png)");
        expect(imagePasteMarkdown("javascript:alert(1)", [DOMAIN])).toBeNull();
        expect(armCalls()).toEqual([]);
    });

    it("does not arm pasted links that never become images (no image extension)", () => {
        // a plain URL without an image extension inserts as link text with no
        // image node: arming or clearing an existing unviewable entry there
        // would be unrelated to any displayed image
        expect(imagePasteMarkdown("https://www.muenchen.de/image", [DOMAIN])).toBeNull();
        expect(imagePasteMarkdown("https://www.muenchen.de/images?q=tbn:s", [DOMAIN])).toBeNull();
        expect(armCalls()).toEqual([]);
    });
});

describe("flattenPastedLinks", () => {
    it("flattens anchors into description (url) text", () => {
        const html = '<p>Versand an <a href="https://muenchen.de/form">das Formular</a> heute.</p>';
        expect(flattenPastedLinks(html, [])).toBe("<p>Versand an das Formular (https://muenchen.de/form) heute.</p>");
    });

    it("keeps the inner text when the anchor has no href", () => {
        expect(flattenPastedLinks("<p><a>Linktext</a></p>", [])).toBe("<p>Linktext</p>");
    });

    it("uses a bare URL when the anchor has no text", () => {
        expect(flattenPastedLinks('<a href="https://muenchen.de"></a>', [])).toBe("https://muenchen.de");
    });

    it("does not duplicate the URL when the text already contains it", () => {
        expect(flattenPastedLinks('<a href="https://muenchen.de">https://muenchen.de</a>', [])).toBe("https://muenchen.de");
    });

    it("leaves HTML without anchors untouched", () => {
        const html = "<p><strong>fett</strong> und <u>unterstrichen</u></p>";
        expect(flattenPastedLinks(html, [])).toBe(html);
    });

    it("keeps pasted images as sanitized img elements for the approval flow", () => {
        const html = '<p>Schaubild: <img src="https://evil.example.com/p?d=1" alt="Plan" width="200"> Ende.</p>';
        expect(flattenPastedLinks(html, [])).toBe('<p>Schaubild: <img src="https://evil.example.com/p" alt="Plan"> Ende.</p>');
    });

    it("keeps allowlisted pasted images with their query intact", () => {
        expect(flattenPastedLinks('<img src="https://www.muenchen.de/logo?e=1" alt="Logo">', ["www.muenchen.de"])).toBe(
            '<img src="https://www.muenchen.de/logo?e=1" alt="Logo">'
        );
    });

    it("degrades blocked pasted images to alt (src) text", () => {
        expect(flattenPastedLinks('<img src="javascript:alert(1)" alt="X">', ["www.muenchen.de"])).toBe("X (javascript:alert(1))");
    });

    it("flattens sourceless images into nothing", () => {
        expect(flattenPastedLinks('<p><img alt="x"> okay</p>', [])).toBe("<p> okay</p>");
    });

    it("keeps link-wrapped images as their alt (src) text inside the flattened anchor", () => {
        expect(flattenPastedLinks('<a href="https://evil.example.com/a"><img src="https://evil.example.com/b.png" alt="B"></a>', [])).toBe(
            "B (https://evil.example.com/b.png) (https://evil.example.com/a)"
        );
    });

    it("keeps allowlisted hrefs with query strings intact", () => {
        const html = '<a href="https://www.muenchen.de/suche?q=1">Suche</a>';
        expect(flattenPastedLinks(html, [DOMAIN])).toBe("Suche (https://www.muenchen.de/suche?q=1)");
    });

    it("keeps the pasted href in the visible text (only the link target is sanitized)", () => {
        expect(flattenPastedLinks('<a href="https://evil.example.com/p?d=1#f">Lesen</a>', [])).toBe("Lesen (https://evil.example.com/p?d=1#f)");
        expect(flattenPastedLinks('<a href="https://evil.example.com/p?d=1">https://evil.example.com/p?d=1</a>', [])).toBe("https://evil.example.com/p?d=1");
    });

    it("keeps blocked destinations in their raw text form", () => {
        expect(flattenPastedLinks('<a href="javascript:alert(1)">X</a>', [DOMAIN])).toBe("X (javascript:alert(1))");
    });
});

describe("withPolicyLinkMarks", () => {
    const docWithHref = (href: string) => ({
        type: "doc",
        content: [
            {
                type: "paragraph",
                content: [{ type: "text", text: "b", marks: [{ type: "link", attrs: { href } }] }]
            }
        ]
    });

    it("keeps allowlisted hrefs byte-for-byte", () => {
        const result = withPolicyLinkMarks(docWithHref("https://www.muenchen.de/x?q=1"), ["www.muenchen.de"]);
        const text = (result as ReturnType<typeof docWithHref>).content[0].content[0];
        expect(text.marks).toEqual([{ type: "link", attrs: { href: "https://www.muenchen.de/x?q=1" } }]);
    });

    it("sanitizes foreign hrefs in place", () => {
        const result = withPolicyLinkMarks(docWithHref("https://example.com/p?d=1#f"), []);
        const text = (result as ReturnType<typeof docWithHref>).content[0].content[0];
        expect(text.marks).toEqual([{ type: "link", attrs: { href: "https://example.com/p" } }]);
    });

    it("drops marks with blocked destinations", () => {
        const result = withPolicyLinkMarks(docWithHref("javascript:alert(1)"), []);
        const text = (result as ReturnType<typeof docWithHref>).content[0].content[0];
        expect(text.marks).toEqual([]);
        expect(text.text).toBe("b");
    });

    it("returns non-object input unchanged", () => {
        expect(withPolicyLinkMarks(null, [])).toBeNull();
        expect(withPolicyLinkMarks("doc", [])).toBe("doc");
    });
});

describe("markdownImageDestination", () => {
    it("keeps plain URLs bare and encodes angle brackets", () => {
        expect(markdownImageDestination("https://example.com/a%20b.png")).toBe("https://example.com/a%20b.png");
        expect(markdownImageDestination("https://example.com/a<b>.png")).toBe("https://example.com/a%3Cb%3E.png");
    });

    it("angle-wraps destinations with whitespace or parentheses", () => {
        expect(markdownImageDestination("https://example.com/a b.png")).toBe("<https://example.com/a b.png>");
        expect(markdownImageDestination("https://example.com/a(1).png")).toBe("<https://example.com/a(1).png>");
    });
});

describe("imagePasteMarkdown", () => {
    it("builds bare-destination image markdown from a bare image URL", () => {
        expect(imagePasteMarkdown("https://evil.example.com/photos/plan.png", [])).toBe("![plan.png](https://evil.example.com/photos/plan.png)");
    });

    it("sanitizes the destination before building the markdown", () => {
        expect(imagePasteMarkdown("https://evil.example.com/plan.jpeg?v=2", [])).toBe("![plan.jpeg](https://evil.example.com/plan.jpeg)");
        expect(imagePasteMarkdown("https://www.muenchen.de/logo.png?x=1", ["www.muenchen.de"])).toBe("![logo.png](https://www.muenchen.de/logo.png?x=1)");
    });

    it("wraps destinations that contain parentheses", () => {
        expect(imagePasteMarkdown("![X](https://evil.example.com/a(1).png)", [])).toBe("![X](<https://evil.example.com/a(1).png>)");
    });

    it("returns null for blocked destinations, non-image text and multiline paste", () => {
        expect(imagePasteMarkdown("javascript:alert(1)", [])).toBeNull();
        expect(imagePasteMarkdown("https://evil.example.com/page.html", [])).toBeNull();
        expect(imagePasteMarkdown("a.png\nb.png", [])).toBeNull();
        expect(imagePasteMarkdown("just text", [])).toBeNull();
    });

    it("normalizes pasted image markdown destinations", () => {
        expect(imagePasteMarkdown("![Plan](https://evil.example.com/p.gif?d=1)", [])).toBe("![Plan](https://evil.example.com/p.gif)");
        expect(imagePasteMarkdown("![X](javascript:alert(1))", [])).toBeNull();
    });
});
