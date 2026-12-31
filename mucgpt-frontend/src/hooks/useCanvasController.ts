import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Content, Editor } from "@tiptap/core";
import { useEditor } from "@tiptap/react";
import { AddMarkStep, RemoveMarkStep } from "@tiptap/pm/transform";
import { DOMParser as ProseMirrorDOMParser, Slice, type Mark, type Node as PMNode, type Schema } from "@tiptap/pm/model";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import { DecorationSet } from "@tiptap/pm/view";
import { useTranslation } from "react-i18next";

import type { CanvasState } from "../api/models";
import { useConfigContext } from "../context/ConfigContext";
import { useCanvasLimits } from "../components/Canvas/canvasLimits";
import { loadCanvasRevisions, loadCanvasState, parseCanvasRevisions, type CanvasRevision, type CanvasRevisions } from "../service/canvasStorage";
import type { CanvasStreamEvent } from "../utils/canvasStream";
import { CANVAS_PERSISTENCE_RESET, persistentCaret, persistentSelection } from "../components/Canvas/canvasSelectionPersistence";
import { clearCanvasDraft, loadCanvasDraft, saveCanvasDraft } from "../components/Canvas/canvasDraft";
import { canvasExtensions } from "../components/Canvas/canvasExtensions";
import { flattenPastedLinks, imagePasteMarkdown } from "../components/Canvas/canvasLinkNeutralization";
import { interceptLinkClicks, prepareCanvasMarkdown, withPolicyLinkMarks } from "../components/Canvas/canvasLinkPolicy";
import { effectiveAllowedTags, sanitizeCanvasMarkdown } from "../utils/canvasHtmlWhitelist";
import { exceedsCanvasEditorLimit } from "../components/Canvas/canvasTextLimit";
import { computeCanvasChanges, rejectAllOrder, type CanvasChange } from "../components/Canvas/canvasDiff";
import {
    buildReviewDecorations,
    CANVAS_REVIEW_META,
    filterReviewDecorations,
    insertionHoverClass,
    type CanvasReviewLabels
} from "../components/Canvas/canvasDiffReview";

/**
 * Interface between the canvas UI and the chat page.
 * Consumed by the chat page wiring.
 */
/** Opaque, request-scoped handle for a pre-chat canvas capture. */
export type PreChatDraftCapture = object;

interface PreChatDraftCaptureData {
    markdown: string;
    preChatSession: number;
    adoptedConversationId?: string;
}

export interface CanvasController {
    isOpen: boolean;
    setIsOpen(open: boolean): void;
    /** Captures the current editor content for the failed-request draft
     * recovery. The page calls it synchronously when a fresh conversation's
     * first request starts, before any await in between can replace the
     * editor with another chat's content. */
    capturePreChatDraft(): PreChatDraftCapture;
    /** Flags the next fresh-conversation id assignment as an adoption of the
     * captured pre-chat content: the switch effect then keeps the content
     * instead of running the conversation switch. Called by the page right
     * before it assigns the id, and only when the user has not left the
     * pre-chat state while the request started. */
    beginAdoption(capture?: PreChatDraftCapture): void;
    /** Stores this request's captured content as the pre-chat canvas draft
     * (localStorage), falling back to the current editor content when nothing
     * was captured; used when a fresh conversation's first turn fails. A
     * stored draft saved after the capture is newer and is kept.
     * Without a content-limit guard: this is the recovery channel for content
     * the server persist refuses, so it must keep oversized documents too. */
    snapshotPreChatDraft(capture?: PreChatDraftCapture): void;
    /** True while the agent is writing */
    isLocked: boolean;
    unlock(): void;
    getMarkdown(): string;
    getSelectionMarkdown(): string | null;
    /** Full replace; clears selection */
    setMarkdown(md: string): void;
    /** Null only when no canvas content exists; sent open or closed */
    toCanvasState(): CanvasState | null;
    /** APPEND → live insert; UPDATE → replace doc */
    applyStreamEvent(ev: CanvasStreamEvent): void;
    /** At RUN_STARTED: resets the stream revision guard and locks the editor.
     * Must run for every run — even with the canvas closed, its content is sent
     * with the request and the agent may write (the first canvas event
     * auto-opens the view). */
    beginRun(): void;
    /** Debounced; used for autosave */
    subscribe(cb: (markdown: string) => void): () => void;
    /** PM-JSON snapshot into the revision rings; `doc` overrides the live document. */
    snapshot(source: CanvasRevision["source"], doc?: PMNode): void;
    listRevisions(): CanvasRevisions;
    /** Applies the revision and opens a review against the pre-restore document.
     * Rejecting the review (individually or all) restores the pre-restore text. */
    restore(revision: number): void;
    /** Pending agent/restore changes shown as accept/reject markup; 0 = none. */
    pendingChangeCount: number;
    /** Accepts the change (keeps the new text; only the review markup is removed). */
    acceptChange(changeId: string): void;
    /** Rejects the change (restores the baseline text for that region). */
    rejectChange(changeId: string): void;
    acceptAllChanges(): void;
    /** Reverts only the pending reviewed ranges; already accepted changes and
     * unrelated user edits stay. */
    rejectAllChanges(): void;
    /** First content-bearing canvas event of a run: settles any pending review
     * and stores the pre-turn baseline. Events without content (and runs that
     * never touch the canvas) leave the review untouched. */
    beginAgentCanvasWrite(): void;
    /** Run end after canvas activity: turns the diff against the baseline into review markup. */
    finishAgentCanvasWrite(): void;
}

export interface CanvasControllerInstance extends CanvasController {
    editor: Editor | null;
    revisions: CanvasRevisions;
}

const AUTO_RING_CAP = 25;
const MANUAL_RING_CAP = 5;
const AUTOSAVE_DEBOUNCE_MS = 1000;
/** Live-inserted APPEND deltas are deliberately excluded from undo history; the final UPDATE lands as the single undoable agent transaction. */
const NO_HISTORY_META = "addToHistory";

/** Fired when the editor filtered a rejection (e.g. the size limit): the review
 * stays pending and the canvas panel surfaces a retry hint to the user. */
export const CANVAS_REJECT_BLOCKED_EVENT = "mucgpt-canvas-reject-blocked";

interface MarkdownEditorStorage {
    serializer: { serialize(node: PMNode): string };
    parser: { parse(markdown: string): string };
}

export const markdownStorage = (editor: Editor): MarkdownEditorStorage =>
    (editor.storage as unknown as Record<string, unknown>).markdown as MarkdownEditorStorage;

const pushCapped = (ring: CanvasRevision[], revision: CanvasRevision, cap: number): CanvasRevision[] => [...ring, revision].slice(-cap);

/**
 * Auto-ring append with adjacency deduplication: a new entry whose content
 * equals the newest ring entry merges into it instead of storing twice —
 * and when the arriving entry is an agent baseline, the label of the existing
 * entry switches to "state before an agent change": the same document now
 * occupies both roles. The cleared marker keeps its label: it alone tells the
 * load path that the empty content was an intentional clear.
 */
const pushAutoDeduped = (ring: CanvasRevision[], schema: Schema | undefined, revision: CanvasRevision): CanvasRevision[] => {
    const newest = ring[ring.length - 1];
    if (newest && schema) {
        let identical: boolean;
        try {
            identical = schema.nodeFromJSON(newest.doc_json).eq(schema.nodeFromJSON(revision.doc_json));
        } catch {
            identical = false;
        }
        if (identical) {
            if (revision.source === "agent" && (newest.source === "agent_result" || newest.source === "autosave" || newest.source === "restore")) {
                return [...ring.slice(0, -1), { ...newest, source: "agent" }];
            }
            // A restore checkpoint carrying identical content keeps its "before
            // the restore" claim despite the deduplication — against the result
            // of the last agent turn as well as against a backup.
            if (revision.source === "restore_before" && (newest.source === "agent_result" || newest.source === "autosave" || newest.source === "restore")) {
                return [...ring.slice(0, -1), { ...newest, source: "restore_before" }];
            }
            return ring;
        }
    }
    return pushAutoCapped(ring, revision, AUTO_RING_CAP);
};

/**
 * Pushing a pre-clear rollback checkpoint into a full auto ring evicts the
 * oldest autosave entry first, so frequent clear/save cycles cannot push out
 * agent versions; plain FIFO applies only when no backups exist.
 */
