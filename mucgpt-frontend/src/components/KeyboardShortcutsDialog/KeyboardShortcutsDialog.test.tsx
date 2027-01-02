// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { KeyboardShortcutsDialog } from "./KeyboardShortcutsDialog";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

it("lists every shortcut with its keys read as one combination", () => {
    render(<KeyboardShortcutsDialog open onOpenChange={vi.fn()} />);

    const dialog = screen.getByRole("dialog", { name: "keyboard_shortcuts.title" });
    const terms = within(dialog)
        .getAllByRole("term")
        .map(term => term.textContent);
    expect(terms).toEqual([
        "keyboard_shortcuts.new_chat",
        "keyboard_shortcuts.assistant_switcher",
        "keyboard_shortcuts.model_selector",
        "keyboard_shortcuts.focus_composer",
        "keyboard_shortcuts.toggle_sidebar",
        "keyboard_shortcuts.show_overview"
    ]);
    expect(within(dialog).getAllByRole("definition")[0]).toHaveAccessibleName("keyboard_shortcuts.keys.ctrl+keyboard_shortcuts.keys.shift+O");
});

it("closes with its close button", async () => {
    const onOpenChange = vi.fn();
    render(<KeyboardShortcutsDialog open onOpenChange={onOpenChange} />);

    await userEvent.click(screen.getByRole("button", { name: "common.close" }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
});
