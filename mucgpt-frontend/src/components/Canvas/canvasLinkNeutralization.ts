import { armImageFailureReport } from "../MarkdownRenderer/imageApprovals";
import { INLINE_IMAGE_SHAPE_RE, classifyImageUrl, describeLinkText, destinationOf, linkTextRedundant } from "../MarkdownRenderer/markdownLinkPolicy";

/**
 * Canvas ingestion neutralization (issue #228): pasted rich text must not
 * carry live link/image markup into the document text; the link-mark pass
 * then re-creates marks for URLs that the policy allows. Link text keeps
 * the pasted URL as written — only the later link mark (its click target)
 * carries the sanitized URL. Image text uses the policy URL (allowlisted
 * host: full URL, otherwise sanitized), since that is the URL the approval
 * flow will fetch. Blocked destinations stay in their raw form, like in the
 * chat policy. Stored revision JSON link marks are re-classified by
 * withPolicyLinkMarks in canvasLinkPolicy.ts.
 */

/**
 * Replace every image representation in a DOM tree with its "alt (url)" text
 * at the same position, using the policy URL (blocked destinations keep their
 * raw form, like in the chat policy). Handles the editor's non-fetching span
 * serialization and stray img elements.
 *
 * Contract: any canvas node that renders invisible outside the live editor
 * (its renderHTML serializes to contentless markup, like the image node's
 * non-fetching span) must be converted here, so every non-editor surface
 * (paste flattening, versions-drawer preview and diff view, review widgets)
 * shows the same visible text.
 */
export const flattenImagesIn = (root: ParentNode, allowedDomains: readonly string[]): void => {
    root.querySelectorAll<HTMLElement>("span[data-canvas-image-src], img").forEach(image => {
        const src = image.getAttribute("data-canvas-image-src") ?? image.getAttribute("src") ?? "";
        const alt = image.getAttribute("data-canvas-image-alt") ?? image.getAttribute("alt") ?? "";
        const text = describeLinkText(alt, classifyImageUrl(src, allowedDomains).url);
        if (text) image.replaceWith(image.ownerDocument!.createTextNode(text));
        else image.remove();
    });
};

/**
 * Paste-ready image markup: sanitize each img destination via the policy;
 * sanitized/allowed images survive as clean <img src alt> elements that the
 * editor parses into approval-gated image nodes (parse DOM is detached, the
 * node view fetches nothing without approval); blocked destinations degrade
 * to their "alt (src)" text.
 */
const pasteReadyImages = (html: string, allowedDomains: readonly string[]): string => {
    if (!/<img[\s>]/i.test(html)) return html;
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.querySelectorAll("img").forEach(image => {
        const { kind, url } = classifyImageUrl(image.getAttribute("src") ?? "", allowedDomains);
        if (kind === "blocked") {
            if (!url) {
                image.remove();
                return;
            }
            image.replaceWith(doc.createTextNode(describeLinkText(image.getAttribute("alt") ?? "", url)));
            return;
        }
        if (image.closest("a")) {
            // Anchor flatten keeps only the anchor's text: a link-wrapped
            // image becomes its "alt (url)" text inside that text.
            image.replaceWith(doc.createTextNode(describeLinkText(image.getAttribute("alt") ?? "", url)));
            return;
        }
        // the paste is the user action for whitelisted images; a load failure
        // right after it is worth a toast, later remounts stay silent
        if (kind === "allowed") armImageFailureReport(url);
        image.setAttribute("src", url);
        image.setAttribute("alt", image.getAttribute("alt") ?? "");
        ["srcset", "sizes", "loading", "width", "height", "style", "class", "id"].forEach(attribute => image.removeAttribute(attribute));
    });
    return doc.body.innerHTML;
};

/**
 * Markdown destination for an image: bare when the URL survives unquoted,
 * angle-wrapped only when whitespace or parentheses would break a bare
 * destination. `<`/`>` are percent-encoded because a raw `>` would end the
 * destination early.
 */
export const markdownImageDestination = (url: string): string => {
    const encoded = url.replace(/</g, "%3C").replace(/>/g, "%3E");
    return !encoded || /[\s()]/.test(encoded) ? `<${encoded}>` : encoded;
};

/** URL path image extensions recognized when pasting a bare image URL. */
const IMAGE_PATH_EXTENSIONS = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i;
const BARE_URL_RE = /^(https?:\/\/\S+)$/i;

/**
 * Markdown for a pasted image reference, or null when the pasted text is no
 * single-line image URL/image markdown. Detection is shape-only: the URL
 * path must end in an image extension — nothing is fetched to identify the
 * target (that would leak the address before any approval).
 */
export const imagePasteMarkdown = (text: string, allowedDomains: readonly string[]): string | null => {
    const trimmed = text.trim();
    if (trimmed.includes("\n")) return null;
    const markdownMatch = trimmed.match(INLINE_IMAGE_SHAPE_RE);
    if (markdownMatch) {
        const { kind, url } = classifyImageUrl(destinationOf(markdownMatch[2]), allowedDomains);
        if (kind === "blocked") return null;
        // paste = the user action for whitelisted images (see pasteReadyImages)
        if (kind === "allowed") armImageFailureReport(url);
        return `![${markdownMatch[1]}](${markdownImageDestination(url)})`;
    }
    const bare = trimmed.match(BARE_URL_RE);
    if (!bare) return null;
    const { kind, url } = classifyImageUrl(bare[1], allowedDomains);
    if (kind === "blocked") return null;
    const pathPortion = url.split(/[?#]/)[0];
    // arm only for links that actually become images: a plain-URL paste (no
    // image extension) inserts without an image node and must neither arm
    // nor clear a known-unviewable entry
    if (!pathPortion.match(IMAGE_PATH_EXTENSIONS)) return null;
    // paste = the user action for whitelisted images (see pasteReadyImages)
    if (kind === "allowed") armImageFailureReport(url);
    const file = pathPortion.split("/").pop() ?? "";
    let label = file;
    try {
        label = decodeURIComponent(file);
    } catch {
        // keep the raw basename for malformed sequences
    }
    // label characters that would terminate the label bracket
    label = label.replace(/[[\]()<>]/g, "");
    return `![${label}](${markdownImageDestination(url)})`;
};

/**
 * Flatten clipboard HTML before TipTap parses it: anchors become the text
 * "description (url)" (or just the text when there is no href) — the
 * link-mark pass re-creates marks for URLs the policy allows; pasted images
 * become approval-gated image nodes with sanitized destinations.
 */
export const flattenPastedLinks = (html: string, allowedDomains: readonly string[]): string => {
    const withPasteableImages = pasteReadyImages(html, allowedDomains);
    if (!/<a[\s>]/i.test(withPasteableImages)) return withPasteableImages;
    const doc = new DOMParser().parseFromString(withPasteableImages, "text/html");
    doc.querySelectorAll("a").forEach(anchor => {
        const label = anchor.textContent ?? "";
        // The visible text shows the pasted URL as written; the link-mark
        // pass marks it with the sanitized href, so only the click target
        // loses query string, fragment and userinfo.
        const href = anchor.getAttribute("href") ?? "";
        const text = linkTextRedundant(label, href) ? href || label : describeLinkText(label, href);
        anchor.replaceWith(doc.createTextNode(text));
    });
    return doc.body.innerHTML;
};
