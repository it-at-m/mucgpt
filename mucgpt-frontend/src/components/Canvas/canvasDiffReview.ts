import { Extension } from "@tiptap/core";
import type { Node as PMNode, Schema } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

import { summarizeChangeSide, type CanvasChange } from "./canvasDiff";
import { appendDiffFragment } from "./canvasDiffMarkup";
import styles from "./CanvasDiffReview.module.css";

/** Hover highlight class, applied from the controller to all inserted parts of one change. */
export const insertionHoverClass = styles.insertionHover;

export interface CanvasReviewLabels {
    addedText: string;
    removedText: string;
    acceptNew: string;
    keepOld: string;
    removeOld: string;
    removeNew: string;
}

/** Transactions carrying this meta replace the review decoration set. */
export const CANVAS_REVIEW_META = "canvasReviewDecorations";

const canvasReviewPluginKey = new PluginKey<{ decorations: DecorationSet }>("canvasReview");

/**
 * Holds the review decorations outside the document: nothing in the ProseMirror
 * doc or its JSON/markdown serialization changes while changes are pending,
 * so the agent always sees the new text and snapshots stay clean.
 */
export const CanvasDiffReview = Extension.create({
    name: "canvasDiffReview",
    addProseMirrorPlugins() {
        return [
            new Plugin<{ decorations: DecorationSet }>({
                key: canvasReviewPluginKey,
                state: {
                    init: () => ({ decorations: DecorationSet.empty }),
                    apply(tr, value) {
                        const next = tr.getMeta(CANVAS_REVIEW_META) as DecorationSet | undefined;
                        if (next !== undefined) return { decorations: next.map(tr.mapping, tr.doc) };
                        if (tr.docChanged) return { decorations: value.decorations.map(tr.mapping, tr.doc) };
                        return value;
                    }
                },
                props: {
                    decorations(state) {
                        return canvasReviewPluginKey.getState(state)?.decorations ?? null;
                    }
                }
            })
        ];
    }
});

const reviewDecorations = (state: EditorState): DecorationSet => canvasReviewPluginKey.getState(state)?.decorations ?? DecorationSet.empty;

/** Keeps only the decorations whose spec passes the predicate (used to drop resolved changes). */
export const filterReviewDecorations = (state: EditorState, keep: (spec: Record<string, unknown>) => boolean): DecorationSet =>
    DecorationSet.create(
        state.doc,
        reviewDecorations(state).find(undefined, undefined, spec => keep((spec ?? {}) as Record<string, unknown>))
    );

const changeAttrs = (change: CanvasChange, action: "accept" | "reject"): Record<string, string> => ({
    "data-canvas-review-change": change.id,
    "data-canvas-review-action": action
});

/** Spec tag used to identify and drop a change's decorations later. */
const changeSpec = (change: CanvasChange): Record<string, unknown> => ({ changeId: change.id });

const screenReaderLabel = (label: string, kind: "added" | "removed") => () => {
    const element = document.createElement("span");
    element.className = styles.screenReaderOnly;
    element.setAttribute("contenteditable", "false");
    element.setAttribute("data-canvas-review-label", kind);
    element.textContent = `${label} `;
    return element;
};

/**
 * Tooltip/accessible name per hovered element and change kind: accepting keeps
 * the new text (or removes the old one when nothing was added), rejecting keeps
 * the old text (or removes the new one when nothing was removed).
 */
const tooltip = (labels: CanvasReviewLabels, change: CanvasChange, action: "accept" | "reject"): string => {
    // The change kind decides the action: text excerpts can be empty while the
    // saved fragment still restores content (image nodes, empty table cells),
    // and the fragment provides the "alt (url)" snippet for such content.
    const oldSummary = summarizeChangeSide(change.oldText, change.oldFragmentJson);
    const newSummary = summarizeChangeSide(change.newText, change.newFragmentJson);
    const withExcerpt = (label: string, excerpt: string): string => (excerpt ? `${label}: ${excerpt}` : label);
    if (action === "accept") {
        return change.kind === "delete" ? withExcerpt(labels.removeOld, oldSummary) : withExcerpt(labels.acceptNew, newSummary);
    }
    return change.kind === "insert" ? withExcerpt(labels.removeNew, newSummary) : withExcerpt(labels.keepOld, oldSummary);
};

