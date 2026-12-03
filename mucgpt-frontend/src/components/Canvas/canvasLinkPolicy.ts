import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorState, Transaction } from "@tiptap/pm/state";

import {
    AUTOLINK_RE,
    INLINE_IMAGE_RE,
    INLINE_LINK_RE,
    anchorHrefOf,
    classifyImageUrl,
    classifyUrl,
    describeLinkText,
    destinationOf,
    markdownLinksToPlainText,
    transformOutsideVerbatim
} from "../MarkdownRenderer/markdownLinkPolicy";
import { isAllowedForSession, openExternalUrl, requestExternalLink } from "../MarkdownRenderer/externalLinkGuard";

/**
 * Canvas link/image policy (issue #228): agent-written markdown keeps its
 * `desc (url)` text form, and the link-mark pass below decides per URL
 * whether the `(url)` part becomes a clickable link (allowlisted host:
 * full URL; otherwise: query string, fragment and userinfo stripped).
 * Images become approval-gated nodes (canvasImage.tsx); their ingestion
 * runs through prepareCanvasMarkdown first.
 */

/**
 * Markdown entering the editor: link and image destinations are rewritten to
 * their policy URL (allowlisted host: unchanged; otherwise the URL without
 * query string, fragment and userinfo), so the visible "desc (url)" text and
 * the later link mark carry the sanitized URL; blocked destinations keep
 * their raw form as text. Valid image destinations become image markdown for
 * the parser; blocked images degrade to their alt text.
 */
export const prepareCanvasMarkdown = (markdown: string, allowedDomains: readonly string[]): string => {
    const policyUrl = (destination: string): string => {
        const url = destinationOf(destination);
        const { kind, url: safeUrl } = classifyUrl(url, allowedDomains);
        return kind === "blocked" ? url : safeUrl;
    };
    // Code contents stay literal: fenced and inline code keep their examples
    // untouched by the destination rewrites.
    let prepared = transformOutsideVerbatim(markdown, part =>
        part
            .replace(INLINE_LINK_RE, (_match, label: string, destination: string) => `[${label}](${policyUrl(destination)})`)
            .replace(AUTOLINK_RE, (match, url: string) => {
                const { kind, url: safeUrl } = classifyUrl(url, allowedDomains);
                return kind === "blocked" ? match : `<${safeUrl}>`;
            })
            .replace(INLINE_IMAGE_RE, (_match, alt: string, destination: string) => {
                const url = destinationOf(destination);
                const { kind, url: safeUrl } = classifyImageUrl(url, allowedDomains);
                return kind === "blocked" ? describeLinkText(alt, url) : `![${alt}](${safeUrl})`;
            })
    );
    const tokens: string[] = [];
    prepared = prepared.replace(/!\[[^\]\n]*\]\([^)\n]+\)/g, match => `\uE000${tokens.push(match) - 1}\uE001`);
    prepared = markdownLinksToPlainText(prepared);
    prepared = prepared.replace(/\uE000(\d+)\uE001/g, (_match, index: string) => tokens[Number(index)] ?? "");
    return prepared;
};

