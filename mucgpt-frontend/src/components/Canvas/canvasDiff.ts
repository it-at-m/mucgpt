import type { Node as PMNode } from "@tiptap/pm/model";

/**
 * Diff between two canvas documents for the accept/reject review.
 *
 * Replacements of plain-text blocks are split into *hunks*: a maximal run of
 * consecutive changed words forms one change (one added/removed pair), so several
 * edits inside the same paragraph can be accepted or rejected independently.
 * Lists are diffed per bullet: each list item of a matched list pair is its own
 * unit, so editing one bullet does not mark the whole list.
 * Structural changes (tables, code, type changes, merge/split runs, items with
 * nested lists) and pure insertions/deletions stay block-level.
 *
 * Positions are positions in the target document. Pure deletions have an empty
 * range (the anchor where the old content was removed).
 */
export interface CanvasDiffSegment {
    kind: "equal" | "insert" | "delete";
    text: string;
}

export interface CanvasChange {
    id: string;
    /** inline = phrase hunk inside a text block; block = whole block/list item(s). */
    level: "inline" | "block";
    kind: "insert" | "delete" | "replace";
    /** Target document range; empty for pure deletions (insertion anchor). */
    from: number;
    to: number;
    /** Baseline content restored on reject; null for pure insertions. */
    oldSliceJson: unknown;
    /** Removed content shown with a strikethrough. */
    oldText: string;
    /** Added content; empty for pure deletions. */
    newText: string;
    /** List marker for static preview fallback lines ("• " / "3. "); inline changes only. */
    previewPrefix?: string;
    /** Baseline content as PM node JSON array, rendered formatted in diff views. */
    oldFragmentJson?: unknown;
    /** List wrapper for the old fragment when it consists of list items. */
    oldFragmentTag?: "ul" | "ol";
    /** Target content as PM node JSON array, rendered formatted in diff views. */
    newFragmentJson?: unknown;
    /** List wrapper for the new fragment when it consists of list items. */
    newFragmentTag?: "ul" | "ol";
    /** Display number of the removed ordered-list item; undefined otherwise. */
    oldFragmentStart?: number;
    /** Display number of the added ordered-list item; undefined otherwise. */
    newFragmentStart?: number;
    /**
     * Full-context preview of one inline change (static diff surfaces): the
     * whole paragraph/paragraph list item, with the hunk's word ranges inside
     * the context text. The review itself decorates live text and ignores this.
     */
    previewContext?: {
        oldText: string;
        oldJson: unknown;
        newText: string;
        newJson?: unknown;
        tag?: "ul" | "ol";
        oldListStart?: number;
        newListStart?: number;
        oldStart: number;
        oldEnd: number;
        newStart: number;
        newEnd: number;
        /** Removed content of the change, shown struck inside the new context (preview only). */
        deletions: PreviewDeletion[];
    };
}

interface PreviewDeletion {
    /** Offset into the context's new text where the removed words sat. */
    at: number;
    text: string;
}

/**
 * Static preview item for a stored revision versus the current text. Produced by
 * the same walk as the review changes, so both surfaces cannot drift apart.
 */
export interface CanvasDiffPreviewItem {
    kind: "equal" | "insert" | "delete" | "replace";
    oldLines: string[];
    newLines: string[];
    oldFragmentJson?: unknown;
    oldFragmentTag?: "ul" | "ol";
    newFragmentJson?: unknown;
    newFragmentTag?: "ul" | "ol";
    /** Display number of the removed ordered-list item; undefined otherwise. */
    oldFragmentStart?: number;
    /** Display number of the added ordered-list item; undefined otherwise. */
    newFragmentStart?: number;
    /** Full text belonging to oldFragmentJson when the item comes from an inline change. */
    oldContextText?: string;
    oldContextRanges?: Array<[number, number]>;
    /** Full text belonging to newFragmentJson when the item comes from an inline change. */
    newContextText?: string;
    newContextRanges?: Array<[number, number]>;
    /** Removed words shown struck inside the new context at `at` (inline changes). */
    deletions?: PreviewDeletion[];
}

export interface CanvasTextHunk {
    /** Offsets into the old/new plain text of the block. */
    oldStart: number;
    oldEnd: number;
    newStart: number;
    newEnd: number;
    oldText: string;
    newText: string;
}

