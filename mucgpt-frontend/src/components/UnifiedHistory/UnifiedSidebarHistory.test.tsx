// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import type { UnifiedHistoryEntry } from "./unifiedHistoryStorage";
import { UnifiedSidebarHistory } from "./UnifiedSidebarHistory";

const storageState = vi.hoisted(() => ({
    entries: [] as UnifiedHistoryEntry[],
    holdDeletes: false,
    releaseDelete: new Map<string, () => void>()
}));

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("./UnifiedHistoryContext", () => ({
    useUnifiedHistory: () => ({ pageContext: null, refreshVersion: 0, refreshHistory: () => undefined })
}));
vi.mock("../GlobalToastHandler/GlobalToastContext", () => ({
    useGlobalToastContext: () => ({ showError: vi.fn(), showSuccess: vi.fn() })
}));
vi.mock("./unifiedHistoryStorage", () => ({
    UnifiedHistoryStorage: class {
        getAllHistoryEntries = async () => [...storageState.entries];
        deleteEntry = async (entry: UnifiedHistoryEntry) => {
            if (storageState.holdDeletes) await new Promise<void>(resolve => storageState.releaseDelete.set(entry.id, resolve));
            storageState.entries = storageState.entries.filter(item => item.id !== entry.id);
        };
    }
}));

const chat = (id: string): UnifiedHistoryEntry => ({ id, kind: "chat", name: id, lastEdited: 0 });

const confirmDelete = async (name: string) => {
    const user = userEvent.setup();
    const row = (await screen.findByRole("button", { name })).closest<HTMLElement>("[role=listitem]")!;
    await user.click(within(row).getByRole("button", { name: "components.history.options" }));
    await user.click(await screen.findByRole("menuitem", { name: "components.history.delete" }));
    await user.click(await screen.findByRole("button", { name: "components.history.delete" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
};

const deleteChat = async (name: string) => {
    await confirmDelete(name);
    await waitFor(() => expect(screen.queryByRole("button", { name })).not.toBeInTheDocument());
};

const renderHistory = (...ids: string[]) => {
    storageState.entries = ids.map(chat);
    render(
        <MemoryRouter>
            <main>
                <UnifiedSidebarHistory />
            </main>
        </MemoryRouter>
    );
};

describe("UnifiedSidebarHistory delete focus", () => {
    beforeEach(() => {
        storageState.entries = [];
        storageState.holdDeletes = false;
        storageState.releaseDelete.clear();
    });

    it("moves focus to the next chat after deleting one", async () => {
        renderHistory("First", "Second", "Third");

        await deleteChat("Second");

        await waitFor(() => expect(screen.getByRole("button", { name: "Third" })).toHaveFocus());
    });

    it("moves focus to the previous chat after deleting the last one", async () => {
        renderHistory("First", "Second");

        await deleteChat("Second");

        await waitFor(() => expect(screen.getByRole("button", { name: "First" })).toHaveFocus());
    });

    it("moves focus to a chat that survives overlapping deletions", async () => {
        storageState.holdDeletes = true;
        renderHistory("First", "Second", "Third");

        await confirmDelete("Second");
        await confirmDelete("Third");
        storageState.releaseDelete.get("Second")?.();
        storageState.releaseDelete.get("Third")?.();

        await waitFor(() => expect(screen.queryByRole("button", { name: "Third" })).not.toBeInTheDocument());
        await waitFor(() => expect(screen.getByRole("button", { name: "First" })).toHaveFocus());
    });

    it("keeps a newer delete prompt open when an earlier deletion settles", async () => {
        storageState.holdDeletes = true;
        const user = userEvent.setup();
        renderHistory("First", "Second");

        await confirmDelete("Second");
        const row = (await screen.findByRole("button", { name: "First" })).closest<HTMLElement>("[role=listitem]")!;
        await user.click(within(row).getByRole("button", { name: "components.history.options" }));
        await user.click(await screen.findByRole("menuitem", { name: "components.history.delete" }));
        await screen.findByRole("alertdialog");

        storageState.releaseDelete.get("Second")?.();

        await waitFor(() => expect(screen.queryByRole("button", { name: "Second" })).not.toBeInTheDocument());
        expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    });

    it("moves focus to the history heading after deleting the only chat", async () => {
        renderHistory("Only");

        await deleteChat("Only");

        await waitFor(() => expect(screen.getByText("components.history.recents_label")).toHaveFocus());
    });
});
