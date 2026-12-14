import type { DocumentReviewSnapshot, SensitiveContentCategory, SensitiveContentOccurrence } from "../../api/models";

export type ReviewDecision = "accept" | "redact";

export type ReviewTextChange = { from: number; to: number; insert: string };

type RedactionGroup = { start: number; end: number; categories: Set<string> };

export type GroupedFinding = {
    key: string;
    category: SensitiveContentCategory;
    value: string;
    indices: number[];
};

export type TextSearchMatch = {
    from: number;
    to: number;
    text: string;
};

export type SurvivingFindingSpan = {
    from: number;
    to: number;
    indices: number[];
};

export function normalizedCodePointOffsets(text: string): number[] {
    const characters = Array.from(text);
    const offsets = [0];
    characters.forEach((character, index) => {
        const length = character === "\n" && characters[index - 1] === "\r" ? 0 : character === "\r" ? 1 : character.length;
        offsets.push(offsets[index] + length);
    });
    return offsets;
}

export const GENERIC_REDACTION_TEXT = "[REDACTED]";

/** Matches server-produced or manual redaction markers like `[REDACTED]` or `[REDACTED: EMAIL, PHONE]`. */
export const REDACTION_MARKER_PATTERN = /\[REDACTED(?:: [A-Z0-9_]+(?:, [A-Z0-9_]+)*)?\]/g;

export function redactionMarker(categories: Iterable<string>): string {
    const label = [...new Set(categories)]
        .filter(Boolean)
        .sort()
        .map(category => category.toUpperCase())
        .join(", ");
    return label ? `[REDACTED: ${label}]` : GENERIC_REDACTION_TEXT;
}

export function parseRedactionMarkerCategories(marker: string): string[] {
    const prefix = "[REDACTED: ";
    if (!marker.startsWith(prefix) || !marker.endsWith("]")) return [];
    return marker
        .slice(prefix.length, -1)
        .split(",")
        .map(item => item.trim().toLowerCase())
        .filter(Boolean);
}

function getRedactionGroups(
    snapshot: Pick<DocumentReviewSnapshot, "occurrences">,
    decisions: Record<number, ReviewDecision>,
    mergeAdjacent = false
): RedactionGroup[] {
    const groups: RedactionGroup[] = snapshot.occurrences
        .flatMap((occurrence, index) => {
            if (decisions[index] !== "redact") return [];
            return [{ start: occurrence.start, end: occurrence.end, categories: new Set<string>([occurrence.category]) }];
        })
        .sort((left, right) => left.start - right.start || left.end - right.end)
        .reduce<RedactionGroup[]>((merged, span) => {
            const previous = merged.at(-1);
            const overlaps = previous && span.start < previous.end;
            const adjacentLegacySpan = previous && mergeAdjacent && span.start === previous.end;
            if (previous && (overlaps || adjacentLegacySpan)) {
                previous.end = Math.max(previous.end, span.end);
                span.categories.forEach(category => previous.categories.add(category));
            } else {
                merged.push(span);
            }
            return merged;
        }, []);

    const orderedOccurrences = [...snapshot.occurrences].sort((left, right) => left.start - right.start || left.end - right.end);
    let occurrenceIndex = 0;
    for (const group of groups) {
        while (occurrenceIndex < orderedOccurrences.length && orderedOccurrences[occurrenceIndex].end <= group.start) {
            occurrenceIndex += 1;
        }
        for (let candidateIndex = occurrenceIndex; candidateIndex < orderedOccurrences.length; candidateIndex += 1) {
            const occurrence = orderedOccurrences[candidateIndex];
            if (occurrence.start >= group.end) break;
            if (group.start < occurrence.end && group.end > occurrence.start) {
                group.categories.add(occurrence.category);
            }
        }
    }
    return groups;
}

