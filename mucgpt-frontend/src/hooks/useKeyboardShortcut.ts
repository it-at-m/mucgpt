import { useEffect, useRef } from "react";
import type { TFunction } from "i18next";

/** A key combination; `primary` is Command on macOS and Ctrl elsewhere. */
export interface KeyboardShortcut {
    /** The physical key, so letters stay where they are on every keyboard layout. */
    code: string;
    primary?: boolean;
    shift?: boolean;
}

export const KEYBOARD_SHORTCUTS = {
    newChat: { code: "KeyO", primary: true, shift: true },
    toggleSidebar: { code: "KeyS", primary: true, shift: true },
    assistantSwitcher: { code: "Space", primary: true, shift: true },
    modelSelector: { code: "KeyM", primary: true, shift: true },
    focusComposer: { code: "Escape", shift: true },
    shortcutOverview: { code: "F1" }
} satisfies Record<string, KeyboardShortcut>;

// Ctrl+Space and its Option variant switch input sources on macOS, so shortcuts use Command there.
const IS_MAC = /mac|iphone|ipad/i.test(navigator.platform);

const ARIA_KEY_NAMES: Record<string, string> = { Space: "Space", Escape: "Escape" };
const TRANSLATED_KEY_NAMES: Record<string, string> = { Space: "keyboard_shortcuts.keys.space", Escape: "keyboard_shortcuts.keys.escape" };

const keyName = (code: string) => ARIA_KEY_NAMES[code] ?? code.replace(/^Key/, "");

const matchesKeyboardShortcut = (event: KeyboardEvent, shortcut: KeyboardShortcut) =>
    event.code === shortcut.code &&
    event.shiftKey === Boolean(shortcut.shift) &&
    !event.altKey &&
    !event.isComposing &&
    (IS_MAC ? event.metaKey === Boolean(shortcut.primary) && !event.ctrlKey : event.ctrlKey === Boolean(shortcut.primary) && !event.metaKey);

/** The value for `aria-keyshortcuts`. */
export const getAriaKeyShortcuts = (shortcut: KeyboardShortcut) =>
    [shortcut.primary && (IS_MAC ? "Meta" : "Control"), shortcut.shift && "Shift", keyName(shortcut.code)].filter(Boolean).join("+");

/** The keys of a shortcut as the user reads them on their keyboard, e.g. ["Strg", "Umschalt", "O"]. */
export const getKeyboardShortcutKeys = (shortcut: KeyboardShortcut, t: TFunction) =>
    [
        shortcut.primary && (IS_MAC ? "⌘" : t("keyboard_shortcuts.keys.ctrl")),
        shortcut.shift && t("keyboard_shortcuts.keys.shift"),
        TRANSLATED_KEY_NAMES[shortcut.code] ? t(TRANSLATED_KEY_NAMES[shortcut.code]) : keyName(shortcut.code)
    ].filter((key): key is string => Boolean(key));

export const formatKeyboardShortcut = (shortcut: KeyboardShortcut, t: TFunction) => getKeyboardShortcutKeys(shortcut, t).join("+");

/** Runs `onTrigger` when the shortcut is pressed anywhere on the page while `enabled`. */
export const useKeyboardShortcut = (shortcut: KeyboardShortcut, onTrigger: () => void, enabled = true) => {
    const onTriggerRef = useRef(onTrigger);
    useEffect(() => {
        onTriggerRef.current = onTrigger;
    });

    useEffect(() => {
        if (!enabled) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || !matchesKeyboardShortcut(event, shortcut)) return;
            // A modal dialog owns the keyboard; shortcuts must not act on the page behind it.
            if (event.target instanceof Element && event.target.closest('[aria-modal="true"]')) return;
            event.preventDefault();
            onTriggerRef.current();
        };
        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [enabled, shortcut]);
};
