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

const renderShell = (termsOfUseRead: boolean) => (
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
                            termsOfUseRead={termsOfUseRead}
                        />
                    }
                >
                    <Route path="/chat" element={<textarea aria-label="composer" />} />
                </Route>
            </Routes>
        </UnifiedHistoryProvider>
    </MemoryRouter>
);

it.each(["keyboard_shortcuts.title", "components.terms_of_use.label"])("returns focus to settings after closing %s opened from its menu", async name => {
    render(renderShell(true));

    const settings = screen.getByRole("button", { name: "common.settings" });
    await userEvent.click(settings);
    await userEvent.click(await screen.findByRole("menuitem", { name }));
    expect(await screen.findByRole("dialog", { name })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");

    await waitFor(() => expect(settings).toHaveFocus());
});

it("asks for the terms of use again when the acceptance expires while the app stays open", async () => {
    const { rerender } = render(renderShell(true));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    rerender(renderShell(false));

    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
});

it("does not reopen the terms of use after accepting them while they were being read", async () => {
    const { rerender } = render(renderShell(true));
    await userEvent.click(screen.getByRole("button", { name: "common.settings" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "components.terms_of_use.label" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();

    rerender(renderShell(false));
    await userEvent.click(await screen.findByRole("button", { name: "components.terms_of_use.accept" }));
    rerender(renderShell(true));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("returns focus to where the user was after accepting terms that expired meanwhile", async () => {
    const { rerender } = render(renderShell(true));
    const composer = screen.getByRole("textbox", { name: "composer" });
    await userEvent.click(composer);

    rerender(renderShell(false));
    const accept = await screen.findByRole("button", { name: "components.terms_of_use.accept" });
    await waitFor(() => expect(composer).not.toHaveFocus());
    await userEvent.click(accept);
    rerender(renderShell(true));

    await waitFor(() => expect(composer).toHaveFocus());
});