function applyRedactionGroups(characters: string[], groups: RedactionGroup[], typed: boolean): string {
    const parts: string[] = [];
    let cursor = 0;
    for (const group of groups) {
        parts.push(characters.slice(cursor, group.start).join(""));
        parts.push(typed ? redactionMarker(group.categories) : GENERIC_REDACTION_TEXT);
        cursor = group.end;
    }
    parts.push(characters.slice(cursor).join(""));
    return parts.join("");
}

export const getOccurrenceText = (characters: string[], occurrence: SensitiveContentOccurrence) => characters.slice(occurrence.start, occurrence.end).join("");

const getOccurrenceKey = (characters: string[], occurrence: SensitiveContentOccurrence) =>
    JSON.stringify([occurrence.category, occurrence.kind, occurrence.confidence, occurrence.provenance.detector, getOccurrenceText(characters, occurrence)]);

/** Convert a normalized editor offset to the source's UTF-16 offset. */
function rawTextOffset(text: string, offset: number) {
    let raw = offset;
    let search = 0;
    while (true) {
        const cr = text.indexOf("\r", search);
        if (cr < 0 || cr >= raw) return raw;
        if (text[cr + 1] === "\n") raw += 1;
        search = cr + (text[cr + 1] === "\n" ? 2 : 1);
    }
}

const normalizeReviewLineEndings = (text: string) => text.replace(/\r\n?/g, "\n");

/** Apply editor steps without rescanning and rebuilding the entire document. */
export function applyReviewTextChanges(text: string, changes: ReviewTextChange[], originalText?: string): string {
    for (const change of changes) {
        const start = rawTextOffset(text, change.from);
        const end = rawTextOffset(text, change.to);
        let inserted = change.insert;
        if (inserted.includes("\n")) {
            const lastLf = start > 0 ? text.lastIndexOf("\n", start - 1) : -1;
            const lastCr = start > 0 ? text.lastIndexOf("\r", start - 1) : -1;
            const newline = lastLf > lastCr ? (text[lastLf - 1] === "\r" ? "\r\n" : "\n") : lastCr >= 0 ? "\r" : (text.match(/\r\n|\r|\n/)?.[0] ?? "\n");
            inserted = inserted.replaceAll("\n", newline);
        }
        const before = text.slice(0, start);
        const after = text.slice(end);
        // Keep line breaks distinct when a change spans a lone CR and a
        // separate LF, or when an inserted CR meets a separate LF. Otherwise
        // the splice can accidentally form a CRLF.
        if (before.endsWith("\r") && after.startsWith("\n")) {
            if (!inserted) {
                inserted = "\n";
            } else if (inserted.includes("\n") || inserted.includes("\r")) {
                inserted = inserted.replace(/\r\n|\r|\n/g, "\r");
                if (inserted.endsWith("\r")) inserted += "\n";
            }
        }
        if (inserted.endsWith("\r") && after.startsWith("\n")) {
            inserted += "\n";
        }
        text = `${before}${inserted}${after}`;
    }
    return originalText !== undefined && normalizeReviewLineEndings(text) === normalizeReviewLineEndings(originalText) ? originalText : text;
}

export function shouldUseReviewEditorSeed(
    seed: { documentId: string; revision: string; text: string } | undefined,
    snapshot: DocumentReviewSnapshot,
    textDraft: string
): boolean {
    return Boolean(seed && seed.documentId === snapshot.id && seed.revision === snapshot.revision && textDraft !== snapshot.text);
}

/**
 * Translates explicitly accepted findings across a backend redaction rescan when
 * offsets shift predictably due to `[REDACTED: ...]` or legacy `[REDACTED]` markers.
 */