type DiffOp = { type: "equal"; a: number; b: number } | { type: "insert"; b: number } | { type: "delete"; a: number };

/** A diffable node with its position and (for list items) its marker prefix. */
interface DiffPiece {
    node: PMNode;
    from: number;
    /** "• " or "3. " for list items; undefined for top-level blocks. */
    prefix?: string;
    /** List wrapper tag for formatted fragment rendering; list items only. */
    listTag?: "ul" | "ol";
    /** Display number of an ordered-list item; undefined otherwise. */
    listStart?: number;
}

/** Upper bound for the LCS matrix; larger inputs degrade to a coarse comparison. */
const MAX_MATRIX_CELLS = 250_000;
/** Inline word diffs are skipped beyond this combined text length. */
const MAX_INLINE_TEXT = 60_000;
/** Hunks separated by at most this many unchanged words merge into one decision. */
const MAX_MERGE_GAP_WORDS = 2;

const diffSequences = <T>(a: T[], b: T[], equals: (left: T, right: T) => boolean): DiffOp[] | null => {
    const n = a.length;
    const m = b.length;
    if ((n + 1) * (m + 1) > MAX_MATRIX_CELLS) return null;

    const width = m + 1;
    // dp[i][j] = LCS length of a[i:] and b[j:]
    const dp = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
            dp[i * width + j] = equals(a[i], b[j]) ? dp[(i + 1) * width + j + 1] + 1 : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
        }
    }

    const ops: DiffOp[] = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
        if (equals(a[i], b[j])) {
            ops.push({ type: "equal", a: i, b: j });
            i++;
            j++;
        } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
            ops.push({ type: "delete", a: i });
            i++;
        } else {
            ops.push({ type: "insert", b: j });
            j++;
        }
    }
    while (i < n) {
        ops.push({ type: "delete", a: i });
        i++;
    }
    while (j < m) {
        ops.push({ type: "insert", b: j });
        j++;
    }
    return ops;
};

const tokenize = (text: string): string[] => text.match(/\s+|\S+/g) ?? [];

/**
 * Word-level diff for inline highlighting. Returns null when the text is too
 * large to diff safely — the caller then degrades to a block-level change.
 */
export const diffWords = (oldText: string, newText: string): CanvasDiffSegment[] | null => {
    if (oldText.length + newText.length > MAX_INLINE_TEXT) return null;
    const oldTokens = tokenize(oldText);
    const newTokens = tokenize(newText);
    const ops = diffSequences(oldTokens, newTokens, (left, right) => left === right);
    if (!ops) return null;

    const segments: CanvasDiffSegment[] = [];
    for (const op of ops) {
        const text = op.type === "insert" ? newTokens[op.b] : oldTokens[op.a];
        const last = segments[segments.length - 1];
        if (last && last.kind === op.type) last.text += text;
        else segments.push({ kind: op.type, text });
    }
    return segments;
};

const textMarkSignatures = (doc: PMNode, from: number, to: number): string[] => {
    const signatures: string[] = [];
    doc.nodesBetween(from, to, node => {
        if (!node.isText) return;
        const signature = JSON.stringify(node.marks.map(mark => mark.toJSON()));
        for (let index = 0; index < (node.text?.length ?? 0); index++) signatures.push(signature);
    });
    return signatures;
};

/** True when equal text carries formatting that an inline word hunk cannot restore. */
const hasUncoveredFormatting = (baseline: PMNode, oldStart: number, target: PMNode, newStart: number, segments: CanvasDiffSegment[]): boolean => {
    const oldMarks = textMarkSignatures(
        baseline,
        oldStart,
        oldStart + segments.filter(segment => segment.kind !== "insert").reduce((size, segment) => size + segment.text.length, 0)
    );
    const newMarks = textMarkSignatures(
        target,
        newStart,
        newStart + segments.filter(segment => segment.kind !== "delete").reduce((size, segment) => size + segment.text.length, 0)
    );
    let oldOffset = 0;
    let newOffset = 0;
    for (const segment of segments) {
        if (segment.kind === "equal") {
            for (let offset = 0; offset < segment.text.length; offset++) {
                if (oldMarks[oldOffset + offset] !== newMarks[newOffset + offset]) return true;
            }
            oldOffset += segment.text.length;
            newOffset += segment.text.length;
        } else if (segment.kind === "delete") {
            oldOffset += segment.text.length;
        } else {
            newOffset += segment.text.length;
        }
    }
    return false;
};