const controlButton = (
    className: string,
    glyph: string,
    change: CanvasChange,
    action: "accept" | "reject",
    label: string,
    disabled = false
): HTMLButtonElement => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = glyph;
    button.setAttribute("aria-label", label);
    button.title = label;
    button.disabled = disabled;
    for (const [name, value] of Object.entries(changeAttrs(change, action))) button.setAttribute(name, value);
    return button;
};

/** Widgets between list items must be list items themselves (valid <ul> DOM). */
const listWrapper = (child: HTMLElement): HTMLLIElement => {
    const item = document.createElement("li");
    item.className = styles.listWidget;
    item.appendChild(child);
    return item;
};

const controlsWidget = (change: CanvasChange, labels: CanvasReviewLabels, block: boolean, list: boolean, locked: boolean) => () => {
    const container = document.createElement("span");
    container.className = block ? `${styles.controls} ${styles.controlsBlock}` : styles.controls;
    container.setAttribute("contenteditable", "false");
    container.append(
        controlButton(styles.acceptControl, "✓", change, "accept", tooltip(labels, change, "accept")),
        controlButton(styles.rejectControl, "✕", change, "reject", tooltip(labels, change, "reject"), locked)
    );
    return list ? listWrapper(container) : container;
};

/** Strikethrough button holding the removed text; clicking/activating it rejects the change. */
const deletionWidget =
    (change: CanvasChange, labels: CanvasReviewLabels, block: boolean, list: boolean, schema: Schema, allowedDomains: readonly string[], locked: boolean) =>
    () => {
        // Block-level removals may contain block content (lists, tables), which a
        // <button> must not contain — a focusable role="button" div is used instead.
        const root = document.createElement(block ? "div" : "button");
        if (block) {
            root.setAttribute("role", "button");
            root.setAttribute("tabindex", locked ? "-1" : "0");
            if (locked) root.setAttribute("aria-disabled", "true");
        } else {
            (root as HTMLButtonElement).type = "button";
            (root as HTMLButtonElement).disabled = locked;
        }
        root.className = block ? styles.deletionBlock : styles.deletion;
        if (!appendDiffFragment(root, schema, change.oldFragmentJson, change.oldFragmentTag, allowedDomains, change.oldFragmentStart)) {
            root.textContent = change.oldText;
        }
        const rejectText = tooltip(labels, change, "reject");
        const oldSummary = summarizeChangeSide(change.oldText, change.oldFragmentJson);
        root.setAttribute("aria-label", `${labels.removedText}${oldSummary ? ` ${oldSummary}` : ""}. ${labels.keepOld}`);
        root.title = rejectText;
        for (const [name, value] of Object.entries(changeAttrs(change, "reject"))) root.setAttribute(name, value);
        return list && block ? listWrapper(root) : root;
    };

/** True when the change's end position sits inside a list (widgets need <li>). */
const inListContext = (doc: PMNode, position: number): boolean => {
    const name = doc.resolve(Math.min(position, doc.content.size)).parent.type.name;
    return name === "bulletList" || name === "orderedList";
};

const inlineDecorations = (
    change: CanvasChange,
    labels: CanvasReviewLabels,
    schema: Schema,
    allowedDomains: readonly string[],
    locked: boolean
): Decoration[] => {
    const decorations: Decoration[] = [];
    if (change.kind !== "delete") {
        decorations.push(
            Decoration.widget(change.from, screenReaderLabel(labels.addedText, "added"), {
                side: -1,
                key: `${change.id}-added-label`,
                ...changeSpec(change)
            })
        );
        decorations.push(
            Decoration.inline(
                change.from,
                change.to,
                { class: styles.insertion, title: tooltip(labels, change, "accept"), ...changeAttrs(change, "accept") },
                changeSpec(change)
            )
        );
    }
    // Order matches the accept/reject controls: new text, removed text, buttons.
    if (change.oldText.trim()) {
        decorations.push(
            Decoration.widget(change.to, deletionWidget(change, labels, false, false, schema, allowedDomains, locked), {
                // The mapped pure-deletion range uses the positive association;
                // keep its struck text and controls on that same side of inserts.
                side: 1,
                key: `${change.id}-old-${locked}`,
                stopEvent: () => true,
                ...changeSpec(change)
            })
        );
    }
    decorations.push(
        Decoration.widget(change.to, controlsWidget(change, labels, false, false, locked), {
            side: 1,
            key: `${change.id}-controls-${locked}`,
            stopEvent: () => true,
            ...changeSpec(change)
        })
    );
    return decorations;
};