const pushAutoCapped = (ring: CanvasRevision[], revision: CanvasRevision, cap: number): CanvasRevision[] => {
    if (ring.length < cap) return [...ring, revision];
    if (revision.source === "autosave") {
        const oldestBackup = ring.findIndex(entry => entry.source === "autosave");
        if (oldestBackup !== -1) {
            const next = [...ring];
            next.splice(oldestBackup, 1);
            return [...next, revision];
        }
    }
    return [...ring.slice(1), revision];
};

const emptyRevisions = (): CanvasRevisions => ({ auto: [], manual: [] });

/** No content at all (textless nodes like images count as content):
 * the agent's first content write is auto-approved. */
const isBlankCanvas = (doc: PMNode): boolean =>
    doc.content.content.every(node => {
        if (node.type.name !== "paragraph") return false;
        let blank = true;
        node.forEach(child => {
            if (!child.isText || child.text?.trim()) blank = false;
        });
        return blank;
    });

interface CanvasReviewSession {
    /** Pending changes; ranges are kept in sync with the live document. */
    changes: CanvasChange[];
    /** Last document these ranges were mapped against, for editor recreation. */
    docJson: Record<string, unknown>;
}

/**
 * Selection starting inside a table: the cut document's first row is a partial
 * body row, which the GFM serializer rejects (it would collapse to "[table]"),
 * so quote coordinates plus the verbatim cell text instead; the backend can
 * still locate the passage via the "referenced text". The annotation is not a
 * document substring.
 * Row 1 is the header row; the canvas schema allows no colspans, so the cell
 * index is the column index. The highlighted text may be a partial cell, hence
 * "referenced text" rather than "cell content".
 */
export const tableSelectionMarkdownAt = (doc: PMNode, from: number, to: number): string | null => {
    const $from = doc.resolve(from);
    const $to = doc.resolve(to);
    let tableDepth = 0;
    for (let d = $from.depth; d > 0; d--) {
        if ($from.node(d).type.name === "table") {
            tableDepth = d;
            break;
        }
    }
    if (!tableDepth || $from.pos <= $from.start(tableDepth)) return null;

    const startRow = $from.index(tableDepth) + 1;
    const startCol = $from.index(tableDepth + 1) + 1;
    const sameTable = $to.depth > tableDepth && $to.node(tableDepth) === $from.node(tableDepth);
    const endRow = sameTable ? $to.index(tableDepth) + 1 : startRow;
    const endCol = sameTable ? $to.index(tableDepth + 1) + 1 : startCol;

    const table = $from.node(tableDepth);
    const range = (word: string, start: number, end: number) => (end > start ? `${word}s ${start}-${end}` : `${word} ${start}`);
    const headerCell = startRow > 1 ? table.child(0)?.child(startCol - 1) : null;
    const col = headerCell?.type.name === "tableHeader" && headerCell.textContent.trim() ? `col "${headerCell.textContent.trim()}"` : `col ${startCol}`;

    const text = doc.textBetween(from, to, " ", " ");
    return `[table, ${range("row", startRow, endRow)}, ${endCol > startCol ? range("col", startCol, endCol) : col}, referenced text: "${text}"]`;
};

/**
 * Invisible separator chars that pin ProseMirror positions: one inserted at
 * a position into a throwaway doc copy yields the exact markdown offset via
 * indexOf in the serialization. Rare in user content; checked before use.
 */
const OFFSET_SENTINELS = ["\u2063", "\u2062", "\u2064"] as const;

type OffsetBoundary = { pos: number; sentinel: string; marks: readonly Mark[] };

/**
 * Marks continuing across the boundary at `pos` (intersection of both sides).
 * A sentinel carries them, so it lands inside covered mark runs and skips
 * operators opening/closing at the boundary. Block prefixes are handled by the
 * line-start slide in selectionMarkdownOffsets.
 */
const continuationMarks = (doc: PMNode, pos: number): readonly Mark[] => {
    const $pos = doc.resolve(pos);
    const parent = $pos.parent;
    if (!parent.type.isTextblock || !parent.type.inlineContent) return [];
    const offset = $pos.parentOffset;
    const before = offset > 0 ? $pos.nodeBefore : null;
    const after = offset < parent.content.size ? $pos.nodeAfter : null;
    const marksBefore = before?.isInline ? before.marks : [];
    const marksAfter = after?.isInline ? after.marks : [];
    return marksBefore.filter(mark => marksAfter.some(other => other.eq(mark)));
};

/**
 * Serializes `doc` with one sentinel per boundary (larger position first, so
 * earlier insertions never shift later ones).
 */
const serializeWithSentinels = (editor: Editor, boundaries: OffsetBoundary[]): string | null => {
    const storage = markdownStorage(editor);
    if (!storage) return null;
    const doc = editor.state.doc;
    for (const { pos } of boundaries) {
        try {
            const $pos = doc.resolve(pos);
            if (!$pos.parent.type.isTextblock || $pos.parentOffset > $pos.parent.content.size) return null;
        } catch {
            return null;
        }
    }
    const state = EditorState.create({ doc, schema: editor.state.schema });
    const tr = state.tr;
    for (const { pos, sentinel, marks } of [...boundaries].sort((left, right) => right.pos - left.pos)) {
        tr.insert(pos, editor.state.schema.text(sentinel, [...marks]));
    }
    return storage.serializer.serialize(state.apply(tr).doc);
};

/**
 * Markdown offset of the character at a ProseMirror position (sentinel
 * method, with a serialized-prefix fallback when the throwaway serialization
 * diverges). Null when the serializer is unavailable.
 */
const markdownOffsetAt = (editor: Editor, pos: number): number | null => {
    const full = markdownStorage(editor)?.serializer.serialize(editor.state.doc);
    if (full === undefined) return null;
    const sentinel = OFFSET_SENTINELS.find(candidate => !full.includes(candidate));
    if (sentinel === undefined) return null;
    const marked = serializeWithSentinels(editor, [{ pos, sentinel, marks: continuationMarks(editor.state.doc, pos) }]);
    if (marked === null) {
        // Boundaries outside a textblock: fall back to the serialized prefix.
        const { doc } = editor.state;
        const prefix = markdownStorage(editor)?.serializer.serialize(doc.cut(0, pos));
        return prefix === undefined ? null : prefix.replace(/\n$/, "").length;
    }
    if (marked.replace(sentinel, "") !== full) {
        // The serializer rendered the sentinel doc differently (e.g. it lost
        // a line-start escape): its indices cannot slice `full`.
        return null;
    }
    const index = marked.indexOf(sentinel);
    return index < 0 ? null : index;
};

/**
 * Markdown offset of a ProseMirror position. Callers align selection-anchored
 * offsets with the selection slice via selectionStartOffset.
 */
export const caretMarkdownOffset = (editor: Editor | null, pos: number): number | null => {
    if (!editor) return null;
    const { doc } = editor.state;
    if (pos >= doc.content.size) {
        return markdownStorage(editor)?.serializer.serialize(doc).length ?? null;
    }
    return markdownOffsetAt(editor, pos);
};

/**
 * Markdown offsets of a non-empty selection: markdown.slice(startOffset,
 * endOffset) is the exact covered substring. Operators ("- ", "# ", "**")
 * belong to it only when the selection covers their boundary side; the line
 * start slide for block starts is the caller's job.
 */
const selectionMarkdownOffsets = (editor: Editor, from: number, to: number, full: string): { startOffset: number; endOffset: number } | null => {
    const usable = OFFSET_SENTINELS.filter(candidate => !full.includes(candidate));
    if (usable.length < 2) return null;
    const doc = editor.state.doc;
    const serialized = serializeWithSentinels(editor, [
        { pos: from, sentinel: usable[0], marks: continuationMarks(doc, from) },
        { pos: to, sentinel: usable[1], marks: continuationMarks(doc, to) }
    ]);
    if (serialized === null) return null;
    const fromIndex = serialized.indexOf(usable[0]);
    // The to-sentinel sits one char past its offset: the from-sentinel lands first.
    const toIndex = serialized.indexOf(usable[1]) - 1;
    if (fromIndex < 0 || toIndex < 0 || fromIndex > toIndex) return null;
    if (serialized.replace(usable[0], "").replace(usable[1], "") !== full) {
        // The serializer rendered the sentinel doc differently (e.g. it lost
        // a line-start escape): its indices cannot slice `full`.
        return null;
    }
    return { startOffset: fromIndex, endOffset: toIndex };
};

