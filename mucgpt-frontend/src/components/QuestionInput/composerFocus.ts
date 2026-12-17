import { useEffect } from "react";

let focusRequested = false;
const listeners = new Set<() => void>();

const endFocusRequest = () => {
    focusRequested = false;
    document.removeEventListener("keydown", endFocusRequest, true);
    document.removeEventListener("pointerdown", endFocusRequest, true);
};

/**
 * Asks the composer to take the focus. A page may replace its composer while it starts a new chat,
 * so the request holds for every composer that mounts until the user presses a key or a pointer.
 */
export const requestComposerFocus = () => {
    focusRequested = true;
    document.addEventListener("keydown", endFocusRequest, true);
    document.addEventListener("pointerdown", endFocusRequest, true);
    listeners.forEach(listener => listener());
};

/** Lets a composer answer focus requests with `focus`. */
export const useComposerFocusRequest = (focus: () => void, enabled = true) => {
    useEffect(() => {
        const focusIfRequested = () => {
            if (focusRequested && enabled) focus();
        };
        focusIfRequested();
        listeners.add(focusIfRequested);
        return () => {
            listeners.delete(focusIfRequested);
        };
    }, [focus, enabled]);
};