/**
 * Node decorations apply to exactly one node: a change covering several blocks
 * (coalesced insert run) needs one decoration per covered top-most node, or
 * none of the attributes would be applied at all.
 */
const coveredNodes = (doc: PMNode, from: number, to: number): { node: PMNode; pos: number }[] => {
    const covered: { node: PMNode; pos: number }[] = [];
    let outerEnd = -1;
    doc.nodesBetween(from, to, (node, pos) => {
        // nodesBetween yields container nodes before their descendants, so a
        // running end boundary keeps only the top-most covered nodes.
        if (node.isBlock && pos >= outerEnd && pos >= from && pos + node.nodeSize <= to) {
            covered.push({ node, pos });
            outerEnd = pos + node.nodeSize;
        }
        return true;
    });
    return covered;
};

const blockDecorations = (
    doc: PMNode,
    change: CanvasChange,
    labels: CanvasReviewLabels,
    list: boolean,
    schema: Schema,
    allowedDomains: readonly string[],
    locked: boolean
): Decoration[] => {
    const decorations: Decoration[] = [];
    if (change.kind !== "delete") {
        decorations.push(
            Decoration.widget(
                change.from,
                () => {
                    const label = screenReaderLabel(labels.addedText, "added")();
                    return list ? listWrapper(label) : label;
                },
                {
                    side: -1,
                    key: `${change.id}-added-label`,
                    ...changeSpec(change)
                }
            )
        );
        // Identical markup for every covered paragraph (the whole-document
        // fallback can cover thousands of them): compute the label once.
        const acceptTooltip = tooltip(labels, change, "accept");
        for (const { node, pos } of coveredNodes(doc, change.from, change.to)) {
            decorations.push(
                Decoration.node(
                    pos,
                    pos + node.nodeSize,
                    { class: styles.insertedBlock, title: acceptTooltip, ...changeAttrs(change, "accept") },
                    changeSpec(change)
                )
            );
        }
    }
    // Order matches the accept/reject controls: added text, removed text, buttons.
    // Structural removals (image-only ranges, tables with empty cells) carry no
    // document text but a stored fragment renders them.
    const removedFragment = Array.isArray(change.oldFragmentJson) && change.oldFragmentJson.length > 0;
    if (change.oldText.trim() || removedFragment) {
        decorations.push(
            Decoration.widget(change.to, deletionWidget(change, labels, true, list, schema, allowedDomains, locked), {
                side: 1,
                key: `${change.id}-old-${locked}`,
                stopEvent: () => true,
                ...changeSpec(change)
            })
        );
    }
    decorations.push(
        Decoration.widget(change.to, controlsWidget(change, labels, true, list, locked), {
            side: 1,
            key: `${change.id}-controls-${locked}`,
            stopEvent: () => true,
            ...changeSpec(change)
        })
    );
    return decorations;
};

/**
 * Builds the review layer: highlighted added text, strikethrough removed text,
 * screen-reader labels and per-change accept/reject controls. The document itself is not
 * modified — range decorations and widgets are view-only.
 */
export function buildReviewDecorations(
    doc: PMNode,
    changes: CanvasChange[],
    labels: CanvasReviewLabels,
    schema: Schema,
    allowedDomains: readonly string[],
    locked = false
): DecorationSet {
    const decorations: Decoration[] = [];
    for (const change of changes) {
        const list = inListContext(doc, change.to);
        decorations.push(
            ...(change.level === "inline"
                ? inlineDecorations(change, labels, schema, allowedDomains, locked)
                : blockDecorations(doc, change, labels, list, schema, allowedDomains, locked))
        );
    }
    return DecorationSet.create(doc, decorations);
}