export const preserveAcceptedDecisions = (
    previous: DocumentReviewSnapshot,
    next: DocumentReviewSnapshot,
    decisions: Record<number, ReviewDecision>
): Record<number, ReviewDecision> => {
    const previousCharacters = Array.from(previous.text);
    const nextCharacters = Array.from(next.text);
    const redactionGroups = getRedactionGroups(previous, decisions);
    const legacyRedactionGroups = getRedactionGroups(previous, decisions, true);
    const typedText = applyRedactionGroups(previousCharacters, redactionGroups, true);
    const genericText = applyRedactionGroups(previousCharacters, legacyRedactionGroups, false);
    const typedMarkers = next.text.startsWith(typedText);
    const genericMarkers = !typedMarkers && next.text.startsWith(genericText);
    // An unexpected text change means we cannot reliably translate old offsets.
    // In that case, make the user review the findings again instead of keeping
    // potentially incorrect accept decisions.
    if (!typedMarkers && !genericMarkers) return {};
    const appliedGroups = typedMarkers ? redactionGroups : legacyRedactionGroups;

    const groupDeltas = appliedGroups.map(group => ({
        start: group.start,
        end: group.end,
        delta: (genericMarkers ? GENERIC_REDACTION_TEXT.length : redactionMarker(group.categories).length) - (group.end - group.start)
    }));
    const acceptedOccurrences = previous.occurrences
        .filter((_, index) => decisions[index] === "accept")
        .sort((left, right) => left.start - right.start || left.end - right.end);

    const acceptedCounts = new Map<string, number>();
    let groupIndex = 0;
    let runningDelta = 0;
    for (const occurrence of acceptedOccurrences) {
        while (groupIndex < groupDeltas.length && groupDeltas[groupIndex].end <= occurrence.start) {
            runningDelta += groupDeltas[groupIndex].delta;
            groupIndex += 1;
        }
        let intersectsRedaction = false;
        for (let candidate = groupIndex; candidate < groupDeltas.length && groupDeltas[candidate].start < occurrence.end; candidate += 1) {
            if (groupDeltas[candidate].end > occurrence.start) {
                intersectsRedaction = true;
                break;
            }
        }
        if (intersectsRedaction) continue;
        const key = `${occurrence.start + runningDelta}:${getOccurrenceKey(previousCharacters, occurrence)}`;
        acceptedCounts.set(key, (acceptedCounts.get(key) ?? 0) + 1);
    }

    const preserved: Record<number, ReviewDecision> = {};
    next.occurrences.forEach((occurrence, index) => {
        const key = `${occurrence.start}:${getOccurrenceKey(nextCharacters, occurrence)}`;
        const count = acceptedCounts.get(key) ?? 0;
        if (count === 0) return;
        preserved[index] = "accept";
        acceptedCounts.set(key, count - 1);
    });
    return preserved;
};

/**
 * Preserves accepted decisions after a free-text edit + rescan only when each
 * reviewed occurrence survived the edit intact and maps to its rescanned range.
 */