/** Number of non-whitespace tokens, used to measure unchanged gaps between hunks. */
const countWords = (text: string): number => tokenize(text).filter(token => /\S/.test(token)).length;

const hunksFromSegments = (oldText: string, newText: string, segments: CanvasDiffSegment[]): CanvasTextHunk[] => {
    const hunks: CanvasTextHunk[] = [];
    let oldOffset = 0;
    let newOffset = 0;
    let current: CanvasTextHunk | null = null;
    for (const segment of segments) {
        if (segment.kind === "equal") {
            if (current) {
                hunks.push(current);
                current = null;
            }
            oldOffset += segment.text.length;
            newOffset += segment.text.length;
            continue;
        }
        current ??= { oldStart: oldOffset, oldEnd: oldOffset, newStart: newOffset, newEnd: newOffset, oldText: "", newText: "" };
        if (segment.kind === "delete") {
            current.oldEnd += segment.text.length;
            current.oldText += segment.text;
            oldOffset += segment.text.length;
        } else {
            current.newEnd += segment.text.length;
            current.newText += segment.text;
            newOffset += segment.text.length;
        }
    }
    if (current) hunks.push(current);

    // Merge hunks separated by a very short unchanged stretch: short connecting
    // words are usually part of the same edit rather than a separate decision.
    const merged: CanvasTextHunk[] = [];
    for (const hunk of hunks) {
        const last = merged[merged.length - 1];
        if (last && countWords(oldText.slice(last.oldEnd, hunk.oldStart)) <= MAX_MERGE_GAP_WORDS) {
            last.oldEnd = hunk.oldEnd;
            last.newEnd = hunk.newEnd;
            last.oldText = oldText.slice(last.oldStart, last.oldEnd);
            last.newText = newText.slice(last.newStart, last.newEnd);
        } else {
            merged.push({ ...hunk });
        }
    }
    // Whitespace-only hunks carry no visible change: auto-accepting them
    // (approval default) avoids floating controls without content.
    return merged.filter(hunk => hunk.oldText.trim().length > 0 || hunk.newText.trim().length > 0);
};

/**
 * Groups the word diff into hunks: a maximal run of changed words separated by
 * unchanged text (merging across gaps of at most two unchanged words). Each
 * hunk is an independent review change.
 */
export const diffHunks = (oldText: string, newText: string): CanvasTextHunk[] | null => {
    const segments = diffWords(oldText, newText);
    return segments ? hunksFromSegments(oldText, newText, segments) : null;
};

/** Content as plain lines for the strikethrough/preview text. */
const describeNode = (node: PMNode): string[] => {
    switch (node.type.name) {
        case "table": {
            const rows: string[] = [];
            node.forEach(row => {
                const cells: string[] = [];
                row.forEach(cell => cells.push(cell.textContent.trim()));
                rows.push(cells.join(" | "));
            });
            return rows;
        }
        case "bulletList":
        case "orderedList": {
            const lines: string[] = [];
            const start = typeof node.attrs.start === "number" ? node.attrs.start : 1;
            node.forEach((item, _offset, index) => {
                const prefix = node.type.name === "orderedList" ? `${start + index}. ` : "• ";
                lines.push(`${prefix}${item.textContent.trim()}`);
            });
            return lines;
        }
        case "horizontalRule":
            return ["—"];
        default: {
            const text = node.textContent;
            return text ? text.split("\n") : [""];
        }
    }
};

/** Lines for a diff piece; list items get their marker prefix. */
const describePiece = (piece: DiffPiece): string[] => {
    const lines = describeNode(piece.node);
    return piece.prefix ? lines.map(line => `${piece.prefix}${line}`) : lines;
};

const isPlainTextBlock = (node: PMNode): boolean => {
    if (!node.isTextblock) return false;
    let plain = true;
    node.descendants(child => {
        // Hard breaks and other inline atoms cannot be mapped to a text offset.
        if (!child.isText) plain = false;
        return plain;
    });
    return plain;
};