/** Markdown index of the line start containing `offset` (0-safe for offset 0). */
const lineStart = (markdown: string, offset: number): number => markdown.lastIndexOf("\n", Math.max(offset - 1, 0)) + 1;

/**
 * Markdown offset aligned with the selection slice: a block content start
 * slides to the line start (the slice includes the block prefix there). Used
 * by both the selection serializer and the cursor so they cannot drift apart.
 */
const selectionStartOffset = (markdown: string, editor: Editor, anchor: number, offset: number): number =>
    editor.state.doc.resolve(anchor).parentOffset === 0 ? lineStart(markdown, offset) : offset;

/**
 * UTF-16 string index converted to a code-point offset: the backend indexes
 * the JSON-decoded markdown by code points (Python strings), while every
 * frontend offset here is a UTF-16 unit. Astral characters (emoji) shift the
 * two by one per occurrence before the position.
 */
const codePointOffset = (markdown: string, utf16Offset: number): number => [...markdown.slice(0, utf16Offset)].length;

export function useCanvasController(conversationId: string | undefined, serverConversationId?: string): CanvasControllerInstance {
    // Assistant chats keep a prefixed local id for their chat history but talk
    // to the canvas endpoints with the plain backend conversation id.
    const serverId = serverConversationId ?? conversationId;
    const limits = useCanvasLimits();
    const { canvas_allowed_html_tags: allowedHtmlTags, allowed_link_domains: allowedDomains } = useConfigContext();
    // Pre-parse transformation of every markdown entering the editor: links
    // become plain "description (url)" text whose URL part carries the policy
    // link mark (allowlist: full URL, otherwise sanitized), images become
    // approval-gated nodes, and tags outside the deployment allowlist become
    // literal text (config may only restrict; tags unknown to this release
    // are ignored).
    const allowedTags = effectiveAllowedTags(allowedHtmlTags);
    // Stable identity on purpose: the conversation-switch effect and the stream
    // callbacks must not be torn down/re-run when the config loads.
    const allowedTagsRef = useRef(allowedTags);
    allowedTagsRef.current = allowedTags;
    const allowedDomainsRef = useRef(allowedDomains);
    allowedDomainsRef.current = allowedDomains;
    const sanitize = useCallback(
        (md: string): string => sanitizeCanvasMarkdown(prepareCanvasMarkdown(md, allowedDomainsRef.current), allowedTagsRef.current),
        []
    );
    const editor = useEditor(
        {
            extensions: canvasExtensions({ exportLimitChars: limits.editorLimitChars, warnChars: limits.warnChars }, () => allowedDomainsRef.current),
            content: "",
            editorProps: {
                transformPastedHTML: html => flattenPastedLinks(html, allowedDomainsRef.current),
                handleDOMEvents: {
                    click: (_view, event) => interceptLinkClicks(event, allowedDomainsRef.current),
                    auxclick: (_view, event) => interceptLinkClicks(event, allowedDomainsRef.current)
                },
                handlePaste: (view, event) => {
                    const text = event.clipboardData?.getData("text/plain") ?? "";
                    const from = view.state.selection.$from;
                    // Inside a code block or code span the paste stays literal
                    // text: the markdown parser must not turn it into a node.
                    if (from.parent.type.name === "codeBlock" || from.marks().some(mark => mark.type.name === "code")) return false;
                    const markdown = imagePasteMarkdown(text, allowedDomainsRef.current);
                    if (markdown === null) return false;
                    event.preventDefault();
                    editorRef.current?.chain().focus().insertContentAt(view.state.selection, sanitize(markdown)).run();
                    return true;
                }
            }
        },
        // Recreate when the backend limits arrive so the plugin uses the
        // configured values instead of the fallback defaults.
        [limits.editorLimitChars, limits.warnChars]
    );
    const editorRef = useRef<Editor | null>(editor);
    editorRef.current = editor;

    const [isOpen, setIsOpenState] = useState(false);
    const [isLocked, setIsLocked] = useState(false);
    const isLockedRef = useRef(false);
    const editorLimitRef = useRef(limits.editorLimitChars);
    editorLimitRef.current = limits.editorLimitChars;
    const [revisions, setRevisions] = useState<CanvasRevisions>(emptyRevisions);

    const nextRevisionRef = useRef(1);
    const lastStreamRevisionRef = useRef(-1);
    // Tracks the conversation the switch effect last ran with; starts as a sentinel
    // (not undefined) so the initial mount load isn't mistaken for an id assignment.
    const prevConversationIdRef = useRef<string | undefined | "uninitialized">("uninitialized");
    // Set by beginAdoption: the next undefined→id assignment is a fresh
    // conversation adopting this request's captured pre-chat content, not a
    // switch.
    const adoptingCaptureRef = useRef<PreChatDraftCapture | undefined>(undefined);
    // Captures belong to individual fresh-chat requests. A request can outlive
    // a chat switch and another fresh-chat attempt, so one shared capture slot
    // would let the older request recover the newer request's content.
    const preChatSessionRef = useRef(0);
    const preChatDraftCapturesRef = useRef(new WeakMap<PreChatDraftCapture, PreChatDraftCaptureData>());
    // Mirrors isOpen for the switch effect, which must not depend on the state value
    // (adding it to the deps would re-run the whole switch on every open/close toggle).
    const isOpenRef = useRef(false);
    const subscribersRef = useRef(new Set<(markdown: string) => void>());
    const notifyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    // Markdown captured when the debounced notification was scheduled; typical
    // cleanups (unmount) can run after the editor was destroyed, so the flush
    // must not rely on reading the editor again.
    const pendingNotifyRef = useRef<string | null>(null);
    // Last nonempty document, captured with each editor update; feeds the
    // pre-clear rollback checkpoints (snapshot("autosave")).
    const lastNonEmptyDocRef = useRef<Record<string, unknown> | null>(null);
    // Latest editor document including empty content; the editor recreation
    // restore must respect an intentional clear and reapply emptiness, so it
    // cannot reuse the nonempty checkpoint.
    const lastCurrentDocRef = useRef<Record<string, unknown> | null>(null);
    const revisionsRef = useRef(revisions);
    revisionsRef.current = revisions;

    // Canvas review (agent changes shown as accept/reject markup). The document
    // itself stays semantic — approvals are the default, so the new text is what
    // the agent sees and what snapshots store even before a change is accepted.
    const { t } = useTranslation();
    const [pendingChangeCount, setPendingChangeCount] = useState(0);
    const reviewRef = useRef<CanvasReviewSession | null>(null);
    const agentBaselineRef = useRef<PMNode | null>(null);
    // JSON copy of the agent baseline: editor recreation (configured limits)
    // rebuilds the editor, so a PMNode baseline must be rehydratable for the
    // new instance.
    const baselineJsonRef = useRef<Record<string, unknown> | null>(null);
    const processingReviewRef = useRef(false);
    const rejectingChangeRef = useRef<string | null>(null);
    const suppressReviewMappingRef = useRef(false);
    const reviewLabelsRef = useRef<CanvasReviewLabels>({
        addedText: "",
        removedText: "",
        acceptNew: "",
        keepOld: "",
        removeOld: "",
        removeNew: ""
    });
    reviewLabelsRef.current = {
        addedText: t("canvas.review.added_text"),
        removedText: t("canvas.review.removed_text"),
        acceptNew: t("canvas.review.accept_new"),
        keepOld: t("canvas.review.keep_old"),
        removeOld: t("canvas.review.remove_old"),
        removeNew: t("canvas.review.remove_new")
    };

    const getMarkdown = useCallback((): string => {
        const current = editorRef.current;
        if (!current) return "";
        // The editor can be mid-recreation (limits load, conversation switch) and
        // temporarily lack its markdown storage — degrade to empty instead of
        // crashing the chat page render.
        return markdownStorage(current)?.serializer.serialize(current.state.doc) ?? "";
    }, []);

    const hasCanvasContent = useCallback(() => {
        const current = editorRef.current;
        // Tiptap can expose a destroyed editor briefly while recreating it.
        // destroy() clears the schema, so treat that lifecycle state as empty.
        if (!current || current.isDestroyed || !current.schema) return false;
        // The empty-document comparison also sees textless nodes (horizontal rule,
        // empty code block, table with only empty cells) that textContent misses,
        // without touching the Markdown serializer (not available on every
        // editor instance — see the conversation-switch callers below).
        return !current.state.doc.eq(current.schema.topNodeType.createAndFill()!);
    }, []);

    const notifySubscribers = useCallback(() => {
        if (notifyTimerRef.current) clearTimeout(notifyTimerRef.current);
        pendingNotifyRef.current = getMarkdown();
        // Captures at edit time: a clear arriving before the debounced
        // delivery would otherwise replace the nonempty backup capture with
        // the delivered "" — and snapshots do not read the editor at all, so
        // the captures must be maintained here.
        const current = editorRef.current;
        if (current && !current.isDestroyed) {
            lastCurrentDocRef.current = current.getJSON();
            if (pendingNotifyRef.current.trim()) lastNonEmptyDocRef.current = lastCurrentDocRef.current;
        }
        notifyTimerRef.current = setTimeout(() => {
            notifyTimerRef.current = null;
            const markdown = pendingNotifyRef.current;
            pendingNotifyRef.current = null;
            if (markdown !== null) subscribersRef.current.forEach(cb => cb(markdown));
        }, AUTOSAVE_DEBOUNCE_MS);
    }, [getMarkdown]);

    // Delivers the captured markdown of a pending debounced notification
    // synchronously; a no-op when nothing is pending.
    const flushPendingNotify = useCallback(() => {
        if (notifyTimerRef.current === null) return;
        clearTimeout(notifyTimerRef.current);
        notifyTimerRef.current = null;
        const markdown = pendingNotifyRef.current;
        pendingNotifyRef.current = null;
        if (markdown !== null) subscribersRef.current.forEach(cb => cb(markdown));
    }, []);

    // Drops a pending debounced notification without delivering it. Used for
    // the conversation switch's editor clear: that "" is not a user edit and
    // must not be captured as one.
    const clearPendingNotify = useCallback(() => {
        if (notifyTimerRef.current !== null) {
            clearTimeout(notifyTimerRef.current);
            notifyTimerRef.current = null;
        }
        pendingNotifyRef.current = null;
    }, []);

    useEffect(() => {
        if (!editor) return;
        editor.on("update", notifySubscribers);
        return () => {
            editor.off("update", notifySubscribers);
        };
    }, [editor, notifySubscribers]);

    // No conversation: the canvas is an unpersisted pre-chat draft. Seeds the
    // stored draft into an empty editor and opens it; shared by the switch
    // effect and the recreation retry below.
    const seedPreChatDraft = useCallback(() => {
        const current = editorRef.current;
        if (!current || current.isDestroyed || hasCanvasContent()) return;
        const draft = loadCanvasDraft();
        if (!draft?.trim()) return;
        current.commands.setContent(sanitize(draft));
        current.view.dispatch(current.state.tr.setMeta(CANVAS_PERSISTENCE_RESET, true));
        // The seed is not a user edit: keep its notification (which would
        // only rewrite the identical draft) out of the edit stream.
        clearPendingNotify();
        setIsOpen(true);
    }, [sanitize, hasCanvasContent, clearPendingNotify]);

    // A replaced editor at mount (the throwaway 1 ms useEditor instance, the
    // limits config) starts empty and outlives the switch's single seed run:
    // without a retry the canvas stays closed and a later empty open clears
    // the draft. Retry while nothing was ever captured and no conversation
    // exists; once captured, the recreation restore below re-applies it.
    useEffect(() => {
        if (conversationId) return;
        if (!editor || editor.isDestroyed) return;
        if (lastCurrentDocRef.current !== null) return;
        seedPreChatDraft();
    }, [conversationId, editor, seedPreChatDraft]);

    // Editor recreation (e.g. the limits config arriving) starts empty and the
    // conversation-switch effect does not re-run for it. Reapply the latest
    // document — including an intentional clear — so a recreated empty editor
    // cannot be mistaken for a user clear (which would wipe the stored copy)
    // and cannot resurrect cleared content.
    useEffect(() => {
        if (!editor || editor.isDestroyed || hasCanvasContent()) return;
        const docJson = lastCurrentDocRef.current;
        if (docJson === null) return;
        editor.commands.setContent(docJson as Content);
        editor.view.dispatch(editor.state.tr.setMeta(CANVAS_PERSISTENCE_RESET, true));
    }, [editor, hasCanvasContent]);

    // Conversation switch: reset run-scoped state, clear the editor and reopen only
    // when the conversation's stored canvas has content — the open state is derived
    // from content, so new (empty) chats always start closed.
    useEffect(() => {
        const previous = prevConversationIdRef.current;
        prevConversationIdRef.current = conversationId;
        // Any conversation switch ends the current pre-chat session. Captures
        // from it must not adopt or recover their stale canvas after this point.
        if (previous !== "uninitialized" && previous !== conversationId) {
            preChatSessionRef.current += 1;
        }
        // The flag announced by beginAdoption is consumed by the id
        // assignment of the fresh conversation adopting the captured pre-chat
        // content (its first request already carried it): keep everything;
        // later autosaves persist it and the pre-chat draft becomes obsolete.
        // Any other id assignment is a genuine conversation switch whose
        // target canvas must load, and the flag is disarmed so a rendered
        // adoption can never hijack a later chat selection — the request may
        // have raced a switch to another chat during placeholder creation,
        // making its assignment defined→defined.
        const adoptingCapture = adoptingCaptureRef.current;
        const announcedAdoption = previous === undefined && conversationId !== undefined && adoptingCapture !== undefined;
        adoptingCaptureRef.current = undefined;
        if (announcedAdoption) {
            const captured = preChatDraftCapturesRef.current.get(adoptingCapture!);
            if (captured) captured.adoptedConversationId = conversationId;
            const stored = loadCanvasDraft();
            // A distinct stored value was saved after the capture (by this tab
            // or another tab). It belongs to a later pre-chat draft and must
            // survive this request's adoption.
            if (stored === null || stored === captured?.markdown) clearCanvasDraft();
            // A canvas explicitly closed before the send stays closed.
            return;
        }
        // Switching away — including to persisted chats — keeps the draft
        // stored: only new chats display it, and the next new chat restores
        // it. The defined→undefined reset (deliberate new chat, aborted first
        // turn) does not clear either: an aborted first turn re-arms the
        // draft just before the reset, and a deliberate new chat lets the
        // surviving draft resurface.

        lastStreamRevisionRef.current = -1;
        nextRevisionRef.current = 1;
        isLockedRef.current = false;
        setIsLocked(false);
        setIsOpen(false);
        setRevisions(emptyRevisions());
        // Review state is conversation-scoped and ephemeral: switching drops it
        // (approval default keeps the new text), and stale markup must not map
        // onto another document.
        reviewRef.current = null;
        agentBaselineRef.current = null;
        baselineJsonRef.current = null;
        setPendingChangeCount(0);
        const reviewEditor = editorRef.current;
        if (reviewEditor && !reviewEditor.isDestroyed) {
            reviewEditor.view.dispatch(reviewEditor.state.tr.setMeta(CANVAS_REVIEW_META, DecorationSet.empty).setMeta(NO_HISTORY_META, false));
        }
        lastNonEmptyDocRef.current = null;
        lastCurrentDocRef.current = null;
        // Deliver the outgoing conversation's pending edit before the editor is
        // cleared; clearPendingNotify would otherwise capture "" and the
        // notification would carry empty content (or drop the edit, depending
        // on cleanup ordering).
        flushPendingNotify();
        const current = editorRef.current;
        if (current && hasCanvasContent()) {
            current.commands.setContent("");
            // A stale caret/selection must not leak into another conversation's document.
            current.view.dispatch(current.state.tr.setMeta(CANVAS_PERSISTENCE_RESET, true));
        }
        // The setContent above triggered an editor update whose "" capture is
        // the switch's doing, not a user edit.
        clearPendingNotify();
        let cancelled = false;
        if (conversationId) {
            const loadedServerId = serverConversationId ?? conversationId;
            void (async () => {
                try {
                    const storedRings = await loadCanvasRevisions(loadedServerId);
                    if (cancelled) return;
                    let rings = emptyRevisions();
                    if (storedRings !== null) {
                        rings = parseCanvasRevisions(storedRings);
                        // Keep the monotonic revision counter ahead of the loaded rings so
                        // new snapshots never collide with stored revision numbers.
                        const maxRevision = Math.max(0, ...rings.auto.map(entry => entry.revision), ...rings.manual.map(entry => entry.revision));
                        nextRevisionRef.current = maxRevision + 1;
                        setRevisions(rings);
                    }
                    const stored = await loadCanvasState(loadedServerId);
                    const editor = editorRef.current;
                    if (cancelled || !editor || stored === null) return;
                    if (!stored.trim()) {
                        const latestRevision = [...rings.auto, ...rings.manual].sort((left, right) => right.revision - left.revision)[0];
                        if (latestRevision) {
                            editor.commands.setContent(withPolicyLinkMarks(latestRevision.doc_json, allowedDomainsRef.current) as Content);
                            editor.view.dispatch(editor.state.tr.setMeta(CANVAS_PERSISTENCE_RESET, true));
                            setIsOpen(true);
                        }
                        return;
                    }
                    editor.commands.setContent(sanitize(stored));
                    editor.view.dispatch(editor.state.tr.setMeta(CANVAS_PERSISTENCE_RESET, true));
                    setIsOpen(true);
                } catch (error) {
                    console.error("Loading canvas failed:", error);
                }
            })();
        } else {
            // No conversation: the canvas is an unpersisted pre-chat draft
            // (surviving from a deliberate new chat or re-armed after an
            // aborted first turn).
            seedPreChatDraft();
        }
        return () => {
            cancelled = true;
        };
    }, [conversationId, hasCanvasContent, serverId, flushPendingNotify, clearPendingNotify, seedPreChatDraft]);

    const setIsOpen = useCallback((open: boolean) => {
        isOpenRef.current = open;
        setIsOpenState(open);
    }, []);

    // See the interface docs: capture happens at request start, arming at the
    // id assignment; both are page-driven and must be kept in that order.
    const capturePreChatDraft = useCallback(() => {
        const capture = {};
        preChatDraftCapturesRef.current.set(capture, { markdown: getMarkdown(), preChatSession: preChatSessionRef.current });
        return capture;
    }, [getMarkdown]);

    const beginAdoption = useCallback((capture?: PreChatDraftCapture) => {
        const captured = capture ? preChatDraftCapturesRef.current.get(capture) : undefined;
        if (!captured || captured.preChatSession !== preChatSessionRef.current) return;
        adoptingCaptureRef.current = capture;
    }, []);

    const snapshotPreChatDraft = useCallback(
        (capture?: PreChatDraftCapture) => {
            const captured = capture ? preChatDraftCapturesRef.current.get(capture) : undefined;
            if (captured === undefined) {
                // No adoption: the editor still holds the pre-chat content
                // (placeholder creation failed before the id assignment).
                const live = getMarkdown();
                if (live.trim()) saveCanvasDraft(live);
                return;
            }
            if (captured.preChatSession !== preChatSessionRef.current && captured.adoptedConversationId !== conversationId) return;
            // The adoption cleared the slot, so a stored draft differing from the
            // capture was written afterwards (a later session or tab) and is
            // newer: kept. Identical or missing re-arms the capture.
            const stored = loadCanvasDraft();
            if (stored !== null && stored !== captured.markdown) return;
            if (captured.markdown.trim()) saveCanvasDraft(captured.markdown);
        },
        [getMarkdown, conversationId]
    );

    const setReviewDecorations = useCallback((decorations: DecorationSet) => {
        const current = editorRef.current;
        if (!current || current.isDestroyed) return;
        current.view.dispatch(current.state.tr.setMeta(CANVAS_REVIEW_META, decorations).setMeta(NO_HISTORY_META, false));
    }, []);

    const setLocked = useCallback(
        (locked: boolean) => {
            isLockedRef.current = locked;
            setIsLocked(locked);
            const current = editorRef.current;
            const session = reviewRef.current;
            if (current && !current.isDestroyed && session) {
                setReviewDecorations(
                    buildReviewDecorations(current.state.doc, session.changes, reviewLabelsRef.current, current.schema, allowedDomainsRef.current, locked)
                );
            }
        },
        [setReviewDecorations]
    );

    // Called on RUN_STARTED: the server numbers canvas_revision per run,
    // so the monotonicity guard must reset per run, not per conversation.
    // Locking is unconditional: even a closed canvas is sent with the request
    // (its content rides along), and the first canvas event auto-opens the
    // view — which must then already be protected from user edits.
    const beginRun = useCallback(() => {
        lastStreamRevisionRef.current = -1;
        setLocked(true);
    }, [setLocked]);
    const unlock = useCallback(() => setLocked(false), [setLocked]);

    /** Marks every pending change as accepted: only the view markup is removed. */
    const clearReview = useCallback(() => {
        reviewRef.current = null;
        setPendingChangeCount(0);
        setReviewDecorations(DecorationSet.empty);
    }, [setReviewDecorations]);

    /** Applies a reviewed change set; returns the number of pending changes. */
    const startReview = useCallback(
        (baseline: PMNode, current: Editor): number => {
            const changes = computeCanvasChanges(baseline, current.state.doc);
            if (changes.length === 0) {
                clearReview();
                return 0;
            }
            reviewRef.current = { changes, docJson: current.state.doc.toJSON() };
            setPendingChangeCount(changes.length);
            setReviewDecorations(
                buildReviewDecorations(current.state.doc, changes, reviewLabelsRef.current, current.schema, allowedDomainsRef.current, isLockedRef.current)
            );
            return changes.length;
        },
        [clearReview, setReviewDecorations]
    );

    // User edits inside a pending change accept that change (rejection stays an
    // explicit decision); edits elsewhere leave the review untouched. Change
    // ranges are kept in sync with the live document here. Appended
    // transactions (e.g. the size-limit clip) belong to the same edit.
    useEffect(() => {
        if (!editor) return;
        const onTransaction = ({ transaction, appendedTransactions }: { transaction: Transaction; appendedTransactions?: Transaction[] }) => {
            const session = reviewRef.current;
            const applied = [transaction, ...(appendedTransactions ?? [])];
            if (suppressReviewMappingRef.current || !session || !applied.some(appliedTr => appliedTr.docChanged)) return;
            const touched = new Set<string>();
            for (const appliedTr of applied) {
                if (!appliedTr.docChanged) continue;
                for (const step of appliedTr.steps) {
                    const map = step.getMap();
                    if (!processingReviewRef.current) {
                        if (step instanceof AddMarkStep || step instanceof RemoveMarkStep) {
                            // Mark steps keep every position, so their maps are
                            // empty: formatting a pending passage counts as an
                            // edit of that change.
                            for (const change of session.changes) {
                                if (step.to > change.from && step.from < change.to) touched.add(change.id);
                            }
                        } else {
                            map.forEach((oldStart, oldEnd) => {
                                for (const change of session.changes) {
                                    const insertedAt = oldStart === oldEnd;
                                    const overlaps = insertedAt ? oldStart > change.from && oldStart < change.to : oldStart < change.to && oldEnd > change.from;
                                    if (overlaps) touched.add(change.id);
                                }
                            });
                        }
                    }
                    for (const change of session.changes) {
                        if (touched.has(change.id)) continue;
                        if (change.from === change.to) {
                            let association = 1;
                            const rejectingId = rejectingChangeRef.current;
                            const rejectingIndex = rejectingId ? session.changes.findIndex(entry => entry.id === rejectingId) : -1;
                            const changeIndex = session.changes.indexOf(change);
                            const rejected = rejectingIndex >= 0 ? session.changes[rejectingIndex] : undefined;
                            if (rejected && change.id !== rejectingId && change.from === rejected.from && change.to === rejected.to) {
                                // Keep pending deletions in their original order
                                // when restoring one inserts at their shared anchor.
                                association = changeIndex < rejectingIndex ? -1 : 1;
                            }
                            const pos = map.map(change.from, association);
                            change.from = pos;
                            change.to = pos;
                        } else {
                            // Inserts at either boundary stay outside the change range,
                            // so a later reject never removes user text.
                            change.from = map.map(change.from, 1);
                            change.to = map.map(change.to, -1);
                        }
                    }
                }
            }
            if (touched.size === 0) {
                session.docJson = editor.state.doc.toJSON();
                return;
            }
            const remaining = session.changes.filter(change => !touched.has(change.id));
            reviewRef.current = remaining.length > 0 ? { changes: remaining, docJson: editor.state.doc.toJSON() } : null;
            setPendingChangeCount(remaining.length);
            setReviewDecorations(filterReviewDecorations(editor.state, spec => !touched.has(String(spec.changeId))));
        };
        editor.on("transaction", onTransaction);
        return () => {
            editor.off("transaction", onTransaction);
        };
    }, [editor, setReviewDecorations]);

    const acceptChange = useCallback(
        (changeId: string) => {
            const session = reviewRef.current;
            const current = editorRef.current;
            if (!session || !current || current.isDestroyed) return;
            const remaining = session.changes.filter(change => change.id !== changeId);
            reviewRef.current = remaining.length > 0 ? { changes: remaining, docJson: session.docJson } : null;
            setPendingChangeCount(remaining.length);
            setReviewDecorations(filterReviewDecorations(current.state, spec => spec.changeId !== changeId));
        },
        [setReviewDecorations]
    );

    const rejectChange = useCallback(
        (changeId: string) => {
            const session = reviewRef.current;
            const current = editorRef.current;
            if (isLockedRef.current || !session || !current || current.isDestroyed) return;
            const change = session.changes.find(entry => entry.id === changeId);
            if (!change) return;

            const decorations = filterReviewDecorations(current.state, spec => spec.changeId !== changeId);
            const tr = current.state.tr;
            try {
                if (change.oldSliceJson) tr.replace(change.from, change.to, Slice.fromJSON(current.schema, change.oldSliceJson));
                else tr.delete(change.from, change.to);
            } catch (error) {
                console.error("Restoring the canvas content of a rejected change failed:", error);
                return;
            }
            const expectedDoc = tr.doc;
            if (exceedsCanvasEditorLimit(expectedDoc, editorLimitRef.current)) {
                console.error("Rejecting the change was blocked by the canvas text limit; the change stays pending for another attempt.");
                window.dispatchEvent(new CustomEvent(CANVAS_REJECT_BLOCKED_EVENT));
                return;
            }

            const stateBefore = current.state;
            processingReviewRef.current = true;
            rejectingChangeRef.current = changeId;
            try {
                // Undo is deliberately allowed here: Ctrl+Z brings the new text back
                // (without markup), i.e. it falls back to the approval default.
                current.view.dispatch(tr.setMeta(CANVAS_REVIEW_META, decorations));
            } finally {
                processingReviewRef.current = false;
                rejectingChangeRef.current = null;
            }
            if (current.state === stateBefore || !current.state.doc.eq(expectedDoc)) {
                // A filter or appended transaction may reject or clip the restore;
                // keep the review and its controls intact in either case.
                const remainingSession = reviewRef.current;
                if (remainingSession) {
                    setReviewDecorations(
                        buildReviewDecorations(
                            current.state.doc,
                            remainingSession.changes,
                            reviewLabelsRef.current,
                            current.schema,
                            allowedDomainsRef.current,
                            isLockedRef.current
                        )
                    );
                }
                console.error("Rejecting the change was blocked; the change stays pending for another attempt.");
                window.dispatchEvent(new CustomEvent(CANVAS_REJECT_BLOCKED_EVENT));
                return;
            }
            const remaining = session.changes.filter(entry => entry.id !== changeId);
            reviewRef.current = remaining.length > 0 ? { changes: remaining, docJson: current.state.doc.toJSON() } : null;
            setPendingChangeCount(remaining.length);
            setReviewDecorations(
                buildReviewDecorations(current.state.doc, remaining, reviewLabelsRef.current, current.schema, allowedDomainsRef.current, isLockedRef.current)
            );
        },
        [setReviewDecorations]
    );

    const acceptAllChanges = useCallback(() => clearReview(), [clearReview]);

    const rejectAllChanges = useCallback(() => {
        const session = reviewRef.current;
        const current = editorRef.current;
        if (isLockedRef.current || !session || !current || current.isDestroyed) return;
        const tr = current.state.tr;
        try {
            // Reverse document order, with the documented tie-breaking for
            // changes whose ranges were mapped onto the same anchor: unchanged
            // blocks (including user edits made during the review) stay untouched.
            for (const change of rejectAllOrder(session.changes)) {
                if (change.oldSliceJson) tr.replace(change.from, change.to, Slice.fromJSON(current.schema, change.oldSliceJson));
                else tr.delete(change.from, change.to);
            }
        } catch (error) {
            console.error("Restoring the canvas content of the rejected changes failed:", error);
            return;
        }
        const expectedDoc = tr.doc;
        if (exceedsCanvasEditorLimit(expectedDoc, editorLimitRef.current)) {
            console.error("Rejecting the changes was blocked by the canvas text limit; the review stays pending for another attempt.");
            window.dispatchEvent(new CustomEvent(CANVAS_REJECT_BLOCKED_EVENT));
            return;
        }
        const stateBeforeRejectAll = current.state;
        processingReviewRef.current = true;
        try {
            current.view.dispatch(tr.setMeta(CANVAS_REVIEW_META, DecorationSet.empty));
        } finally {
            processingReviewRef.current = false;
        }
        if (current.state === stateBeforeRejectAll || !current.state.doc.eq(expectedDoc)) {
            // A filter or appended transaction may reject or clip the restore;
            // keep the review and its controls intact in either case.
            setReviewDecorations(
                buildReviewDecorations(
                    current.state.doc,
                    session.changes,
                    reviewLabelsRef.current,
                    current.schema,
                    allowedDomainsRef.current,
                    isLockedRef.current
                )
            );
            console.error("Rejecting the changes was blocked; the review stays pending for another attempt.");
            window.dispatchEvent(new CustomEvent(CANVAS_REJECT_BLOCKED_EVENT));
            return;
        }
        reviewRef.current = null;
        setPendingChangeCount(0);
    }, [setReviewDecorations]);

    // Click/keyboard activation on the review markup: the colored text itself and
    // the small per-change controls both carry data attributes, so one delegated
    // listener covers them (editing stays unaffected). Block-level removals use a
    // role="button" element, so Enter/Space must activate them as well.
    useEffect(() => {
        // The view (or its DOM) may be absent pre-mount or in stubs.
        if (!editor || editor.isDestroyed || !editor.view?.dom) return;
        // The view is gone after destroy(); capture the element for the cleanup.
        const dom = editor.view.dom;
        const activate = (element: HTMLElement, event: Event) => {
            const changeId = element.getAttribute("data-canvas-review-change");
            if (!changeId) return;
            event.preventDefault();
            event.stopPropagation();
            if (element.getAttribute("data-canvas-review-action") === "reject") rejectChange(changeId);
            else acceptChange(changeId);
        };
        const reviewElement = (target: EventTarget | null): HTMLElement | null =>
            (target as HTMLElement | null)?.closest?.("[data-canvas-review-change]") ?? null;
        const onClick = (event: MouseEvent) => {
            if (event.target instanceof Element && event.target.closest("a")) return;
            const element = reviewElement(event.target);
            if (element) activate(element, event);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            const element = reviewElement(event.target);
            if (element?.getAttribute("role") === "button") activate(element, event);
        };
        // Inline decorations are split per text node, so hovering one green span
        // must light up every green part of the same change. The red box and the
        // controls are single elements and rely on CSS :hover.
        let hoveredChangeId = "";
        let hoveredElements: HTMLElement[] = [];
        const clearHover = () => {
            hoveredElements.forEach(element => element.classList.remove(insertionHoverClass));
            hoveredElements = [];
            hoveredChangeId = "";
        };
        const onMouseOver = (event: MouseEvent) => {
            const element = reviewElement(event.target);
            if (!element || element.getAttribute("data-canvas-review-action") !== "accept") return;
            const changeId = element.getAttribute("data-canvas-review-change");
            if (!changeId || changeId === hoveredChangeId) return;
            clearHover();
            hoveredChangeId = changeId;
            dom.querySelectorAll<HTMLElement>(`[data-canvas-review-change="${changeId}"][data-canvas-review-action="accept"]:not(button)`).forEach(element => {
                element.classList.add(insertionHoverClass);
                hoveredElements.push(element);
            });
        };
        const onMouseOut = (event: MouseEvent) => {
            const element = reviewElement(event.target);
            if (!element) return;
            const relatedElement = reviewElement(event.relatedTarget);
            // Stay lit while moving within the same change (its controls or the
            // paired red box); clear when leaving towards other content.
            if (relatedElement && relatedElement.getAttribute("data-canvas-review-change") === element.getAttribute("data-canvas-review-change")) return;
            clearHover();
        };
        dom.addEventListener("click", onClick);
        dom.addEventListener("keydown", onKeyDown);
        dom.addEventListener("mouseover", onMouseOver);
        dom.addEventListener("mouseout", onMouseOut);
        return () => {
            clearHover();
            dom.removeEventListener("click", onClick);
            dom.removeEventListener("keydown", onKeyDown);
            dom.removeEventListener("mouseover", onMouseOver);
            dom.removeEventListener("mouseout", onMouseOut);
        };
    }, [editor, acceptChange, rejectChange]);

    // The editor is recreated when the configured limits arrive. The recreation
    // effect above reloads the latest document into the new instance, so
    // run-scoped state survives: the agent baseline is rehydrated from its JSON
    // (the JSON survives the old document node) and a pending review's markup
    // is rebuilt for the new editor. Conversation switches clear both
    // separately in the switch effect.
    useEffect(() => {
        if (!editor || editor.isDestroyed) return;
        const schema = editor.state.schema;
        agentBaselineRef.current = baselineJsonRef.current ? schema.nodeFromJSON(baselineJsonRef.current) : null;
        const session = reviewRef.current;
        if (session && session.changes.length > 0) {
            let reloadedMatches: boolean;
            try {
                reloadedMatches = schema.nodeFromJSON(session.docJson).eq(editor.state.doc);
            } catch {
                reloadedMatches = false;
            }
            const changes = reloadedMatches
                ? session.changes
                : session.changes.filter(change => change.from >= 0 && change.to >= change.from && change.to <= editor.state.doc.content.size);
            if (changes.length === 0) {
                reviewRef.current = null;
                setPendingChangeCount(0);
                return;
            }
            reviewRef.current = { changes, docJson: editor.state.doc.toJSON() };
            setPendingChangeCount(changes.length);
            setReviewDecorations(
                buildReviewDecorations(editor.state.doc, changes, reviewLabelsRef.current, schema, allowedDomainsRef.current, isLockedRef.current)
            );
        } else {
            setPendingChangeCount(0);
        }
    }, [editor, setReviewDecorations]);

    const getSelectionMarkdown = useCallback((): string | null => {
        const current = editorRef.current;
        if (!current) return null;
        // Read the visualized selection (persistence plugin), not the live
        // state: what the agent receives is by construction what the user
        // sees highlighted.
        const range = persistentSelection(current);
        if (!range) return null;
        const { from, to } = range;
        // Table selections keep the coordinate annotation: the serializer
        // rejects a partial table cut and the annotation carries row/column context.
        const table = tableSelectionMarkdownAt(current.state.doc, from, to);
        if (table) return table;
        const markdown = getMarkdown();
        if (!markdown) return null;
        const offsets = selectionMarkdownOffsets(current, from, to, markdown);
        if (!offsets) {
            // A selection the sentinel path cannot serve. Where a boundary is
            // the document start or end, clamp it and slice the full markdown
            // (serializing a cut would fabricate mark delimiters at the cut);
            // where the throwaway serialization diverged from the document
            // (e.g. a lost line-start escape), the cut stays the exact fallback.
            const doc = current.state.doc;
            const outsideTextblock = (pos: number) => {
                try {
                    return !doc.resolve(pos).parent.type.isTextblock;
                } catch {
                    return true;
                }
            };
            if (outsideTextblock(from) || outsideTextblock(to)) {
                const rawFrom = from === 0 ? 0 : markdownOffsetAt(current, from);
                // A block content start slides to the line start, like the
                // normal path, so the slice includes the block prefix there.
                const fromOffset = rawFrom === null ? null : selectionStartOffset(markdown, current, from, rawFrom);
                const toOffset = to >= doc.content.size ? markdown.length : markdownOffsetAt(current, to);
                const sliceable = fromOffset !== null && toOffset !== null && fromOffset <= toOffset;
                return sliceable ? markdown.slice(fromOffset, toOffset) : null;
            }
            return markdownStorage(current)?.serializer.serialize(doc.cut(from, to)) ?? null;
        }
        // A selection starting at a block's content start covers the block prefix;
        // slide to the line start. Mid-block: keep the exact covered characters.
        const start = selectionStartOffset(markdown, current, from, offsets.startOffset);
        return start <= offsets.endOffset ? markdown.slice(start, offsets.endOffset) : null;
    }, [getMarkdown]);

    const setMarkdown = useCallback(
        (md: string) => {
            const current = editorRef.current;
            if (!current || current.isDestroyed) return;
            const content = sanitize(md);
            const before = current.state.doc;
            let candidate: PMNode | null = null;
            try {
                const parsedHtml = markdownStorage(current).parser.parse(content);
                const container = document.createElement("div");
                container.innerHTML = parsedHtml;
                candidate = ProseMirrorDOMParser.fromSchema(current.schema).parse(container);
                candidate.check();
            } catch {
                // setContent remains the source of truth if a custom parser is
                // unavailable; the applied document is checked below.
            }
            const textBetween = (doc: PMNode) => doc.textBetween(0, doc.content.size, "\n", "\n");
            if (candidate && exceedsCanvasEditorLimit(candidate, editorLimitRef.current) && !textBetween(candidate).startsWith(textBetween(before))) {
                // The editor's size filter rejects oversized replacements but
                // permits append-only content to be clipped at the end.
                return;
            }
            if (candidate?.eq(before)) {
                clearReview();
                return;
            }
            suppressReviewMappingRef.current = true;
            try {
                current.commands.setContent(content);
            } finally {
                suppressReviewMappingRef.current = false;
            }
            // A filtered replacement leaves the document as-is. Keep its review
            // available; a real (possibly clipped append) copy settles it.
            if (!current.state.doc.eq(before)) clearReview();
        },
        [clearReview, sanitize]
    );

    const toCanvasState = useCallback((): CanvasState | null => {
        // The canvas is always editable: whenever the document has content it is
        // sent with the request — panel open or closed — so the agent works on
        // the document the user last saw and the server copy stays in sync. An
        // open empty document still counts as an active canvas the agent may
        // write into.
        //
        // Beyond the content limit the document exceeds what the backend can
        // persist, so the request carries the truncated beginning plus the
        // `truncated` flag: the backend then skips persistence (the stored
        // copy is never clobbered) and the canvas tools refuse the partial
        // document with guidance instead of destroying the tail. The document
        // itself stays readable and exportable in the editor up to the editor
        // limit.
        const markdown = getMarkdown();
        if (!isOpen && !markdown?.trim()) return null;
        const truncated = markdown.length > limits.contentLimitChars;
        const content = truncated ? markdown.slice(0, limits.contentLimitChars) : markdown;
        // Both anchors come from the persistence plugin — the visualized
        // selection and caret — so the agent always receives exactly the
        // focus the user sees. The caret takes precedence (a collapsed
        // selection); otherwise the selection start anchors the cursor.
        const current = editorRef.current;
        const selectionRange = persistentSelection(current);
        const caretPos = persistentCaret(current);
        const anchor = caretPos ?? selectionRange?.from ?? null;
        let cursor: number | null = null;
        if (anchor !== null && current) {
            const cursorOffset = caretMarkdownOffset(current, anchor);
            if (cursorOffset !== null) {
                // Selection-anchored cursors align with the selection slice
                // (line start at a block content start).
                const aligned = caretPos === null ? selectionStartOffset(markdown, current, anchor, cursorOffset) : cursorOffset;
                cursor = codePointOffset(markdown, aligned);
            }
        }
        const selection = isOpen ? getSelectionMarkdown() : null;
        return {
            content,
            selection: selection !== null && selection.length <= limits.contentLimitChars ? selection : null,
            cursor: cursor !== null && cursor <= limits.contentLimitChars ? cursor : null,
            truncated: truncated || undefined
        };
    }, [isOpen, getMarkdown, getSelectionMarkdown, limits]);

    const applyStreamEvent = useCallback(
        (ev: CanvasStreamEvent) => {
            const current = editorRef.current;
            if (!current) return;
            if (ev.state === "UPDATE") {
                const revision = ev.metadata?.canvas_revision;
                if (typeof revision === "number") {
                    if (revision <= lastStreamRevisionRef.current) return;
                    lastStreamRevisionRef.current = revision;
                }
                current.commands.setContent(sanitize(ev.content));
                // The agent replaced the document; a stale caret/selection there would be misleading.
                current.view.dispatch(current.state.tr.setMeta(CANVAS_PERSISTENCE_RESET, true));
            } else if (ev.state === "APPEND") {
                const doc = current.state.doc;
                const endPos = doc.content.size;
                // Append inside the trailing paragraph when possible; when the document ends in a
                // non-textblock (table, code block), insert after it as a new paragraph.
                const insertPos = doc.resolve(Math.max(endPos - 1, 0)).parent.inlineContent ? endPos - 1 : endPos;
                current
                    .chain()
                    .command(({ tr }) => {
                        tr.setMeta(NO_HISTORY_META, false);
                        return true;
                    })
                    .insertContentAt(insertPos, sanitize(ev.content))
                    .run();
            }
        },
        [sanitize]
    );

    const subscribe = useCallback(
        (cb: (markdown: string) => void) => {
            subscribersRef.current.add(cb);
            return () => {
                // Final synchronous flush so edits inside the debounce window are not
                // lost when the panel unsubscribes (canvas close / unmount).
                flushPendingNotify();
                subscribersRef.current.delete(cb);
            };
        },
        [flushPendingNotify]
    );

    useEffect(() => {
        // On unmount the cleanups of the owning component run before this hook's
        // subscribers unsubscribed — a plain timer clear would silently drop the
        // pending markdown. Flush the captured content instead.
        return flushPendingNotify;
    }, [flushPendingNotify]);

    const snapshot = useCallback((source: CanvasRevision["source"], doc?: PMNode) => {
        // Pre-clear rollback checkpoint: stores the last captured nonempty
        // document (the editor is already empty at clear time). A backup-aware
        // eviction protects agent versions in the shared auto ring.
        const current = editorRef.current;
        const schema = current && !current.isDestroyed ? current.state.schema : undefined;
        if (source === "autosave") {
            const docJson = lastNonEmptyDocRef.current;
            if (docJson === null) return;
            const revision: CanvasRevision = {
                revision: nextRevisionRef.current++,
                doc_json: docJson,
                timestamp: Date.now(),
                source
            };
            setRevisions(prev => ({ ...prev, auto: pushAutoDeduped(prev.auto, schema, revision) }));
            return;
        }
        if (!current && !doc) return;
        const revision: CanvasRevision = {
            revision: nextRevisionRef.current++,
            doc_json: doc ? doc.toJSON() : current!.getJSON(),
            timestamp: Date.now(),
            source
        };
        setRevisions(prev =>
            source === "manual"
                ? { ...prev, manual: pushCapped(prev.manual, revision, MANUAL_RING_CAP) }
                : { ...prev, auto: pushAutoDeduped(prev.auto, schema, revision) }
        );
    }, []);

    const listRevisions = useCallback((): CanvasRevisions => revisionsRef.current, []);

    const beginAgentCanvasWrite = useCallback(() => {
        // Pending changes from the previous turn are auto-accepted when the agent
        // actually writes again (not on every chat message; see the wiring).
        clearReview();
        const current = editorRef.current;
        if (!current) return;
        agentBaselineRef.current = current.state.doc;
        baselineJsonRef.current = current.state.doc.toJSON();
    }, [clearReview]);

    const finishAgentCanvasWrite = useCallback(() => {
        const current = editorRef.current;
        const baseline = agentBaselineRef.current;
        agentBaselineRef.current = null;
        baselineJsonRef.current = null;
        if (!current || current.isDestroyed || !baseline) return;
        // The first write into a canvas without text is not reviewed: approval is
        // the default and there is no prior content to reject back to. The
        // generated content itself is the "after the agent change" entry.
        if (isBlankCanvas(baseline)) {
            if (!isBlankCanvas(current.state.doc)) snapshot("agent_result", current.state.doc);
            return;
        }
        if (startReview(baseline, current) === 0) return;
        // The turn stores both sides: the pre-turn state and the agent's raw
        // output. Approvals never change the document text, so nothing more is
        // stored when the review settles.
        snapshot("agent", baseline);
        snapshot("agent_result", current.state.doc);
    }, [snapshot, startReview]);

    const restore = useCallback(
        (revision: number) => {
            const current = editorRef.current;
            const all = [...revisionsRef.current.auto, ...revisionsRef.current.manual];
            const found = all.find(entry => entry.revision === revision);
            if (!current || !found) return;
            // Stored doc_json is untrusted (foreign rings, older schema): tiptap's
            // setContent silently replaces the document with an empty one on
            // invalid content, which would destroy the live canvas.
            const docJson = withPolicyLinkMarks(found.doc_json, allowedDomainsRef.current);
            let restoredDoc: PMNode;
            try {
                restoredDoc = current.schema.nodeFromJSON(docJson);
                restoredDoc.check();
            } catch (error) {
                console.error("Canvas revision is not a valid document:", error);
                return;
            }
            const preRestore = current.state.doc;
            if (restoredDoc.eq(preRestore)) return;
            if (exceedsCanvasEditorLimit(restoredDoc, editorLimitRef.current)) {
                console.error("Canvas revision exceeds the editor text limit and was not restored.");
                return;
            }
            // Keep a failed/filtered restore from mapping or discarding the
            // currently pending review. The exact target is verified below.
            suppressReviewMappingRef.current = true;
            try {
                current.commands.setContent(docJson as Content);
            } finally {
                suppressReviewMappingRef.current = false;
            }
            if (!current.state.doc.eq(restoredDoc)) {
                if (!current.state.doc.eq(preRestore)) {
                    suppressReviewMappingRef.current = true;
                    try {
                        current.commands.setContent(preRestore.toJSON() as Content);
                    } finally {
                        suppressReviewMappingRef.current = false;
                    }
                }
                if (reviewRef.current) {
                    setReviewDecorations(
                        buildReviewDecorations(
                            current.state.doc,
                            reviewRef.current.changes,
                            reviewLabelsRef.current,
                            current.schema,
                            allowedDomainsRef.current,
                            isLockedRef.current
                        )
                    );
                }
                console.error("Canvas revision was filtered by the editor and was not restored.");
                return;
            }
            // Restoring is another reviewed change series: pending changes are
            // settled first (approval default), then the restored text is diffed
            // against the document it replaced so it can still be rejected.
            // Restoring the live document is a no-op and must not settle a
            // pending review.
            clearReview();
            // The pre-restore state becomes its own version: once the restore
            // review is accepted (or settled by the next agent write), it is the
            // only way back to the state the document had before the restore.
            snapshot("restore_before", preRestore);
            snapshot("restore");
            startReview(preRestore, current);
        },
        [clearReview, setReviewDecorations, snapshot, startReview]
    );

    return useMemo(
        () => ({
            isOpen,
            setIsOpen,
            beginAdoption,
            capturePreChatDraft,
            snapshotPreChatDraft,
            isLocked,
            beginRun,
            unlock,
            getMarkdown,
            getSelectionMarkdown,
            setMarkdown,
            toCanvasState,
            applyStreamEvent,
            subscribe,
            snapshot,
            listRevisions,
            restore,
            pendingChangeCount,
            acceptChange,
            rejectChange,
            acceptAllChanges,
            rejectAllChanges,
            beginAgentCanvasWrite,
            finishAgentCanvasWrite,
            editor,
            revisions
        }),
        [
            isOpen,
            setIsOpen,
            beginAdoption,
            capturePreChatDraft,
            snapshotPreChatDraft,
            isLocked,
            beginRun,
            unlock,
            getMarkdown,
            getSelectionMarkdown,
            setMarkdown,
            toCanvasState,
            applyStreamEvent,
            subscribe,
            snapshot,
            listRevisions,
            restore,
            pendingChangeCount,
            acceptChange,
            rejectChange,
            acceptAllChanges,
            rejectAllChanges,
            beginAgentCanvasWrite,
            finishAgentCanvasWrite,
            editor,
            revisions
        ]
    );
}
