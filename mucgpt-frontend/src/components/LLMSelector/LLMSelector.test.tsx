// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import type { Model } from "../../api";
import { LLMSelector } from "./LLMSelector";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }) }));

const SHORTCUT = "{Control>}{Shift>}[KeyM]{/Shift}{/Control}";
const MODELS = [{ id: "model-a" }, { id: "model-b" }] as Model[];

const Harness = ({ shortcutEnabled = true, disabled = false }: { shortcutEnabled?: boolean; disabled?: boolean }) => {
    const [selected, setSelected] = useState("model-a");
    return (
        <>
            <textarea aria-label="composer" />
            <button>elsewhere</button>
            <LLMSelector onSelectionChange={setSelected} selectedLLM={selected} options={MODELS} shortcutEnabled={shortcutEnabled} disabled={disabled} />
        </>
    );
};

const composer = () => screen.getByRole("textbox", { name: "composer" });
const openFromComposer = async () => {
    await userEvent.click(composer());
    await userEvent.keyboard(SHORTCUT);
    await waitFor(() => expect(screen.getByRole("menuitemradio", { name: "model-a" })).toHaveFocus());
};
const expectClosed = () => waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());

describe("LLMSelector keyboard shortcut", () => {
    it("switches the model with the keyboard and returns to the composer", async () => {
        render(<Harness />);
        await openFromComposer();

        await userEvent.keyboard("{ArrowDown}{Enter}");

        await expectClosed();
        expect(screen.getByRole("button", { name: "model-b" })).toHaveAttribute("aria-keyshortcuts", "Control+Shift+M");
        expect(composer()).toHaveFocus();
        expect(composer()).toHaveValue("");
    });

    it.each([
        ["Escape", "{Escape}"],
        ["the shortcut", SHORTCUT]
    ])("closes with %s, keeps the model and returns to the composer", async (_, keys) => {
        render(<Harness />);
        await openFromComposer();

        await userEvent.keyboard(keys);

        await expectClosed();
        expect(screen.getByRole("button", { name: "model-a" })).toBeInTheDocument();
        expect(composer()).toHaveFocus();
    });

    it("leaves the focus where the user clicked outside", async () => {
        render(<Harness />);
        await openFromComposer();

        await userEvent.click(screen.getByText("elsewhere"));

        await expectClosed();
        expect(screen.getByRole("button", { name: "elsewhere" })).toHaveFocus();
    });

    it.each([{ shortcutEnabled: false }, { disabled: true }])("ignores the shortcut with %o", async props => {
        render(<Harness {...props} />);
        await userEvent.click(composer());

        await userEvent.keyboard(SHORTCUT);

        expect(screen.queryByRole("menu")).not.toBeInTheDocument();
        expect(composer()).toHaveFocus();
    });
});
