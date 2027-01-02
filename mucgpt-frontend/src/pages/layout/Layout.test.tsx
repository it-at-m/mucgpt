// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";

import { UnifiedHistoryProvider } from "../../components/UnifiedHistory";
import { DEFAULT_APP_CONFIG } from "../../constants";
import { AppShell } from "./Layout";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../../components/UnifiedHistory", async importOriginal => ({
    ...(await importOriginal<typeof import("../../components/UnifiedHistory")>()),
    UnifiedSidebarHistory: () => null
}));
vi.mock("../../components/TermsOfUseDialog", () => ({ TermsOfUseDialog: () => null }));

const renderShell = () =>
    render(
        <MemoryRouter initialEntries={["/chat"]}>
            <UnifiedHistoryProvider>
                <Routes>
                    <Route
                        element={
                            <AppShell
                                config={DEFAULT_APP_CONFIG}
                                isLight
                                languagePreference="DE"
                                onLanguageSelectionChanged={vi.fn()}
                                themePreference="light"
                                onThemePreferenceChange={vi.fn()}
                                onAcceptTermsOfUse={vi.fn()}
                                termsOfUseRead
                            />
                        }
                    >
                        <Route path="/chat" element={<textarea aria-label="composer" />} />
                    </Route>
                </Routes>
            </UnifiedHistoryProvider>
        </MemoryRouter>
    );

it("returns focus to settings after closing the overview opened from its menu", async () => {
    renderShell();

    const settings = screen.getByRole("button", { name: "common.settings" });
    await userEvent.click(settings);
    await userEvent.click(await screen.findByRole("menuitem", { name: "keyboard_shortcuts.title" }));
    expect(await screen.findByRole("dialog", { name: "keyboard_shortcuts.title" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");

    await waitFor(() => expect(settings).toHaveFocus());
});

it("opens the overview with F1 from the composer and returns there after closing", async () => {
    renderShell();
    const composer = screen.getByRole("textbox", { name: "composer" });
    await userEvent.click(composer);

    await userEvent.keyboard("[F1]");
    expect(await screen.findByRole("dialog", { name: "keyboard_shortcuts.title" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");

    await waitFor(() => expect(composer).toHaveFocus());
});
