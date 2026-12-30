import { useCallback, useSyncExternalStore } from "react";

/**
 * Conversations whose answer is still being generated, keyed by local chat id. Kept outside the
 * chat pages because a run continues after the user has opened another chat or page.
 */
const runningConversations = new Set<string>();
const listeners = new Set<() => void>();

const notify = () => listeners.forEach(listener => listener());

/** Marks a conversation as running until the returned function is called. */
export function trackConversationRun(chatId: string): () => void {
    runningConversations.add(chatId);
    notify();
    return () => {
        if (runningConversations.delete(chatId)) notify();
    };
}

export const isConversationRunning = (chatId: string): boolean => runningConversations.has(chatId);

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

export function useIsConversationRunning(chatId: string | undefined): boolean {
    return useSyncExternalStore(
        subscribe,
        useCallback(() => chatId !== undefined && isConversationRunning(chatId), [chatId])
    );
}