const simpleTextblock = (node: PMNode): PMNode | null => {
    const simpleType = node.type.name === "paragraph" || node.type.name === "heading";
    return simpleType && isPlainTextBlock(node) ? node : null;
};

/** A list item is inline-diffable when it holds exactly one plain-text paragraph. */
const simpleItemParagraph = (item: PMNode): PMNode | null => {
    if (item.childCount !== 1) return null;
    const paragraph = item.child(0);
    if (paragraph.type.name !== "paragraph" || !isPlainTextBlock(paragraph)) return null;
    return paragraph;
};

const isList = (node: PMNode): boolean => node.type.name === "bulletList" || node.type.name === "orderedList";

const sameListShape = (left: PMNode, right: PMNode): boolean =>
    isList(left) && isList(right) && left.type.name === right.type.name && JSON.stringify(left.attrs) === JSON.stringify(right.attrs);

const topLevelPieces = (doc: PMNode): DiffPiece[] => {
    const pieces: DiffPiece[] = [];
    doc.forEach((node, offset) => pieces.push({ node, from: offset }));
    return pieces;
};

/** List items as diff pieces with their list marker prefix. */
const listItemPieces = (list: PMNode, listPos: number): DiffPiece[] => {
    const start = typeof list.attrs.start === "number" ? list.attrs.start : 1;
    const pieces: DiffPiece[] = [];
    const listTag: "ul" | "ol" = list.type.name === "orderedList" ? "ol" : "ul";
    list.forEach((item, offset, index) => {
        const prefix = list.type.name === "orderedList" ? `${start + index}. ` : "• ";
        const listStart = list.type.name === "orderedList" ? start + index : undefined;
        pieces.push({ node: item, from: listPos + 1 + offset, prefix, listTag, listStart });
    });
    return pieces;
};

/** Truncated plain-text excerpt for review tooltips and accessible labels. */
export const summarize = (text: string): string => {
    const collapsed = text.replace(/\s+/g, " ").trim();
    return collapsed.length > 60 ? `${collapsed.slice(0, 57)}…` : collapsed;
};

/**
 * Plain text of a stored diff fragment: text nodes verbatim, image nodes as
 * their "alt (url)" preview text (the same form the versions drawer uses),
 * so tooltips can describe changes that consist of (or contain) images.
 */
export const fragmentText = (fragmentJson: unknown): string => {
    if (!Array.isArray(fragmentJson)) return "";
    let text = "";
    const walk = (node: unknown) => {
        if (!node || typeof node !== "object") return;
        const {
            type,
            text: nodeText,
            content,
            attrs
        } = node as {
            type?: string;
            text?: unknown;
            content?: unknown[];
            attrs?: { alt?: unknown; src?: unknown };
        };
        if (typeof nodeText === "string") {
            text += nodeText;
        } else if (type === "image") {
            const alt = typeof attrs?.alt === "string" ? attrs.alt : "";
            const url = typeof attrs?.src === "string" ? attrs.src : "";
            text += alt && url ? `${alt} (${url})` : alt || url;
        } else if (Array.isArray(content)) {
            content.forEach(walk);
        }
    };
    (fragmentJson as unknown[]).forEach(walk);
    return text;
};

/** Summarizes a change side for tooltips: fragment text first, raw text as fallback. */
export const summarizeChangeSide = (text: string, fragmentJson?: unknown): string => {
    const fragment = fragmentText(fragmentJson);
    return summarize(fragment || text);
};

/**
 * Text positions: plain-text blocks contain only text nodes and list items hold
 * their single paragraph as first child, so one character is one position
 * (marks do not affect positions).
 */
const blockTextStart = (piece: DiffPiece): number => piece.from + 1;
const itemTextStart = (piece: DiffPiece): number => piece.from + 2;

