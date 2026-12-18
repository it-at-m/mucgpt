// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { TFunction } from "i18next";
import { describe, expect, it, vi } from "vitest";

import { formatKeyboardShortcut, getAriaKeyShortcuts, KEYBOARD_SHORTCUTS, useKeyboardShortcut, type KeyboardShortcut } from "./useKeyboardShortcut";

const NEW_CHAT = KEYBOARD_SHORTCUTS.newChat;

const Listener = ({ shortcut = NEW_CHAT, onTrigger, enabled }: { shortcut?: KeyboardShortcut; onTrigger: () => void; enabled?: boolean }) => {
    useKeyboardShortcut(shortcut, onTrigger, enabled);
    return <textarea aria-label="composer" />;
};

describe("useKeyboardShortcut", () => {
    it("fires from a text field and keeps the key from reaching it", async () => {
        const onTrigger = vi.fn();
        render(<Listener onTrigger={onTrigger} />);
        await userEvent.click(screen.getByRole("textbox"));

        await userEvent.keyboard("{Control>}{Shift>}o{/Shift}{/Control}");

        expect(onTrigger).toHaveBeenCalledOnce();
        expect(screen.getByRole("textbox")).toHaveValue("");
    });

    it("needs exactly the shortcut's modifiers", async () => {
        const onTrigger = vi.fn();
        render(<Listener onTrigger={onTrigger} />);

        await userEvent.keyboard("{Control>}o{/Control}{Shift>}o{/Shift}{Control>}{Shift>}{Alt>}o{/Alt}{/Shift}{/Control}");

        expect(onTrigger).not.toHaveBeenCalled();
    });

    it("matches modifier-only shortcuts without Ctrl", async () => {
        const onTrigger = vi.fn();
        render(<Listener shortcut={KEYBOARD_SHORTCUTS.focusComposer} onTrigger={onTrigger} />);

        await userEvent.keyboard("{Control>}{Shift>}{Escape}{/Shift}{/Control}{Escape}");
        expect(onTrigger).not.toHaveBeenCalled();

        await userEvent.keyboard("{Shift>}{Escape}{/Shift}");
        expect(onTrigger).toHaveBeenCalledOnce();
    });

    it("leaves the keyboard to an open modal dialog", async () => {
        const onTrigger = vi.fn();
        render(
            <>
                <Listener onTrigger={onTrigger} />
                <div role="dialog" aria-modal="true" aria-label="settings">
                    <input aria-label="setting" />
                </div>
            </>
        );
        await userEvent.click(screen.getByRole("textbox", { name: "setting" }));

        await userEvent.keyboard("{Control>}{Shift>}o{/Shift}{/Control}");

        expect(onTrigger).not.toHaveBeenCalled();
    });

    it("stops listening while disabled and after unmounting", async () => {
        const onTrigger = vi.fn();
        const { rerender, unmount } = render(<Listener onTrigger={onTrigger} enabled={false} />);

        await userEvent.keyboard("{Control>}{Shift>}o{/Shift}{/Control}");
        rerender(<Listener onTrigger={onTrigger} />);
        unmount();
        await userEvent.keyboard("{Control>}{Shift>}o{/Shift}{/Control}");

        expect(onTrigger).not.toHaveBeenCalled();
    });

    it("describes shortcuts for people and assistive technology", () => {
        const t = ((key: string) => ({ "keyboard_shortcuts.keys.ctrl": "Strg", "keyboard_shortcuts.keys.shift": "Umschalt" })[key] ?? key) as TFunction;

        expect(formatKeyboardShortcut(NEW_CHAT, t)).toBe("Strg+Umschalt+O");
        expect(getAriaKeyShortcuts(NEW_CHAT)).toBe("Control+Shift+O");
        expect(getAriaKeyShortcuts(KEYBOARD_SHORTCUTS.focusComposer)).toBe("Shift+Escape");
    });
});
