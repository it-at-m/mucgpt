import { useSyncExternalStore } from "react";

/**
 * Session store for external-link confirmations: the URL awaiting user
 * confirmation plus URLs the user allowed for this session (non-whitelisted
 * links whose confirmation was once accepted stay clickable). Nothing is
 * persisted; a page reload resets the allowlist.
 */
interface ExternalLinkState {
    pendingUrl: string | null;
    pendingStrippedParams: boolean;
    allowedUrls: string[];
}

let state: ExternalLinkState = { pendingUrl: null, pendingStrippedParams: false, allowedUrls: [] };
const listeners = new Set<() => void>();

const emit = () => listeners.forEach(listener => listener());
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

/**
 * True when the raw URL carries a query string or fragment that the policy
 * URL lost: the click target differs from the URL the text displays. Raw
 * URLs from visible text may lack a scheme (bare www. autolink literals).
 */
export const paramsWereStripped = (rawUrl: string, policyUrl: string): boolean => {
    try {
        const trimmed = rawUrl.trim();
        const raw = new URL(/^www\./i.test(trimmed) ? `http://${trimmed}` : trimmed);
        const policy = new URL(policyUrl);
        return (raw.search !== "" || raw.hash !== "") && policy.search === "" && policy.hash === "";
    } catch {
        return false;
    }
};

export const requestExternalLink = (url: string, options?: { strippedParams?: boolean }): void => {
    if (state.pendingUrl === url) return;
    state = { ...state, pendingUrl: url, pendingStrippedParams: options?.strippedParams ?? false };
    emit();
};

export const dismissExternalLink = (): void => {
    if (state.pendingUrl === null) return;
    state = { ...state, pendingUrl: null };
    emit();
};

export const allowForSession = (url: string): void => {
    if (state.allowedUrls.includes(url)) return;
    state = { ...state, allowedUrls: [...state.allowedUrls, url] };
    emit();
};

export const isAllowedForSession = (url: string): boolean => state.allowedUrls.includes(url);

export const useExternalLinkRequest = (): { url: string | null; strippedParams: boolean } => {
    const url = useSyncExternalStore(
        subscribe,
        () => state.pendingUrl,
        () => state.pendingUrl
    );
    const strippedParams = useSyncExternalStore(
        subscribe,
        () => state.pendingStrippedParams,
        () => state.pendingStrippedParams
    );
    return { url, strippedParams };
};

/** Opens the confirmed target: mail clients via anchor, web pages in a new tab. */
export const openExternalUrl = (url: string): void => {
    if (url.startsWith("mailto:")) {
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.click();
        return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
};