export const preserveAcceptedDecisionsAfterEdit = (
    previous: DocumentReviewSnapshot,
    next: DocumentReviewSnapshot,
    decisions: Record<number, ReviewDecision>,
    options: {
        survivingSpans: SurvivingFindingSpan[];
        redactionChanges?: ReviewTextChange[];
        submittedText?: string;
    }
): Record<number, ReviewDecision> => {
    if (options.submittedText !== undefined && normalizeReviewLineEndings(next.text) !== normalizeReviewLineEndings(options.submittedText)) {
        return {};
    }

    const previousCharacters = Array.from(previous.text);
    const nextCharacters = Array.from(next.text);
    const previousOffsets = normalizedCodePointOffsets(previous.text);
    const nextOffsets = normalizedCodePointOffsets(next.text);
    const orderedRedactionChanges = [...(options.redactionChanges ?? [])].sort((left, right) => left.from - right.from || left.to - right.to);

    const acceptedAtRange = new Map<string, number>();
    for (const span of options.survivingSpans) {
        const validIndices = span.indices.filter(index => previous.occurrences[index] !== undefined);
        if (validIndices.length === 0) continue;
        const originalSpanStart = Math.min(...validIndices.map(index => previousOffsets[previous.occurrences[index].start]));

        for (const index of validIndices) {
            if (decisions[index] !== "accept") continue;
            const occurrence = previous.occurrences[index];
            let expectedFrom = span.from + (previousOffsets[occurrence.start] - originalSpanStart);
            let expectedTo = span.from + (previousOffsets[occurrence.end] - originalSpanStart);

            let overlappedByRedaction = false;
            let shift = 0;
            for (const change of orderedRedactionChanges) {
                if (change.from < expectedTo && change.to > expectedFrom) {
                    overlappedByRedaction = true;
                    break;
                }
                if (change.to <= expectedFrom) {
                    shift += change.insert.length - (change.to - change.from);
                }
            }
            if (overlappedByRedaction) continue;

            expectedFrom += shift;
            expectedTo += shift;
            const key = `${expectedFrom}:${expectedTo}:${getOccurrenceKey(previousCharacters, occurrence)}`;
            acceptedAtRange.set(key, (acceptedAtRange.get(key) ?? 0) + 1);
        }
    }

    const preserved: Record<number, ReviewDecision> = {};
    next.occurrences.forEach((occurrence, index) => {
        const key = `${nextOffsets[occurrence.start]}:${nextOffsets[occurrence.end]}:${getOccurrenceKey(nextCharacters, occurrence)}`;
        const count = acceptedAtRange.get(key) ?? 0;
        if (count === 0) return;
        preserved[index] = "accept";
        acceptedAtRange.set(key, count - 1);
    });
    return preserved;
};

/**
 * Groups identical findings (same category + exact matched string) while preserving
 * first-appearance order and every underlying occurrence index.
 */
export function groupFindings(characters: string[], occurrences: SensitiveContentOccurrence[], activeIndices?: Set<number>): GroupedFinding[] {
    const map = new Map<string, GroupedFinding>();
    occurrences.forEach((occurrence, index) => {
        if (activeIndices && !activeIndices.has(index)) return;
        const value = getOccurrenceText(characters, occurrence);
        const key = `${occurrence.category}\u0000${value}`;
        const existing = map.get(key);
        if (existing) {
            existing.indices.push(index);
        } else {
            map.set(key, {
                key,
                category: occurrence.category,
                value,
                indices: [index]
            });
        }
    });
    return Array.from(map.values());
}

/** Finds non-overlapping case-insensitive occurrences of `query` outside existing `[REDACTED...]` markers. */
export function findTextMatches(normalizedText: string, query: string): TextSearchMatch[] {
    const needle = query.trim();
    if (!needle) return [];

    const escapedNeedle = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const searchPattern = new RegExp(escapedNeedle, "giu");
    const markerPattern = new RegExp(REDACTION_MARKER_PATTERN.source, REDACTION_MARKER_PATTERN.flags);
    const matches: TextSearchMatch[] = [];

    const scanSegment = (segmentStart: number, segmentEnd: number) => {
        if (segmentEnd <= segmentStart) return;
        const segment = normalizedText.slice(segmentStart, segmentEnd);
        searchPattern.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = searchPattern.exec(segment)) !== null) {
            if (match[0].length === 0) break;
            const from = segmentStart + match.index;
            const to = from + match[0].length;
            matches.push({ from, to, text: match[0] });
        }
    };

    let segmentStart = 0;
    let markerMatch: RegExpExecArray | null;
    while ((markerMatch = markerPattern.exec(normalizedText)) !== null) {
        scanSegment(segmentStart, markerMatch.index);
        segmentStart = markerMatch.index + markerMatch[0].length;
    }
    scanSegment(segmentStart, normalizedText.length);
    return matches;
}

export function isRedactionMarker(value: string): boolean {
    REDACTION_MARKER_PATTERN.lastIndex = 0;
    const match = REDACTION_MARKER_PATTERN.exec(value.trim());
    return Boolean(match && match.index === 0 && match[0].length === value.trim().length);
}
