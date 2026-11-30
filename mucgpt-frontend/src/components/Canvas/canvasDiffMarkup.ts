import { DOMSerializer, Fragment } from "@tiptap/pm/model";
import type { Schema } from "@tiptap/pm/model";

import { flattenImagesIn } from "./canvasLinkNeutralization";

/**
 * Renders a diff fragment (PM node JSON array) as properly formatted DOM —
 * the same rendering the editor uses for this content, only styled by the
 * diff view. Nodes that render invisible outside the live editor (non-fetching
 * image spans) are converted to their "alt (url)" text via flattenImagesIn, so
 * the diff view shows the same visible content as the editor and the drawer
 * preview. Serialized via the DOM API, so no sanitization is required
 * (identical trust level to the editor rendering the same nodes).
 *
 * Returns false when nothing could be rendered; callers fall back to the
 * plain-text representation.
 */
export const appendDiffFragment = (
    container: HTMLElement,
    schema: Schema,
    fragmentJson: unknown,
    listTag: "ul" | "ol" | undefined,
    allowedDomains: readonly string[]
): boolean => {
    try {
        if (!Array.isArray(fragmentJson) || fragmentJson.length === 0) return false;
        const fragment = Fragment.fromJSON(schema, fragmentJson);
        if (fragment.childCount === 0) return false;
        const dom = DOMSerializer.fromSchema(schema).serializeFragment(fragment);
        flattenImagesIn(dom, allowedDomains);
        // Inline fragments (phrase hunks) need a wrapper to stay one text line.
        const wrapper = fragment.firstChild?.isBlock ? null : document.createElement("span");
        if (wrapper) {
            wrapper.append(dom);
            container.append(wrapper);
        } else if (listTag) {
            const list = document.createElement(listTag);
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
