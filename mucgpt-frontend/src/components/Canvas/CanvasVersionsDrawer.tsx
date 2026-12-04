import { useEffect, useMemo, useRef } from "react";
import { getSchema } from "@tiptap/core";
import type { Schema } from "@tiptap/pm/model";
import { Button, DrawerBody, DrawerHeader, DrawerHeaderTitle, OverlayDrawer } from "@fluentui/react-components";
import { ArrowUndo24Regular, Dismiss24Regular } from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";

import { useConfigContext } from "../../context/ConfigContext";
import type { CanvasRevision } from "../../service/canvasStorage";
import type { CanvasControllerInstance } from "../../hooks/useCanvasController";
import { canvasExtensions } from "./canvasExtensions";
import { describeCanvasDiff, type CanvasDiffPreviewItem } from "./canvasDiff";
import { appendDiffFragment, appendStaticContent } from "./canvasDiffMarkup";
import { withPolicyLinkMarks } from "./canvasLinkPolicy";
import styles from "./CanvasVersionsDrawer.module.css";

// Previews render through the static materializer, which needs a schema even
// when no editor is mounted (controller without editor); the fallback matches
// the editor schema.
let previewSchemaFallback: Schema | undefined;
const previewSchemaOf = (live?: Schema): Schema => live ?? (previewSchemaFallback ??= getSchema(canvasExtensions()));

interface Props {
    open: boolean;
    onClose: () => void;
    controller: CanvasControllerInstance;
    disabled?: boolean;
}

interface RevisionGroup {
    key: string;
    title: string;
    revisions: CanvasRevision[];
}

const revisionKey = (revision: CanvasRevision): string => `${revision.source}-${revision.revision}`;

interface DiffEntry {
    kind: "equal" | "insert" | "delete" | "replace";
    fragmentJson?: unknown;
    listTag?: "ul" | "ol";
    /** Display number of an ordered-list item; undefined otherwise. */
    listStart?: number;
    lines: string[];
    /** Word ranges marked as inserted inside the rendered fragment. */
    ranges?: Array<[number, number]>;
    /** Removed text injected as struck spans at their offsets inside the fragment. */
    deletions?: { at: number; text: string }[];
}

const diffEntries = (item: CanvasDiffPreviewItem): DiffEntry[] => {
    if (item.kind === "equal") {
        return [
            {
                kind: "equal",
                fragmentJson: item.newFragmentJson,
                listTag: item.newFragmentTag,
                listStart: item.newFragmentStart,
                lines: item.newLines
            }
        ];
    }
    if (item.newContextText) {
        // Inline changes render in one pass (review parity): the current text
        // with struck removed words injected and added words marked inserted.
        const deletions = item.deletions ?? [];
        const deletionsSorted = [...deletions].sort((left, right) => left.at - right.at);
        const fallbackText = (text: string): string[] => {
            let merged = "";
            let position = 0;
            for (const deletion of deletionsSorted) {
                merged += text.slice(position, deletion.at) + deletion.text;
                position = Math.max(position, deletion.at);
            }
            return [merged + text.slice(position)];
        };
        return [
            {
                kind: item.kind,
                fragmentJson: item.newFragmentJson,
                listTag: item.newFragmentTag,
                listStart: item.newFragmentStart,
                lines: fallbackText(item.newContextText),
                ranges: item.newContextRanges,
                deletions
            }
        ];
    }
    return [
        // Added text first (matches the accept/reject control order), then the removed text.
        ...(item.newLines.length > 0 || (item.newFragmentJson && item.newContextText !== "")
            ? [
                  {
                      kind: "insert" as const,
                      fragmentJson: item.newFragmentJson,
                      listTag: item.newFragmentTag,
                      listStart: item.newFragmentStart,
                      lines: item.newLines,
                      ranges: item.newContextRanges
                  }
              ]
            : []),
        ...(item.oldLines.length > 0 || item.oldFragmentJson
            ? [
                  {
                      kind: "delete" as const,
                      fragmentJson: item.oldFragmentJson,
                      listTag: item.oldFragmentTag,
                      listStart: item.oldFragmentStart,
                      lines: item.oldLines,
                      ranges: item.oldContextRanges
                  }
              ]
            : [])
    ];
};