const inlineChanges = (
    baseline: PMNode,
    target: PMNode,
    oldText: string,
    oldTextStart: number,
    newText: string,
    newTextStart: number,
    nextChangeId: () => string,
    previewPrefix?: string,
    context?: { oldJson: unknown; newJson: unknown; tag?: "ul" | "ol"; oldListStart?: number; newListStart?: number }
): CanvasChange[] | null => {
    const segments = diffWords(oldText, newText);
    if (!segments) return null;
    if (hasUncoveredFormatting(baseline, oldTextStart, target, newTextStart, segments)) return null;

    const hunks = hunksFromSegments(oldText, newText, segments);
    // An empty result means nothing visible is left to review (all hunks were
    // whitespace-only): the caller must emit no change at all, not fall back to
    // a block-level one. Only a failed word diff (`segments === null`) degrades.
    if (hunks.length === 0) return [];

    return hunks.map(hunk => {
        const kind = hunk.oldText && hunk.newText ? "replace" : hunk.newText ? "insert" : "delete";
        return {
            id: nextChangeId(),
            level: "inline" as const,
            kind,
            from: newTextStart + hunk.newStart,
            to: newTextStart + hunk.newEnd,
            oldSliceJson: hunk.oldText ? baseline.slice(oldTextStart + hunk.oldStart, oldTextStart + hunk.oldEnd).toJSON() : null,
            oldText: hunk.oldText,
            newText: hunk.newText,
            previewPrefix,
            oldFragmentJson: hunk.oldText ? baseline.slice(oldTextStart + hunk.oldStart, oldTextStart + hunk.oldEnd).content.toJSON() : undefined,
            newFragmentJson: hunk.newText ? target.slice(newTextStart + hunk.newStart, newTextStart + hunk.newEnd).content.toJSON() : undefined,
            previewContext: context
                ? {
                      oldText,
                      oldJson: context.oldJson,
                      newText,
                      newJson: context.newJson,
                      tag: context.tag,
                      oldStart: hunk.oldStart,
                      oldEnd: hunk.oldEnd,
                      newStart: hunk.newStart,
                      newEnd: hunk.newEnd,
                      oldListStart: context.oldListStart,
                      newListStart: context.newListStart,
                      deletions: hunk.oldText ? [{ at: hunk.newStart, text: hunk.oldText }] : []
                  }
                : undefined
        };
    });
};

const blockChange = (
    baseline: PMNode,
    removed: DiffPiece[],
    added: DiffPiece[],
    oldStart: number,
    newStart: number,
    nextChangeId: () => string
): CanvasChange => {
    const oldSize = removed.reduce((size, piece) => size + piece.node.nodeSize, 0);
    const newSize = added.reduce((size, piece) => size + piece.node.nodeSize, 0);
    const oldLines = removed.flatMap(describePiece);
    const newLines = added.flatMap(describePiece);
    const kind = removed.length === 0 ? "insert" : added.length === 0 ? "delete" : "replace";
    // Pieces of one run share their container, so one list wrapper fits all.
    const oldFragmentTag = removed.every(piece => piece.listTag) ? removed[0]?.listTag : undefined;
    const newFragmentTag = added.every(piece => piece.listTag) ? added[0]?.listTag : undefined;
    // An ordered run takes its first item's number: consecutive items would
    // discard the start when their numbers differ.
    const oldFragmentStart = removed[0]?.listTag === "ol" ? removed[0]?.listStart : undefined;
    const newFragmentStart = added[0]?.listTag === "ol" ? added[0]?.listStart : undefined;
    return {
        id: nextChangeId(),
        level: "block",
        kind,
        from: newStart,
        to: newStart + newSize,
        oldSliceJson: removed.length > 0 ? baseline.slice(oldStart, oldStart + oldSize).toJSON() : null,
        oldText: oldLines.join("\n"),
        newText: newLines.join("\n"),
        oldFragmentJson: removed.length > 0 ? removed.map(piece => piece.node.toJSON()) : undefined,
        oldFragmentTag,
        oldFragmentStart,
        newFragmentJson: added.length > 0 ? added.map(piece => piece.node.toJSON()) : undefined,
        newFragmentTag,
        newFragmentStart
    };
};

