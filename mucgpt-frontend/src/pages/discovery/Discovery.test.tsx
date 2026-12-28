// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { useState } from "react";

import type { AssistantCardData } from "../../components/AssistantDetailsSidebar/AssistantDetailsSidebar";
import Discovery from "./Discovery";
import { unsubscribeFromAssistantApi } from "../../api/assistant-client";

const listState = vi.hoisted(() => ({ initial: [] as AssistantCardData[] }));
const toast = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }));
const calls = vi.hoisted(() => ({ order: [] as string[], deleteChats: vi.fn(async () => undefined) }));

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: "de" } }) }));
vi.mock("../../components/UnifiedHistory", () => ({ useUnifiedHistory: () => ({ refreshHistory: () => undefined }) }));
vi.mock("../../components/GlobalToastHandler/GlobalToastContext", () => ({
    useGlobalToastContext: () => toast
}));
vi.mock("../../api/assistant-client", async importOriginal => ({
    ...(await importOriginal<typeof import("../../api/assistant-client")>()),
    unsubscribeFromAssistantApi: vi.fn(async () => {
        calls.order.push("unsubscribe");
    })
}));
vi.mock("../../service/assistantstorage", () => ({
    AssistantStorageService: class {
        deleteChatsForAssistant = async (id: string) => {
            calls.order.push(`delete-chats:${id}`);
            await calls.deleteChats();
        };
    }
}));
vi.mock("../../service/communityassistantstorage", () => ({
    CommunityAssistantStorageService: class {
        deleteConfigForAssistant = async (id: string) => {
            calls.order.push(`delete-config:${id}`);
        };
    }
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
    AssistantDetailsSidebar: ({
        isOpen,
        onDelete,
        onUnsubscribe
    }: {
        isOpen: boolean;
        onDelete?: (trigger: HTMLButtonElement) => void;
        onUnsubscribe?: (trigger: HTMLButtonElement) => void;
    }) =>
        isOpen ? (
            <>
                <button onClick={event => onDelete?.(event.currentTarget)}>details-delete</button>
                <button onClick={event => onUnsubscribe?.(event.currentTarget)}>details-unsubscribe</button>
            </>
        ) : null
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
    await user.click(await screen.findByRole("button", { name: "components.community_assistants.delete_assistant_action" }));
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

const unsubscribe = async (title: string, actionLabel: string) => {
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: new RegExp(`^${title}`) }));
    await user.click(await screen.findByRole("button", { name: "details-unsubscribe" }));
    await user.click(await screen.findByRole("button", { name: actionLabel }));
};

describe("Discovery unsubscribe", () => {
    beforeEach(() => {
        calls.order = [];
        calls.deleteChats.mockResolvedValue(undefined);
        vi.mocked(unsubscribeFromAssistantApi).mockClear();
        toast.showError.mockClear();
        toast.showSuccess.mockClear();
    });

    afterEach(() => {
        vi.mocked(console.error).mockRestore?.();
    });

    it("keeps the chats when only the subscription is removed", async () => {
        renderDiscovery("Alpha");

        await unsubscribe("Alpha", "components.community_assistants.unsubscribe");

        await waitFor(() => expect(toast.showSuccess).toHaveBeenCalled());
        expect(calls.order).toEqual(["unsubscribe"]);
    });

    it("removes the subscription before deleting the chats", async () => {
        renderDiscovery("Alpha");

        await unsubscribe("Alpha", "components.community_assistants.unsubscribe_and_delete_chats_action");

        await waitFor(() =>
            expect(toast.showSuccess).toHaveBeenCalledWith(expect.any(String), "components.community_assistants.unsubscribe_delete_chats_success_message")
        );
        expect(calls.order).toEqual(["unsubscribe", "delete-chats:Alpha", "delete-config:Alpha"]);
    });

    it("keeps the chats when the subscription cannot be removed", async () => {
        vi.mocked(unsubscribeFromAssistantApi).mockRejectedValueOnce(new Error("offline"));
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        renderDiscovery("Alpha");

        await unsubscribe("Alpha", "components.community_assistants.unsubscribe_and_delete_chats_action");

        await waitFor(() => expect(toast.showError).toHaveBeenCalledWith("components.community_assistants.unsubscribe_failed_title", expect.any(String)));
        expect(calls.order).toEqual([]);
        expect(await screen.findByRole("button", { name: /^Alpha/ })).toBeInTheDocument();
    });

    it("reports chats that could not be deleted after unsubscribing", async () => {
        calls.deleteChats.mockRejectedValueOnce(new Error("quota"));
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        renderDiscovery("Alpha", "Beta");

        await unsubscribe("Alpha", "components.community_assistants.unsubscribe_and_delete_chats_action");

        await waitFor(() =>
            expect(toast.showError).toHaveBeenCalledWith(
                "components.community_assistants.unsubscribe_delete_chats_failed_title",
                "components.community_assistants.unsubscribe_delete_chats_failed_message"
            )
        );
        expect(toast.showSuccess).not.toHaveBeenCalled();
        await waitFor(() => expect(screen.queryByRole("button", { name: /^Alpha/ })).not.toBeInTheDocument());
    });
});