/** Collects the container's text nodes and resolves offsets into them. */
const diffTextNodes = (container: HTMLElement): { locate: (position: number) => [Text, number] } => {
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
        acceptNode: node => (node.parentElement?.closest("[data-canvas-diff-a11y]") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
    });
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    const locate = (position: number): [Text, number] => {
        let index = 0;
        let offset = 0;
        while (index < nodes.length) {
            const node = nodes[index];
            const end = offset + node.data.length;
            if (position < end) return [node, position - offset];
            // An offset at a node boundary must step into the following node,
            // otherwise the segment scan stalls.
            if (position === end && index + 1 < nodes.length && nodes[index + 1].data.length > 0) return [nodes[index + 1], 0];
            if (position === end && node.data.length > 0) return [node, node.data.length];
            offset = end;
            index++;
        }
        throw new Error("Diff range outside rendered text");
    };
    return { locate };
};

/**
 * Shifts insert ranges by the struck text injected before them: a deletion's
 * offset is its hunk's start, so every deletion at or before a range start
 * pushes that range deeper into the final text.
 */
const shiftedDiffRanges = (ranges: Array<[number, number]>, deletions: { at: number; text: string }[]): Array<[number, number]> =>
    ranges.map(([from, to]) => {
        const shift = deletions.filter(deletion => deletion.at <= from).reduce((size, deletion) => size + deletion.text.length, 0);
        return [from + shift, to + shift] as [number, number];
    });

/**
 * Marks word ranges inside a rendered static fragment: walks the container's
 * text nodes (their concatenation equals the context text the offsets index)
 * and wraps each range in a styled span. Ranges are processed last-to-first so
 * earlier offsets stay valid while the DOM is edited.
 */
const screenReaderDiffLabel = (label: string): HTMLSpanElement => {
    const span = document.createElement("span");
    span.className = styles.screenReaderOnly;
    span.setAttribute("data-canvas-diff-a11y", "");
    span.textContent = `${label} `;
    return span;
};

const wrapDiffRanges = (container: HTMLElement, ranges: Array<[number, number]>, kind: "insert" | "delete", label: string) => {
    if (ranges.length === 0) return;
    try {
        const { locate } = diffTextNodes(container);
        for (const [from, to] of [...ranges].filter(([start, end]) => end > start).sort((left, right) => right[0] - left[0])) {
            const segments: Array<{ node: Text; localStart: number; localEnd: number }> = [];
            let position = from;
            while (position < to) {
                const [node, localStart] = locate(position);
                const advance = Math.min(to - position, node.data.length - localStart);
                if (advance <= 0) throw new Error("Diff range outside rendered text");
                segments.push({ node, localStart, localEnd: localStart + advance });
                position += advance;
            }
            for (const { node, localStart, localEnd } of segments.reverse()) {
                const span = document.createElement("span");
                span.setAttribute("data-canvas-diff-word", kind);
                span.className = kind === "insert" ? styles.diffWordInsertion : styles.diffWordDeletion;
                if (localEnd < node.data.length) node.splitText(localEnd);
                const mid = localStart > 0 ? node.splitText(localStart) : node;
                mid.replaceWith(span);
                span.append(screenReaderDiffLabel(label), mid);
            }
        }
    } catch (error) {
        console.error("Marking the diff word ranges failed:", error);
    }
};

/**
 * Injects removed words as struck spans at their offsets inside the rendered
 * new-context fragment, so one diff entry shows the change inline (review
 * parity). Processed last-to-first to keep earlier offsets valid.
 */
const injectDiffDeletions = (container: HTMLElement, deletions: { at: number; text: string }[], label: string) => {
    if (deletions.length === 0) return;
    try {
        const { locate } = diffTextNodes(container);
        for (const { at, text } of [...deletions].filter(deletion => deletion.text).sort((left, right) => right.at - left.at)) {
            const [node, offset] = locate(at);
            const span = document.createElement("span");
            span.setAttribute("data-canvas-diff-word", "delete");
            span.className = styles.diffWordDeletion;
            span.append(screenReaderDiffLabel(label), document.createTextNode(text));
            if (offset === 0) node.parentNode!.insertBefore(span, node);
            else node.parentNode!.insertBefore(span, node.splitText(offset));
        }
    } catch (error) {
        console.error("Injecting the diff deletions failed:", error);
    }
};