const previewForChange = (change: CanvasChange): CanvasDiffPreviewItem => {
    if (change.previewContext) {
        const context = change.previewContext;
        const lines = (text: string) => (text ? [change.previewPrefix ? `${change.previewPrefix}${text}` : text] : []);
        // Fallback lines follow the entry's kind: a pure insertion never
        // displays an old side, a pure deletion never a new one.
        const showOld = change.kind === "delete" || change.kind === "replace";
        const showNew = change.kind === "insert" || change.kind === "replace";
        return {
            kind: change.kind,
            oldLines: showOld ? lines(context.oldText) : [],
            newLines: showNew ? lines(context.newText) : [],
            oldFragmentJson: context.oldJson,
            oldFragmentTag: context.tag,
            oldFragmentStart: context.oldListStart,
            newFragmentJson: context.newJson,
            newFragmentTag: context.tag,
            newFragmentStart: context.newListStart,
            oldContextText: context.oldText,
            newContextText: context.newText,
            oldContextRanges: context.oldText ? [[context.oldStart, context.oldEnd]] : [],
            newContextRanges: context.newText ? [[context.newStart, context.newEnd]] : [],
            deletions: context.deletions ?? []
        };
    }
    const prefix = change.level === "inline" ? change.previewPrefix : undefined;
    const withPrefix = (lines: string[]) => (prefix ? lines.map(line => `${prefix}${line}`) : lines);
    const lines = (text: string): string[] => (change.level === "inline" ? (text ? [text] : []) : text ? text.split("\n") : []);
    return {
        kind: change.kind,
        oldLines: withPrefix(lines(change.oldText)),
        newLines: withPrefix(lines(change.newText)),
        oldFragmentJson: change.oldFragmentJson,
        oldFragmentTag: change.oldFragmentTag,
        oldFragmentStart: change.oldFragmentStart,
        newFragmentJson: change.newFragmentJson,
        newFragmentTag: change.newFragmentTag,
        newFragmentStart: change.newFragmentStart
    };
};

interface DiffSink {
    changes: CanvasChange[];
    preview: CanvasDiffPreviewItem[];
}

const emitChange = (sink: DiffSink, change: CanvasChange) => {
    sink.changes.push(change);
    sink.preview.push(previewForChange(change));
};

const emitEqual = (sink: DiffSink, piece: DiffPiece) => {
    const lines = describePiece(piece);
    // Empty filler blocks (e.g. a trailing paragraph after a list) carry no
    // preview information and would only add blank rows — image-bearing
    // paragraphs are visible content even without text and stay in.
    if (lines.every(line => line.trim() === "") && !containsImage(piece.node)) return;
    sink.preview.push({
        kind: "equal",
        oldLines: [],
        newLines: lines,
        newFragmentJson: [piece.node.toJSON()],
        newFragmentTag: piece.listTag,
        newFragmentStart: piece.listStart
    });
};

const containsImage = (node: PMNode): boolean => {
    let found = false;
    node.descendants(child => {
        if (child.type.name === "image") {
            found = true;
            return false;
        }
        return true;
    });
    return found;
};

const pushPairChange = (
    sink: DiffSink,
    baseline: PMNode,
    removed: DiffPiece[],
    added: DiffPiece[],
    oldStart: number,
    newStart: number,
    nextChangeId: () => string
) => {
    emitChange(sink, blockChange(baseline, removed, added, oldStart, newStart, nextChangeId));
};

/**
 * Diffs the items of a matched list pair. Whole-list changes keep their
 * node-aligned ranges, so reject slices never cross container boundaries.
 */
