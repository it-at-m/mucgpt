// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { useState } from "react";

import type { AssistantCardData } from "../../components/AssistantDetailsSidebar/AssistantDetailsSidebar";
import Discovery from "./Discovery";

const listState = vi.hoisted(() => ({ initial: [] as AssistantCardData[] }));

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: "de" } }) }));
vi.mock("../../components/UnifiedHistory", () => ({ useUnifiedHistory: () => ({ refreshHistory: () => undefined }) }));
vi.mock("../../components/GlobalToastHandler/GlobalToastContext", () => ({
    useGlobalToastContext: () => ({ showError: vi.fn(), showSuccess: vi.fn() })
}));
vi.mock("../../hooks/useOrphanedAssistantChats", () => ({ useOrphanedAssistantChats: () => [] }));
vi.mock("../../hooks/useMigrateLocalAssistant", () => ({
    useMigrateLocalAssistant: () => ({ performMigration: vi.fn(), showLocalMigrateConfirm: false, setShowLocalMigrateConfirm: vi.fn() })
}));
vi.mock("../assistant/AssistantStrategy", () => ({
    LocalAssistantStrategy: class {
        deleteAssistant = async () => undefined;
    },
    OwnedCommunityAssistantStrategy: class {
        deleteAssistant = async () => undefined;
    }
}));
vi.mock("../../components/AssistantDetailsSidebar/AssistantDetailsSidebar", () => ({
    AssistantDetailsSidebar: ({ isOpen, onDelete }: { isOpen: boolean; onDelete?: (trigger: HTMLButtonElement) => void }) =>
        isOpen ? <button onClick={event => onDelete?.(event.currentTarget)}>details-delete</button> : null
}));
vi.mock("./hooks/useDiscoveryAssistantLists", () => ({
    useDiscoveryAssistantLists: () => {
        const [assistants, setAssistants] = useState(listState.initial);
        const [showAll, setShowAll] = useState(false);
        const displayed = showAll ? assistants : assistants.slice(0, 6);
        const remove = (id: string) => setAssistants(current => current.filter(assistant => assistant.id !== id));
        return {
            isLoading: false,
            searchText: "",
            setSearchText: vi.fn(),
            communitySortMethod: "subscriptions",
            setCommunitySortMethod: vi.fn(),
            myAssistantsSortMethod: "lastUsed",
            setMyAssistantsSortMethod: vi.fn(),
            myAssistantFilter: "all",
            setMyAssistantFilter: vi.fn(),
            setShowAllMyAssistants: setShowAll,
            ownedAssistantIds: new Set(assistants.map(assistant => assistant.id)),
            hasLoadedSuccessfully: true,
            isSearching: false,
            filteredMyAssistants: assistants,
            displayedMyAssistants: displayed,
            hasHiddenMyAssistants: displayed.length < assistants.length,
            communityAssistants: [],
            knownAssistantIds: new Set(assistants.map(assistant => assistant.id)),
            removeYoursAssistant: remove,
            removeSubscribedAssistant: remove,
            removeAssistantFromLists: remove
        };
    }
}));

const localAssistant = (title: string): AssistantCardData => ({
    id: title,
    title,
    description: "",
    subscriptions: 0,
    tags: [],
    rawData: { id: title, title } as AssistantCardData["rawData"],
    isLocalAssistant: true,
    isOwnedAssistant: true
});

const renderDiscovery = (...titles: string[]) => {
    listState.initial = titles.map(localAssistant);
    render(
        <MemoryRouter>
            <Discovery />
        </MemoryRouter>
    );
};

const deleteAssistant = async (title: string) => {
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: new RegExp(`^${title}`) }));
    await user.click(await screen.findByRole("button", { name: "details-delete" }));
    await user.click(await screen.findByRole("button", { name: "components.community_assistants.keep_chats_action" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: new RegExp(`^${title}`) })).not.toBeInTheDocument());
};

describe("Discovery delete focus", () => {
    it("moves focus to the next assistant card after deleting one", async () => {
        renderDiscovery("Alpha", "Beta", "Gamma");

        await deleteAssistant("Beta");

        await waitFor(() => expect(screen.getByRole("button", { name: /^Gamma/ })).toHaveFocus());
    });

    it("moves focus to the assistant that moves into the preview after deleting the last visible one", async () => {
        renderDiscovery("Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta", "Eta");
        expect(screen.queryByRole("button", { name: /^Eta/ })).not.toBeInTheDocument();

        await deleteAssistant("Zeta");

        await waitFor(() => expect(screen.getByRole("button", { name: /^Eta/ })).toHaveFocus());
    });

    it("moves focus to the previous assistant card after deleting the last one", async () => {
        renderDiscovery("Alpha", "Beta");

        await deleteAssistant("Beta");

        await waitFor(() => expect(screen.getByRole("button", { name: /^Alpha/ })).toHaveFocus());
    });

    it("moves focus to the search after deleting the only assistant", async () => {
        renderDiscovery("Alpha");

        await deleteAssistant("Alpha");

        await waitFor(() => expect(screen.getByRole("searchbox")).toHaveFocus());
    });
});