/** Renders one diff entry as formatted ProseMirror DOM, falling back to plain lines. */
const DiffEntryView = ({
    entry,
    schema,
    allowedDomains,
    addedTextLabel,
    removedTextLabel
}: {
    entry: DiffEntry;
    schema?: Schema;
    allowedDomains: readonly string[];
    addedTextLabel: string;
    removedTextLabel: string;
}) => {
    const ref = useRef<HTMLDivElement | null>(null);
    useEffect(() => {
        const container = ref.current;
        if (!container) return;
        container.replaceChildren();
        const hasWordMarkers = Boolean(entry.ranges?.length || entry.deletions?.length);
        const entryLabel = entry.kind === "insert" ? addedTextLabel : removedTextLabel;
        if (entry.kind !== "equal" && !hasWordMarkers) container.append(screenReaderDiffLabel(entryLabel));
        if (entry.fragmentJson && schema && appendDiffFragment(container, schema, entry.fragmentJson, entry.listTag, allowedDomains, entry.listStart)) {
            if (entry.kind !== "equal") {
                // Deletions go first: their struck spans sit before the added
                // words, and the insert ranges shift by the injected lengths
                // (deletion offsets are their hunk starts, never mid-range).
                if (entry.deletions) injectDiffDeletions(container, entry.deletions, removedTextLabel);
                if (entry.ranges) {
                    const isDeletion = entry.kind === "delete";
                    wrapDiffRanges(
                        container,
                        shiftedDiffRanges(entry.ranges, entry.deletions ?? []),
                        isDeletion ? "delete" : "insert",
                        isDeletion ? removedTextLabel : addedTextLabel
                    );
                }
            }
            return;
        }
        if (hasWordMarkers) {
            if (entry.deletions?.length) container.append(screenReaderDiffLabel(removedTextLabel));
            if (entry.ranges?.length) container.append(screenReaderDiffLabel(addedTextLabel));
        }
        for (const line of entry.lines) {
            const lineElement = document.createElement("div");
            lineElement.textContent = line || "\u00a0";
            container.append(lineElement);
        }
    }, [entry, schema, allowedDomains, addedTextLabel, removedTextLabel]);
    const entryClass = () => {
        if (entry.kind === "equal") return styles.diffEqual;
        // Word-marked entries render review parity: plain context text, only
        // the changed words carry the insert/delete styling inside.
        if (entry.ranges && entry.ranges.length > 0) return styles.diffContext;
        if (entry.deletions && entry.deletions.length > 0) return styles.diffContext;
        return entry.kind === "insert" ? styles.diffInsertion : styles.diffDeletion;
    };
    return <div ref={ref} data-canvas-diff-kind={entry.kind} className={entryClass()} />;
};

const buildGroups = (revisions: { auto: CanvasRevision[]; manual: CanvasRevision[] }, t: (key: string) => string): RevisionGroup[] => [
    { key: "manual", title: t("canvas.versions.manual_group"), revisions: [...revisions.manual].reverse() },
    { key: "auto", title: t("canvas.versions.auto_group"), revisions: [...revisions.auto].reverse() }
];

