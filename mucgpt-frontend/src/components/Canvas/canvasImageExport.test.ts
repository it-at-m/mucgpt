// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureImageApprovals, getApprovedImageUrls } from "../MarkdownRenderer/imageApprovals";
import { DOCX_DECODABLE_MIMES, inlineApprovedImages, markdownForExport } from "./canvasImageExport";
import { generateHTML } from "@tiptap/html";
import { canvasExtensions } from "./canvasExtensions";

const DOMAINS = ["www.muenchen.de"];
// oversized-image tests configure a small limit explicitly; the production
// value comes from the canvas limits (canvas_export_image_max_bytes)
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

describe("canvas image export adapters", () => {
    beforeEach(() => {
        vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("pixels", { headers: { "Content-Type": "image/jpeg" } }));
    });
    afterEach(() => {
        vi.restoreAllMocks();
    });
    it("renders the node as a span without a fetchable src", () => {
        const html = generateHTML(
            {
                type: "doc",
                content: [
                    {
                        type: "paragraph",
                        content: [{ type: "image", attrs: { src: "https://example.com/p.png?d=1", alt: "Plan" } }]
                    }
                ]
            },
            canvasExtensions()
        );
        expect(html).not.toContain("<img");
        expect(html).not.toMatch(/\ssrc="/);
        expect(html).toContain('data-canvas-image-src="https://example.com/p.png?d=1"');
        expect(html).toContain('data-canvas-image-alt="Plan"');
    });

    it("degrades unapproved images to desc text plus a real link on the url only (PDF)", async () => {
        configureImageApprovals(null, []);
        const html = '<p>A <span data-canvas-image-src="https://example.com/p.png" data-canvas-image-alt="Plan"></span> B</p>';
        const result = await inlineApprovedImages(html, "pdf", DOMAINS, MAX_IMAGE_BYTES);
        expect(result.html).toBe('<p>A Plan (<a href="https://example.com/p.png">https://example.com/p.png</a>) B</p>');
        const noAlt = '<p><span data-canvas-image-src="https://example.com/p.png" data-canvas-image-alt=""></span></p>';
        expect(await inlineApprovedImages(noAlt, "pdf", DOMAINS, MAX_IMAGE_BYTES)).toMatchObject({
            html: '<p><a href="https://example.com/p.png">https://example.com/p.png</a></p>'
        });
    });

    it("keeps the whole desc (url) text linked in the DOCX export", async () => {
        configureImageApprovals(null, []);
        const html = '<p>A <span data-canvas-image-src="https://example.com/p.png" data-canvas-image-alt="Plan"></span> B</p>';
        const result = await inlineApprovedImages(html, "docx", DOMAINS, MAX_IMAGE_BYTES);
        expect(result.html).toBe('<p>A <a href="https://example.com/p.png">Plan (https://example.com/p.png)</a> B</p>');
    });

    it("keeps degraded images as plain text inside anchors and for blocked destinations", async () => {
        configureImageApprovals(null, []);
        const linked =
            '<p><a href="https://example.com/page"><span data-canvas-image-src="https://example.com/p.png" data-canvas-image-alt="Plan"></span></a></p>';
        expect(await inlineApprovedImages(linked, "pdf", DOMAINS, MAX_IMAGE_BYTES)).toMatchObject({
            html: '<p><a href="https://example.com/page">Plan (https://example.com/p.png)</a></p>'
        });
        const blocked = '<p><span data-canvas-image-src="data:text/html,evil" data-canvas-image-alt="Plan"></span></p>';
        expect(await inlineApprovedImages(blocked, "pdf", DOMAINS, MAX_IMAGE_BYTES)).toMatchObject({ html: "<p>Plan (data:text/html,evil)</p>" });
    });

    it("inlines approved images as data URIs for the PDF export", async () => {
        configureImageApprovals(null, ["https://example.com/ok.png"]);
        expect(getApprovedImageUrls()).toContain("https://example.com/ok.png");
        const html = '<p>A <span data-canvas-image-src="https://example.com/ok.png" data-canvas-image-alt="Logo"></span> B</p>';
        const result = await inlineApprovedImages(html, "pdf", DOMAINS, MAX_IMAGE_BYTES);
        expect(result.html).toContain('<img src="data:image/jpeg;base64,');
        expect(result.html).toContain('alt="Logo"');
    });

    it("inlines approved images for the DOCX export and keeps Excel as text", async () => {
        configureImageApprovals(null, ["https://example.com/ok.png"]);
        const html = '<p>A <span data-canvas-image-src="https://example.com/ok.png" data-canvas-image-alt="Logo"></span> B</p>';
        const forDocx = await inlineApprovedImages(html, "docx", DOMAINS, MAX_IMAGE_BYTES);
        expect(forDocx.html).toContain('<img src="data:image/jpeg;base64,');
        const forXlsx = await inlineApprovedImages(html, "xlsx", DOMAINS, MAX_IMAGE_BYTES);
        expect(forXlsx.html).not.toContain("<img");
        expect(forXlsx.html).toContain("Logo");
    });

    it("keeps allowlisted image markdown in the markdown export", () => {
        configureImageApprovals(null, []);
        expect(markdownForExport("![Logo](https://www.muenchen.de/logo.png?x=1)", ["www.muenchen.de"])).toBe("![Logo](https://www.muenchen.de/logo.png?x=1)");
    });

    it("leaves allowlisted-host images for the backend fetch in PDF and DOCX", async () => {
        configureImageApprovals(null, []);
        const html = '<p><span data-canvas-image-src="https://www.muenchen.de/logo.png?x=1" data-canvas-image-alt="Logo"></span></p>';
        const fetchSpy = vi.mocked(globalThis.fetch);
        fetchSpy.mockClear();

        for (const target of ["pdf", "docx"] as const) {
            const result = await inlineApprovedImages(html, target, DOMAINS, MAX_IMAGE_BYTES);
            expect(result.html).toContain('data-canvas-image-src="https://www.muenchen.de/logo.png?x=1"');
            expect(result.html).not.toContain("<img");
            expect(result.failedImages).toEqual([]);
        }
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("reports approved images the browser refused to read (CORS, network)", async () => {
        configureImageApprovals(null, ["https://example.com/blocked.png"]);
        vi.mocked(globalThis.fetch).mockRejectedValue(new TypeError("Failed to fetch"));
        const html = '<p><span data-canvas-image-src="https://example.com/blocked.png" data-canvas-image-alt="Plan"></span></p>';
        const { html: degraded, rejectedImages } = await inlineApprovedImages(html, "pdf", DOMAINS, MAX_IMAGE_BYTES);
        expect(rejectedImages).toEqual(["https://example.com/blocked.png"]);
        expect(degraded).toContain('<a href="https://example.com/blocked.png">');
    });

    it("reports approved images with broken or undecodable responses, and oversized ones", async () => {
        configureImageApprovals(null, ["https://example.com/broken.png", "https://example.com/huge.png"]);
        vi.mocked(globalThis.fetch).mockImplementation(url =>
            url === "https://example.com/broken.png"
                ? Promise.resolve(new Response("lost", { status: 404 }))
                : Promise.resolve(new Response("x".repeat(30), { headers: { "Content-Type": "image/jpeg" } }))
        );
        const html =
            '<p><span data-canvas-image-src="https://example.com/broken.png" data-canvas-image-alt="Kaputt"></span><span data-canvas-image-src="https://example.com/huge.png" data-canvas-image-alt="Riesig"></span></p>';
        const { failedImages, oversizedImages } = await inlineApprovedImages(html, "pdf", DOMAINS, 20);
        expect(failedImages).toEqual(["https://example.com/broken.png"]);
        expect(oversizedImages).toEqual(["https://example.com/huge.png"]);
    });

    it("keeps markdown image syntax only for approved URLs", () => {
        configureImageApprovals(null, ["https://example.com/ok.png"]);
        expect(markdownForExport("![Plan](https://example.com/ok.png)", [])).toBe("![Plan](https://example.com/ok.png)");
        expect(markdownForExport("![Plan](https://example.com/no.png)", [])).toBe("Plan (https://example.com/no.png)");
    });
});

// Parity pin: the backend's IMAGE_DATA_MIMES (app/export/image_fetcher.py)
// must match this set — a data URI with a MIME outside it is rasterized in
// the browser because the DOCX converter cannot decode it.
describe("DOCX_DECODABLE_MIMES parity with the backend", () => {
    it("matches the backend's shared image data MIME set", () => {
        expect([...DOCX_DECODABLE_MIMES].sort()).toEqual(["image/bmp", "image/gif", "image/jpeg", "image/png", "image/tiff"]);
    });
});

// Export links carry hrefs; the versions drawer's modules must not affect
// the export pipeline's anchors (the export decides its own link rules).
describe("inlineApprovedImages alongside the versions drawer", () => {
    it("keeps anchor hrefs even when the drawer module is loaded", async () => {
        await import("./CanvasVersionsDrawer");
        const result = await inlineApprovedImages('<p><a href="https://x.example/p">P (https://x.example/p)</a></p>', "pdf", [], MAX_IMAGE_BYTES);
        expect(result.html).toContain('href="https://x.example/p"');
    });
});
