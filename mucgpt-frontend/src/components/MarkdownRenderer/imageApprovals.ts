import { useMemo, useSyncExternalStore } from "react";
import { putApprovedImagesApi } from "../../api/conversations-client";
import { ApiError } from "../../api/fetch-utils";

/**
 * Session store of image decisions, scoped to the active conversation and
 * persisted to the backend (approved and by-URL rejected lists) so decisions
 * follow the chat across browsers. Without a bound conversation (assistant
 * previews, browser-only chats) decisions stay session-only.
 */

// Mirrors the backend validator (api_models.py approved-images request).
const MAX_DECISION_ENTRIES = 100;
const MAX_DECISION_URL_CHARS = 2048;

interface ApprovalState {
    conversationId: string | null;
    approved: string[];
    rejected: string[];
}

let state: ApprovalState = { conversationId: null, approved: [], rejected: [] };
const listeners = new Set<() => void>();

const emit = () => listeners.forEach(listener => listener());
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

// The conversation row does not exist while the first chat request is still
// running; a 404 marks that conversation's save pending so the caller can
// flush it once the row exists instead of silently dropping the decisions.
// Tracked per conversation: a late completion of another conversation's save
// must not clear this one's pending state.
const persistencePending = new Set<string>();

const persist = (): void => {
    if (!state.conversationId) {
        console.warn("Image approval not persisted: this view has no bound conversation (browser-only chat or preview)");
        return;
    }
    const conversationId = state.conversationId;
    putApprovedImagesApi(conversationId, [...state.approved], [...state.rejected])
        .then(() => {
            persistencePending.delete(conversationId);
        })
        .catch((error: unknown) => {
            if (error instanceof ApiError && error.status === 404) persistencePending.add(conversationId);
            console.warn("Failed to persist image approvals:", error);
        });
};

/** Re-persist after a 404 once the conversation row exists; called from makeApiRequest. */
export const flushPendingImageApprovals = (): void => {
    if (state.conversationId && persistencePending.has(state.conversationId)) persist();
};

let suspended: ApprovalState | null = null;
// The preview's own decisions (which keep the placeholder's null conversation
// id) are discarded on resume. An explicit configureImageApprovals while
// suspended (e.g. a new chat opened behind the preview) overrides that: the
// configured state must survive, not the suspended conversation's decisions.
let suspendStateReplaced = false;

/** Reset the store when another conversation is opened; called from loadConversation. */
export const configureImageApprovals = (conversationId: string | null, approvedImages: string[], rejectedImages: string[] = []): void => {
    if (suspended !== null) suspendStateReplaced = true;
    // a fresh approval state also drops armed failure reports so tests and
    // conversation switches never inherit a stale arm
    armedImageFailureReports.clear();
    state = { conversationId, approved: [...approvedImages], rejected: [...rejectedImages] };
    emit();
};

/**
 * Point the store at a conversation the transcript was loaded for before
 * (e.g. a chat created in this session): the decision lists stay, the
 * backend learns to persist them.
 */
export const bindImageApprovals = (conversationId: string): void => {
    if (state.conversationId === conversationId) return;
    state = { ...state, conversationId };
    if (state.approved.length || state.rejected.length) persist();
    emit();
};

/**
 * Temporarily empty the store (assistant previews run stateless) and restore
 * the previous conversation's decisions afterwards.
 */
export const suspendImageApprovals = (): void => {
    suspended = state;
    state = { conversationId: null, approved: [], rejected: [] };
    suspendStateReplaced = false;
    emit();
};

export const resumeImageApprovals = (): void => {
    if (suspended !== null) {
        if (!suspendStateReplaced && state.conversationId === null) state = suspended;
        suspendStateReplaced = false;
        suspended = null;
        emit();
    }
};

/** Non-reactive read for non-component flows (export preparation). */
export const getApprovedImageUrls = (): string[] => state.approved;
/*
 * Session-only display-failure bookkeeping (`unviewableUrls`) and one-shot
 * failure reports (`armedImageFailureReports`). Both never persist and never
 * store anything beyond a URL: the set makes the "description (url)" fallback
 * stable across editor remounts, and an arm expires short (15 s) so only
 * failures directly following a user action (approval, paste of a whitelisted
 * image) turn into a toast — reloaded, restored or re-rendered content stays
 * silent.
 */

const ARMED_FAILURE_REPORT_WINDOW_MS = 15_000;

const unviewableUrls = new Set<string>();

export const addUnviewableImageUrl = (url: string): void => {
    unviewableUrls.add(url);
};

export const removeUnviewableImageUrl = (url: string): void => {
    unviewableUrls.delete(url);
};

/** Non-reactive mount-time read: remounts of a failed address skip straight to the link-text fallback. */
export const isImageUnviewable = (url: string): boolean => unviewableUrls.has(url);

const armedImageFailureReports = new Map<string, number>();

export const armImageFailureReport = (url: string): void => {
    // an armed address is being re-introduced or re-accepted by a user
    // action: without this, a known-unviewable entry would render the
    // fallback immediately (no <img>, no error event) and the arm could
    // never fire
    unviewableUrls.delete(url);
    armedImageFailureReports.set(url, Date.now());
};

/** Delivers the arm if the address fails within its window; else silent. */
export const consumeImageFailureReport = (url: string): boolean => {
    const armedAt = armedImageFailureReports.get(url);
    armedImageFailureReports.delete(url);
    return armedAt !== undefined && Date.now() - armedAt <= ARMED_FAILURE_REPORT_WINDOW_MS;
};

const withinBackendLimits = (url: string, entries: number): boolean => url.length <= MAX_DECISION_URL_CHARS && entries < MAX_DECISION_ENTRIES;

export const approveImageUrl = (url: string): void => {
    if (state.approved.includes(url)) return;
    if (!withinBackendLimits(url, state.approved.length)) {
        console.warn("Image approval dropped: the backend decision limit is reached or the URL is too long");
        return;
    }
    // the approval renders the image immediately; a load failure right after
    // the click is worth a toast, later remounts stay silent
    armImageFailureReport(url);
    state = { ...state, approved: [...state.approved, url], rejected: state.rejected.filter(rejected => rejected !== url) };
    emit();
    persist();
};

export const rejectImageUrl = (url: string): void => {
    if (state.rejected.includes(url)) return;
    if (!withinBackendLimits(url, state.rejected.length)) {
        console.warn("Image rejection dropped: the backend decision limit is reached or the URL is too long");
        return;
    }
    state = { ...state, rejected: [...state.rejected, url] };
    emit();
    persist();
};

export interface ImageApprovals {
    isApproved: (url: string) => boolean;
    isRejected: (url: string) => boolean;
    approve: (url: string) => void;
    reject: (url: string) => void;
}

export const useImageApprovals = (): ImageApprovals => {
    const approved = useSyncExternalStore(
        subscribe,
        () => state.approved,
        () => state.approved
    );
    const rejected = useSyncExternalStore(
        subscribe,
        () => state.rejected,
        () => state.rejected
    );
    return useMemo(
        () => ({
            isApproved: (url: string) => approved.includes(url),
            isRejected: (url: string) => rejected.includes(url),
            approve: approveImageUrl,
            reject: rejectImageUrl
        }),
        [approved, rejected]
    );
};