// Bare autolink-literal domains, mirrored from the GFM behavior of the chat:
// a `www.`-prefixed host plus optional path is clickable (the chat invents
// `http:` for it), while other scheme-less text stays plain.
const CLICKABLE_TEXT_RE =
    /\((https?:\/\/[^()\s]+|mailto:[^\s()]+)\)|\b(?:https?:\/\/|mailto:)[^\s<>()[\]]+[^\s<>()[\].,;:!?'"{}]|(?<![\w.:])(?<!\bhttps?:\/\/)\bwww\.[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s<>()[\]]*[^\s<>()[\].,;:!?'"{}])?/gi;

/**
 * Applies the link policy to a document: text like `(https://host/path)`
 * (the plain-text link view), bare URLs and bare `www.`-autolink domains
 * become a link mark on the URL part; existing marks are re-classified and
 * unsanitized/blocked marks are removed. Spans are rebuilt across adjacent
 * text nodes within a paragraph, so a link keeps growing while the URL is
 * typed (the Link mark is not inclusive, typed characters would otherwise
 * detach into an unmarked node). Idempotent: nothing changes when everything
 * already complies.
 */
const URL_SHAPED_TEXT_RE = /^(?:https?:\/\/|mailto:|www\.)/i;

interface InlineUnit {
    from: number;
    to: number;
    text: string;
    linkHref: string | null;
    code: boolean;
    charStart: number;
}

const policyTransactions = (state: EditorState, allowedDomains: readonly string[]): Transaction | null => {
    const markType = state.schema.marks.link;
    if (!markType) return null;
    const tr = state.tr;
    state.doc.descendants((block, blockPos) => {
        if (!block.isTextblock) return;
        const units: InlineUnit[] = [];
        let concatenated = "";
        block.forEach((child, offset) => {
            const from = blockPos + 1 + offset;
            const code = child.marks.some(mark => mark.type.name === "code");
            const link = child.marks.find(mark => mark.type === markType);
            const unit: InlineUnit = {
                from,
                to: from + child.nodeSize,
                text: child.isText ? (child.text ?? "") : "",
                linkHref: link ? String(link.attrs.href ?? "") : null,
                code,
                charStart: concatenated.length
            };
            units.push(unit);
            concatenated += code || !child.isText ? " " : unit.text;
        });

        // inline nodes (images, breaks) and code spans take one placeholder
        // character so URLs never reach across them
        const docPos = (charIndex: number): number | null => {
            for (const unit of units) {
                const width = unit.code || !unit.text || unit.from === unit.to ? 1 : unit.text.length;
                if (charIndex < unit.charStart + width) {
                    if (unit.code || !unit.text) return null;
                    return unit.from + (charIndex - unit.charStart);
                }
            }
            if (charIndex === concatenated.length) {
                const tail = [...units].reverse().find(unit => !unit.code && unit.text);
                return tail ? tail.to : null;
            }
            return null;
        };

        const spans: Array<{ from: number; to: number }> = [];
        for (const match of concatenated.matchAll(CLICKABLE_TEXT_RE)) {
            const inner = match[1];
            const parenthesized = typeof inner === "string";
            const bareDomain = !parenthesized && match[0].toLowerCase().startsWith("www.");
            const candidate = parenthesized ? inner : bareDomain ? `http://${match[0]}` : match[0];
            const { kind, url: classifiedUrl } = classifyUrl(candidate, allowedDomains);
            if (kind === "blocked") continue;
            const from = docPos(match.index + (parenthesized ? 1 : 0));
            const to = docPos(match.index + match[0].length - (parenthesized ? 1 : 0));
            if (from === null || to === null) continue;
            tr.removeMark(from, to, markType);
            tr.addMark(from, to, markType.create({ href: anchorHrefOf(kind, classifiedUrl) }));
            spans.push({ from, to });
        }

        // spans covered everything relevant; what remains is mark repair:
        // link marks on URL-shaped text outside any span are edit residue, and
        // label marks (e.g. "Formular" from `[label](url)` parsing) keep their
        // classification
        for (const unit of units) {
            if (!unit.linkHref || unit.code) continue;
            if (spans.some(span => span.from <= unit.from && unit.to <= span.to)) continue;
            const staleUrlText = URL_SHAPED_TEXT_RE.test(unit.text);
            const { kind, url } = classifyUrl(unit.linkHref, allowedDomains);
            if (!staleUrlText && kind === "allowed") continue;
            const covering = spans.filter(span => span.from < unit.to && span.to > unit.from).sort((left, right) => left.from - right.from);
            let cursor = unit.from;
            const boundaries: number[] = [];
            for (const span of covering) {
                if (span.from > cursor) boundaries.push(cursor, Math.min(span.from, unit.to));
                cursor = Math.max(cursor, Math.min(span.to, unit.to));
                if (cursor >= unit.to) break;
            }
            if (cursor < unit.to) boundaries.push(cursor, unit.to);
            for (let index = 0; index < boundaries.length; index += 2) {
                if (kind === "blocked" || staleUrlText) tr.removeMark(boundaries[index], boundaries[index + 1], markType);
                else tr.addMark(boundaries[index], boundaries[index + 1], markType.create({ href: url }));
            }
        }
    });
    return tr.docChanged ? tr : null;
};

/**
 * DOM click/auxclick guard for the canvas editor: trusted links (allowlisted
 * hosts and session-allowed URLs) open explicitly — the editor is
 * contenteditable, so plain clicks never follow the DOM anchor default —
 * every other clickable link asks for confirmation first (externalLinkGuard);
 * blocked destinations have no mark and are left alone.
 */
export const interceptLinkClicks = (event: Event, allowedDomains: readonly string[]): boolean => {
    const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!anchor) return false;
    const { kind, url } = classifyUrl(anchor.getAttribute("href") ?? "", allowedDomains);
    if (kind === "blocked") return false;
    if (kind === "sanitized" && !isAllowedForSession(url)) {
        event.preventDefault();
        requestExternalLink(url);
        return true;
    }
    event.preventDefault();
    openExternalUrl(anchorHrefOf(kind, url));
    return true;
};

export const canvasLinkMarks = (getAllowedDomains: () => readonly string[]) =>
    Extension.create({
        name: "canvasLinkMarks",
        addProseMirrorPlugins() {
            return [
                new Plugin({
                    key: new PluginKey("canvasLinkMarks"),
                    appendTransaction: (transactions, _oldState, newState) =>
                        transactions.some(transaction => transaction.docChanged) ? policyTransactions(newState, getAllowedDomains()) : null
                })
            ];
        }
    });

/**
 * Sanitize link marks of a ProseMirror document JSON (e.g. a stored
 * revision): allowed hosts keep their full href, everything else gets the
 * sanitized href, blocked destinations lose the mark.
 */
export const withPolicyLinkMarks = (docJson: unknown, allowedDomains: readonly string[]): unknown => {
    if (Array.isArray(docJson)) return docJson.map(node => withPolicyLinkMarks(node, allowedDomains));
    if (docJson === null || typeof docJson !== "object") return docJson;
    const source = docJson as Record<string, unknown>;
    const result: Record<string, unknown> = { ...source };
    if (Array.isArray(source.marks)) {
        result.marks = source.marks.flatMap(mark => {
            const entry = mark as Record<string, unknown> | null;
            if (entry?.type !== "link") return [mark];
            const attrs = (entry.attrs ?? {}) as Record<string, unknown>;
            const { kind, url } = classifyUrl(String(attrs.href ?? ""), allowedDomains);
            if (kind === "blocked") return [];
            if (kind === "allowed") return [mark];
            return [{ ...entry, attrs: { ...attrs, href: url } }];
        });
    }
    if (source.content) result.content = withPolicyLinkMarks(source.content, allowedDomains);
    return result;
};