export const CanvasVersionsDrawer = ({ open, onClose, controller, disabled = false }: Props) => {
    const { t, i18n } = useTranslation();
    const addedTextLabel = t("canvas.review.added_text");
    const removedTextLabel = t("canvas.review.removed_text");
    const { allowed_link_domains: allowedDomains } = useConfigContext();
    const groups = buildGroups(controller.revisions, t);
    // Both sides must use the live editor schema: ProseMirror compares node
    // types by identity, so a separately generated schema would make every block
    // unequal (whole document shown as removed and re-added).
    const currentDoc = controller.editor?.state.doc;
    const schema = controller.editor?.state.schema;

    // Diff every stored revision against the live document: strikethrough marks
    // what a restore would remove; highlighted text marks what it would add.
    // Invalid stored JSON stays out of the map and falls back to the rich HTML preview below.
    const diffs = useMemo(() => {
        const map = new Map<string, CanvasDiffPreviewItem[]>();
        if (!open || !currentDoc || !schema) return map;
        for (const revision of [...controller.revisions.manual, ...controller.revisions.auto]) {
            try {
                const revisionDoc = schema.nodeFromJSON(withPolicyLinkMarks(revision.doc_json, allowedDomains));
                revisionDoc.check();
                map.set(revisionKey(revision), describeCanvasDiff(currentDoc, revisionDoc));
            } catch (error) {
                console.error("Canvas revision diff failed:", error);
            }
        }
        return map;
    }, [currentDoc, schema, controller.revisions, open, allowedDomains]);

    const formatTimestamp = (timestamp: number) =>
        new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(timestamp));

    const formatSource = (source: CanvasRevision["source"]) => t(`canvas.versions.source_${source}`);

    const previewHtml = (docJson: unknown) => {
        // The same static rules as the diff view: images render as their
        // "alt (url)" text, anchors are unwrapped so links keep their text
        // without navigating (issue #228: markdown injection).
        const container = document.createElement("div");
        if (!appendStaticContent(container, previewSchemaOf(schema), docJson, allowedDomains)) return "";
        return container.innerHTML;
    };

    return (
        <OverlayDrawer open={open} position="end" size="medium" onOpenChange={(_, data) => !data.open && onClose()}>
            <DrawerHeader>
                <DrawerHeaderTitle
                    action={<Button appearance="subtle" aria-label={t("canvas.versions.close")} icon={<Dismiss24Regular />} onClick={onClose} />}
                >
                    {t("canvas.versions.title")}
                </DrawerHeaderTitle>
            </DrawerHeader>
            <DrawerBody>
                {groups.every(group => group.revisions.length === 0) && <p className={styles.empty}>{t("canvas.versions.empty")}</p>}
                {groups.map(
                    group =>
                        group.revisions.length > 0 && (
                            <section key={group.key} className={styles.group} aria-label={group.title}>
                                <h3 className={styles.groupTitle}>{group.title}</h3>
                                {group.revisions.map((revision, index) => {
                                    const diff = diffs.get(revisionKey(revision));
                                    const hasChanges = diff?.some(item => item.kind !== "equal") ?? false;
                                    return (
                                        <article key={`${revision.source}-${revision.revision}-${index}`} className={styles.revision}>
                                            <div className={styles.revisionHeader}>
                                                <span className={styles.timestamp}>{formatTimestamp(revision.timestamp)}</span>
                                                <span className={styles.source}>{formatSource(revision.source)}</span>
                                            </div>
                                            {hasChanges && diff ? (
                                                <>
                                                    <p className={styles.diffCaption}>{t("canvas.versions.diff_caption")}</p>
                                                    <div className={styles.diff}>
                                                        {diff.flatMap((item, itemIndex) =>
                                                            diffEntries(item).map((entry, entryIndex) => (
                                                                <DiffEntryView
                                                                    key={`${itemIndex}-${entryIndex}`}
                                                                    entry={entry}
                                                                    schema={schema}
                                                                    allowedDomains={allowedDomains}
                                                                    addedTextLabel={addedTextLabel}
                                                                    removedTextLabel={removedTextLabel}
                                                                />
                                                            ))
                                                        )}
                                                    </div>
                                                </>
                                            ) : diff ? (
                                                <p className={styles.diffCaption}>{t("canvas.versions.no_difference")}</p>
                                            ) : (
                                                <div className={styles.preview} dangerouslySetInnerHTML={{ __html: previewHtml(revision.doc_json) }} />
                                            )}
                                            <div className={styles.revisionActions}>
                                                <Button
                                                    appearance="secondary"
                                                    size="small"
                                                    icon={<ArrowUndo24Regular />}
                                                    disabled={disabled}
                                                    onClick={() => controller.restore(revision.revision)}
                                                >
                                                    {t("canvas.versions.restore")}
                                                </Button>
                                            </div>
                                        </article>
                                    );
                                })}
                            </section>
                        )
                )}
            </DrawerBody>
        </OverlayDrawer>
    );
};
