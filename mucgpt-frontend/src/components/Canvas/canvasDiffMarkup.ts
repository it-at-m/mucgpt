import { DOMSerializer, Fragment } from "@tiptap/pm/model";
import type { Schema } from "@tiptap/pm/model";

import { flattenImagesIn } from "./canvasLinkNeutralization";

/**
 * Neutralizes every anchor in a serialized tree: unwraps it to its text so
 * static diff/preview surfaces can never navigate (issue #228: markdown
 * injection); the visible "description (url)" text already lives in the
 * document text.
 */
const unwrapAnchors = (root: ParentNode): void => {
    root.querySelectorAll("a").forEach(anchor => anchor.replaceWith(...anchor.childNodes));
};

/**
 * The non-editor render contract, applied once to every static surface:
 * nodes rendering invisible outside the editor (non-fetching image spans)
 * become their "alt (url)" text, anchors are unwrapped so nothing navigates.
 */
const applyStaticRules = (root: ParentNode, allowedDomains: readonly string[]): void => {
    flattenImagesIn(root, allowedDomains);
    unwrapAnchors(root);
};

/**
 * The one static materializer for canvas content outside the live editor —
 * the versions drawer's diff view and preview and the review's deletion
 * widgets all render through it. Serialized via the DOM API, so no
 * sanitization is required (identical trust level to the editor rendering
 * the same nodes).
 *
 * Returns false when nothing could be rendered; callers fall back to the
 * plain-text representation.
 */
export const appendDiffFragment = (
    container: HTMLElement,
    schema: Schema,
    fragmentJson: unknown,
    listTag: "ul" | "ol" | undefined,
    allowedDomains: readonly string[],
    listStart?: number
): boolean => {
    try {
        if (!Array.isArray(fragmentJson) || fragmentJson.length === 0) return false;
        const fragment = Fragment.fromJSON(schema, fragmentJson);
        if (fragment.childCount === 0) return false;
        const dom = DOMSerializer.fromSchema(schema).serializeFragment(fragment);
        applyStaticRules(dom, allowedDomains);
        // Inline fragments (phrase hunks) need a wrapper to stay one text line.
        const wrapper = fragment.firstChild?.isBlock ? null : document.createElement("span");
        if (wrapper) {
            wrapper.append(dom);
            container.append(wrapper);
        } else if (listTag) {
            const list = document.createElement(listTag);
            // Item fragments are lifted out of their list: an ordered wrapper
            // must carry the item's original number or every diff shows "1.".
            if (listTag === "ol" && listStart !== undefined) list.setAttribute("start", String(listStart));
            list.append(dom);
            container.append(list);
        } else {
            container.append(dom);
        }
        return true;
    } catch (error) {
        console.error("Rendering the diff fragment failed:", error);
        return false;
    }
};

/**
 * Renders a whole stored document (versions-drawer preview) through the same
 * static rules as the diff fragments.
 */
export const appendStaticContent = (container: HTMLElement, schema: Schema, nodeJson: unknown, allowedDomains: readonly string[]): boolean => {
    try {
        const node = schema.nodeFromJSON(nodeJson);
        const dom = DOMSerializer.fromSchema(schema).serializeFragment(node.content);
        applyStaticRules(dom, allowedDomains);
        container.append(dom);
        return true;
    } catch (error) {
        console.error("Rendering the canvas preview failed:", error);
        return false;
    }
};