const diffListPair = (sink: DiffSink, baseline: PMNode, target: PMNode, oldList: DiffPiece, newList: DiffPiece, nextChangeId: () => string) => {
    const oldItems = listItemPieces(oldList.node, oldList.from);
    const newItems = listItemPieces(newList.node, newList.from);
    const ops = diffSequences(oldItems, newItems, (left, right) => left.node.eq(right.node));

    // Too many items to align: review the whole list as one block change.
    if (!ops) {
        pushPairChange(sink, baseline, [oldList], [newList], oldList.from, newList.from, nextChangeId);
        return;
    }

    let opIndex = 0;
    let oldPos = oldList.from + 1;
    let newPos = newList.from + 1;

    while (opIndex < ops.length) {
        const op = ops[opIndex];
        if (op.type === "equal") {
            emitEqual(sink, newItems[op.b]);
            oldPos += oldItems[op.a].node.nodeSize;
            newPos += newItems[op.b].node.nodeSize;
            opIndex++;
            continue;
        }

        const oldRunStart = oldPos;
        const newRunStart = newPos;
        const removed: DiffPiece[] = [];
        const added: DiffPiece[] = [];
        while (opIndex < ops.length && ops[opIndex].type !== "equal") {
            const runOp = ops[opIndex];
            if (runOp.type === "delete") removed.push(oldItems[runOp.a]);
            else if (runOp.type === "insert") added.push(newItems[runOp.b]);
            opIndex++;
        }
        for (const piece of removed) oldPos += piece.node.nodeSize;
        for (const piece of added) newPos += piece.node.nodeSize;

        if (removed.length === 0 || added.length === 0 || removed.length !== added.length) {
            pushPairChange(sink, baseline, removed, added, oldRunStart, newRunStart, nextChangeId);
            continue;
        }

        removed.forEach((oldItem, index) => {
            const newItem = added[index];
            const oldParagraph = simpleItemParagraph(oldItem.node);
            const newParagraph = simpleItemParagraph(newItem.node);
            const inline =
                oldParagraph && newParagraph
                    ? inlineChanges(
                          baseline,
                          target,
                          oldParagraph.textContent,
                          itemTextStart(oldItem),
                          newParagraph.textContent,
                          itemTextStart(newItem),
                          nextChangeId,
                          newItem.prefix,
                          {
                              oldJson: [oldItem.node.toJSON()],
                              newJson: [newItem.node.toJSON()],
                              tag: oldItem.listTag,
                              // Alignment can pair items with different numbers.
                              oldListStart: oldItem.listStart,
                              newListStart: newItem.listStart
                          }
                      )
                    : null;
            if (inline && inline.length > 0) {
                inline.forEach(change => emitChange(sink, change));
            } else if (inline && inline.length === 0) {
                // Whitespace-only edits are auto-approved but still provide
                // useful context alongside other changes in the version diff.
                emitEqual(sink, newItem);
            } else if (inline && oldParagraph && newParagraph && oldParagraph.textContent === newParagraph.textContent && !oldParagraph.eq(newParagraph)) {
                // A formatting-only edit produces no word hunks but the marks
                // changed: one block decision keeps it reviewable and versioned.
                pushPairChange(sink, baseline, [oldItem], [newItem], oldItem.from, newItem.from, nextChangeId);
            } else if (!inline) {
                pushPairChange(sink, baseline, [oldItem], [newItem], oldItem.from, newItem.from, nextChangeId);
            }
        });
    }
};

/**
 * One walk over the block diff producing both consumers: the interactive review
 * changes (positions in the target document) and the ordered static preview
 * (equal blocks interleaved with changes) used by the versions drawer.
 */
export function diffCanvas(baseline: PMNode, target: PMNode): { changes: CanvasChange[]; preview: CanvasDiffPreviewItem[] } {
    const oldPieces = topLevelPieces(baseline);
    const newPieces = topLevelPieces(target);
    const ops = diffSequences(oldPieces, newPieces, (left, right) => left.node.eq(right.node));
    let changeCounter = 1;
    const nextChangeId = () => `change-${changeCounter++}`;
    const sink: DiffSink = { changes: [], preview: [] };

    // Too many blocks to align: expose the whole rewrite as one reviewable change.
    if (!ops) {
        if (!baseline.eq(target)) emitChange(sink, blockChange(baseline, oldPieces, newPieces, 0, 0, nextChangeId));
        return sink;
    }

    let opIndex = 0;
    // Positions are tracked incrementally: baseline and target block sizes only.
    let oldPos = 0;
    let newPos = 0;

    while (opIndex < ops.length) {
        const op = ops[opIndex];
        if (op.type === "equal") {
            emitEqual(sink, newPieces[op.b]);
            oldPos += oldPieces[op.a].node.nodeSize;
            newPos += newPieces[op.b].node.nodeSize;
            opIndex++;
            continue;
        }

        const oldStart = oldPos;
        const newStart = newPos;
        const removed: DiffPiece[] = [];
        const added: DiffPiece[] = [];
        while (opIndex < ops.length && ops[opIndex].type !== "equal") {
            const runOp = ops[opIndex];
            if (runOp.type === "delete") removed.push(oldPieces[runOp.a]);
            else if (runOp.type === "insert") added.push(newPieces[runOp.b]);
            opIndex++;
        }
        for (const piece of removed) oldPos += piece.node.nodeSize;
        for (const piece of added) newPos += piece.node.nodeSize;

        if (removed.length === 0 || added.length === 0 || removed.length !== added.length) {
            // Pure insertion/deletion runs and merge/split runs stay one block change.
            pushPairChange(sink, baseline, removed, added, oldStart, newStart, nextChangeId);
            continue;
        }

        // Equal counts: pair the blocks so each rewritten block is reviewed on its
        // own (and inline-diffable pairs are split into independent phrase hunks).
        removed.forEach((oldPiece, index) => {
            const newPiece = added[index];
            if (sameListShape(oldPiece.node, newPiece.node)) {
                diffListPair(sink, baseline, target, oldPiece, newPiece, nextChangeId);
                return;
            }
            const oldTextblock = simpleTextblock(oldPiece.node);
            const newTextblock = simpleTextblock(newPiece.node);
            const inline =
                oldTextblock &&
                newTextblock &&
                oldTextblock.type.name === newTextblock.type.name &&
                JSON.stringify(oldTextblock.attrs) === JSON.stringify(newTextblock.attrs)
                    ? inlineChanges(
                          baseline,
                          target,
                          oldTextblock.textContent,
                          blockTextStart(oldPiece),
                          newTextblock.textContent,
                          blockTextStart(newPiece),
                          nextChangeId,
                          undefined,
                          { oldJson: oldTextblock.content.toJSON(), newJson: newTextblock.content.toJSON() }
                      )
                    : null;
            if (inline && inline.length > 0) {
                inline.forEach(change => emitChange(sink, change));
            } else if (inline && inline.length === 0) {
                emitEqual(sink, newPiece);
            } else if (inline && oldTextblock && newTextblock && oldTextblock.textContent === newTextblock.textContent && !oldTextblock.eq(newTextblock)) {
                // A formatting-only edit produces no word hunks but the marks
                // changed: one block decision keeps it reviewable and versioned.
                pushPairChange(sink, baseline, [oldPiece], [newPiece], oldPiece.from, newPiece.from, nextChangeId);
            } else if (!inline) {
                pushPairChange(sink, baseline, [oldPiece], [newPiece], oldPiece.from, newPiece.from, nextChangeId);
            }
        });
    }

    return sink;
}

export const computeCanvasChanges = (baseline: PMNode, target: PMNode): CanvasChange[] => diffCanvas(baseline, target).changes;

/**
 * Reject-All application order: descending start positions reverse afterwards
 * so multiple insertions sharing one anchor land in their original document
 * order, and among changes sharing a start the nonempty replacement runs
 * first (a later insertion at the anchor would land inside it).
 */
export const rejectAllOrder = (changes: CanvasChange[]): CanvasChange[] =>
    [...changes].reverse().sort((left, right) => right.from - left.from || Number(left.from === left.to) - Number(right.from === right.to));

/**
 * Ordered static preview (versions drawer); identical grouping to the review.
 * Consecutive inline changes from the same paragraph/paragraph item coalesce
 * into one entry with all word ranges, so the context does not repeat per hunk.
 */
export const describeCanvasDiff = (baseline: PMNode, target: PMNode): CanvasDiffPreviewItem[] => coalesceInlinePreview(diffCanvas(baseline, target).preview);

const coalesceInlinePreview = (preview: CanvasDiffPreviewItem[]): CanvasDiffPreviewItem[] => {
    const merged: CanvasDiffPreviewItem[] = [];
    for (const item of preview) {
        const last = merged[merged.length - 1];
        const coalesceable =
            last &&
            item.newContextText !== undefined &&
            last.newContextText === item.newContextText &&
            last.oldContextText === item.oldContextText &&
            last.newFragmentJson === item.newFragmentJson &&
            last.oldFragmentJson === item.oldFragmentJson;
        if (coalesceable) {
            last.oldContextRanges!.push(...(item.oldContextRanges ?? []));
            last.newContextRanges!.push(...(item.newContextRanges ?? []));
            last.deletions!.push(...(item.deletions ?? []));
            last.kind =
                last.oldContextRanges!.length > 0 && last.newContextRanges!.length > 0 ? "replace" : last.oldContextRanges!.length > 0 ? "delete" : "insert";
            continue;
        }
        merged.push({ ...item });
    }
    return merged;
};
