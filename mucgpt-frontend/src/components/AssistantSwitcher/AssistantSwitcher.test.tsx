// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ComponentProps } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AssistantPickerData, PickerAssistant, PickerAssistantSource } from "../../hooks/useAssistantPickerData";
import { AssistantSwitcher, type AssistantSwitcherSelection } from "./AssistantSwitcher";

vi.mock("react-i18next", () => {
    const t = (key: string) => key;
    return { useTranslation: () => ({ t, i18n: { language: "DE", resolvedLanguage: "DE" } }) };
});

const pickerData = vi.hoisted(() => ({ current: undefined as unknown as AssistantPickerData }));
vi.mock("../../hooks/useAssistantPickerData", async importOriginal => ({
    ...(await importOriginal<typeof import("../../hooks/useAssistantPickerData")>()),
    useAssistantPickerData: () => pickerData.current
}));

const ROUTES: Record<PickerAssistantSource, string> = {
    local: "/assistant",
    owned: "/owned/communityassistant",
    subscribed: "/communityassistant",
    community: "/communityassistant",
    orphaned: "/deleted/communityassistant"
};

const assistant = (id: string, title: string, source: PickerAssistantSource, lastUsed = 0): PickerAssistant =>
    ({ id, title, source, lastUsed, linkTo: `${ROUTES[source]}/${id}`, description: "", rawData: {}, subscriberCount: 0 }) as PickerAssistant;

const localNotes = assistant("local-notes", "Notizen", "local", 300);
const ownLetters = assistant("own-letters", "Briefe schreiben", "owned", 200);
const ownProtocol = assistant("own-protocol", "Protokoll", "owned");
const subMeeting = assistant("sub-meeting", "Meeting Minutes", "subscribed", 100);
const subPolicy = assistant("sub-policy", "Policy Explainer", "subscribed");
const formerCommunity = assistant("former", "Ehemals abonniert", "community", 400);

const readyData = (): AssistantPickerData => ({
    status: "ready",
    recent: [formerCommunity, localNotes, ownLetters, subMeeting],
    own: [ownLetters, localNotes, ownProtocol],
    subscribed: [subMeeting, subPolicy]
});

const CurrentLocation = () => {
    const location = useLocation();
    return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
};

const renderSwitcher = (selection: AssistantSwitcherSelection = { kind: "free" }, props: Omit<ComponentProps<typeof AssistantSwitcher>, "selection"> = {}) =>
    render(
        <MemoryRouter initialEntries={["/chat"]}>
            <h1>
                <AssistantSwitcher selection={selection} {...props} />
            </h1>
            <Routes>
                <Route path="*" element={<CurrentLocation />} />
            </Routes>
        </MemoryRouter>
    );

const openSwitcher = async (name = "chat_header.free_chat") => {
    await userEvent.click(screen.getByRole("button", { name }));
    return screen.findByRole("listbox");
};

const optionNames = (container: HTMLElement) =>
    within(container)
        .getAllByRole("option")
        .filter(option => option.getAttribute("aria-disabled") !== "true")
        .map(option => option.textContent);

const DISCOVER = "chat_header.discover_all";

const location = () => screen.getByTestId("location").textContent;

beforeEach(() => {
    pickerData.current = readyData();
    // The one-time hint has its own tests; here the user already knows the switcher.
    localStorage.setItem("ASSISTANT_SWITCHER_HINT_SEEN", "true");
});

describe("AssistantSwitcher", () => {
    it("shows the current selection as the trigger label", () => {
        renderSwitcher({ kind: "assistant", id: "sub-meeting", title: "Meeting Minutes" });

        expect(screen.getByRole("button", { name: "Meeting Minutes" })).toHaveAttribute("aria-expanded", "false");
        expect(screen.getByRole("button", { name: "Meeting Minutes" })).toHaveAttribute("aria-haspopup", "dialog");
    });

    it("opens with a focused search and lists free chat, recently used, own and subscribed assistants", async () => {
        renderSwitcher();
        const listbox = await openSwitcher();

        expect(screen.getByRole("combobox", { name: "chat_header.search_placeholder" })).toHaveFocus();
        expect(optionNames(listbox)).toEqual([
            "chat_header.free_chat",
            "Notizen",
            "Briefe schreiben",
            "Meeting Minutes",
            "Protokoll",
            "Policy Explainer",
            DISCOVER
        ]);

        const recent = within(listbox).getByRole("group", { name: "chat_header.recent" });
        expect(optionNames(recent)).toEqual(["Notizen", "Briefe schreiben", "Meeting Minutes"]);
        expect(optionNames(within(listbox).getByRole("group", { name: "chat_header.own" }))).toEqual(["Protokoll"]);
        expect(optionNames(within(listbox).getByRole("group", { name: "chat_header.subscribed" }))).toEqual(["Policy Explainer"]);
    });

    it("limits the recently used section to three assistants", async () => {
        pickerData.current = { ...readyData(), recent: [localNotes, ownLetters, subMeeting, ownProtocol] };
        renderSwitcher();
        const listbox = await openSwitcher();

        expect(optionNames(within(listbox).getByRole("group", { name: "chat_header.recent" }))).toEqual(["Notizen", "Briefe schreiben", "Meeting Minutes"]);
        expect(optionNames(within(listbox).getByRole("group", { name: "chat_header.own" }))).toEqual(["Protokoll"]);
    });

    it("marks the current assistant as selected", async () => {
        renderSwitcher({ kind: "assistant", id: "sub-policy", title: "Policy Explainer" });
        const listbox = await openSwitcher("Policy Explainer");

        expect(within(listbox).getByRole("option", { name: "Policy Explainer" })).toHaveAttribute("aria-selected", "true");
        expect(within(listbox).getByRole("option", { name: "chat_header.free_chat" })).toHaveAttribute("aria-selected", "false");
    });

    it("filters own and subscribed assistants into one flat list while searching", async () => {
        renderSwitcher();
        const listbox = await openSwitcher();

        await userEvent.type(screen.getByRole("combobox"), "PRO");

        expect(within(listbox).queryByRole("group")).not.toBeInTheDocument();
        expect(optionNames(listbox)).toEqual(["chat_header.free_chat", "Protokoll", DISCOVER]);
    });

    it("announces the number of search results to screen readers", async () => {
        const ariaNotify = vi.fn();
        Object.defineProperty(document, "ariaNotify", { value: ariaNotify, configurable: true });
        try {
            renderSwitcher();
            await openSwitcher();

            await userEvent.type(screen.getByRole("combobox"), "PRO");

            await waitFor(() => expect(ariaNotify).toHaveBeenLastCalledWith("chat_header.results_count", expect.anything()));
        } finally {
            delete (document as { ariaNotify?: unknown }).ariaNotify;
        }
    });

    it("shows a disabled loading placeholder while the assistants load", async () => {
        pickerData.current = { status: "loading", recent: [], own: [], subscribed: [] };
        renderSwitcher();
        const listbox = await openSwitcher();

        expect(within(listbox).getByRole("option", { name: "chat_header.loading" })).toHaveAttribute("aria-disabled", "true");
        expect(optionNames(listbox)).toEqual(["chat_header.free_chat", DISCOVER]);
    });

    it("shows an empty state when no assistant matches the search", async () => {
        renderSwitcher();
        const listbox = await openSwitcher();

        await userEvent.type(screen.getByRole("combobox"), "xyz");

        expect(optionNames(listbox)).toEqual(["chat_header.free_chat", DISCOVER]);
        expect(within(listbox).getByRole("option", { name: "chat_header.no_results" })).toHaveAttribute("aria-disabled", "true");
    });

    it("starts a new chat with the picked assistant on its own route", async () => {
        renderSwitcher();
        await openSwitcher();

        await userEvent.click(screen.getByRole("option", { name: "Protokoll" }));

        expect(location()).toMatch(/^\/owned\/communityassistant\/own-protocol\?new=\d+$/);
        await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
    });

    it("starts a new free chat from an assistant chat", async () => {
        renderSwitcher({ kind: "assistant", id: "local-notes", title: "Notizen" });
        await openSwitcher("Notizen");

        await userEvent.click(screen.getByRole("option", { name: "chat_header.free_chat" }));

        expect(location()).toMatch(/^\/chat\?new=\d+$/);
    });

    it("only closes when the current selection is picked again", async () => {
        renderSwitcher();
        await openSwitcher();

        await userEvent.click(screen.getByRole("option", { name: "chat_header.free_chat" }));

        expect(location()).toBe("/chat");
        await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
    });

    it("starts a new chat with the current selection in a chat with messages and says so in the option", async () => {
        renderSwitcher({ kind: "free" }, { hasMessages: true });
        await openSwitcher();

        const current = screen.getByRole("option", { name: "chat_header.free_chat chat_header.restart_selection" });
        expect(current).toHaveAttribute("aria-selected", "true");
        expect(screen.getByRole("option", { name: "Notizen" })).toBeInTheDocument();

        await userEvent.click(current);

        expect(location()).toMatch(/^\/chat\?new=\d+$/);
    });

    it("only closes on the current assistant when no new chat can start with it", async () => {
        renderSwitcher({ kind: "assistant", id: "local-notes", title: "Notizen" }, { hasMessages: true, canStartWithSelection: false });
        await openSwitcher("Notizen");

        const current = screen.getByRole("option", { name: "Notizen" });
        expect(current).not.toHaveTextContent("chat_header.restart_selection");

        await userEvent.click(current);

        expect(location()).toBe("/chat");
        await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
    });

    it("describes the trigger as starting a new chat in a chat with messages", async () => {
        renderSwitcher({ kind: "free" }, { hasMessages: true });

        await userEvent.hover(screen.getByRole("button", { name: "chat_header.free_chat" }));

        expect(await screen.findByRole("tooltip")).toHaveTextContent("chat_header.new_chat_description");
    });

    it("moves through the options with the arrow keys and picks with Enter", async () => {
        renderSwitcher();
        await openSwitcher();
        const search = screen.getByRole("combobox");

        expect(search).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: "chat_header.free_chat" }).id);
        await userEvent.keyboard("{ArrowDown}{ArrowDown}");
        expect(search).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: "Briefe schreiben" }).id);
        await userEvent.keyboard("{ArrowUp}");
        expect(search).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: "Notizen" }).id);

        await userEvent.keyboard("{Enter}");

        expect(location()).toMatch(/^\/assistant\/local-notes\?new=\d+$/);
    });

    it("picks the first search match with Enter", async () => {
        renderSwitcher();
        await openSwitcher();

        await userEvent.type(screen.getByRole("combobox"), "policy{Enter}");

        expect(location()).toMatch(/^\/communityassistant\/sub-policy\?new=\d+$/);
    });

    // Fluent's focus restorer needs real browser focus events, so returning focus to the trigger is verified in the browser.
    it("closes with Escape without switching", async () => {
        renderSwitcher();
        await openSwitcher();

        await userEvent.keyboard("{Escape}");

        await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
        expect(location()).toBe("/chat");
    });

    it("opens the assistant discovery as the last entry", async () => {
        renderSwitcher();
        await openSwitcher();

        await userEvent.click(screen.getByRole("option", { name: DISCOVER }));

        expect(location()).toBe("/discovery");
    });

    it("reaches the assistant discovery with the arrow keys", async () => {
        renderSwitcher();
        await openSwitcher();

        await userEvent.keyboard("{ArrowDown>10/}");
        expect(screen.getByRole("combobox")).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: DISCOVER }).id);
        await userEvent.keyboard("{Enter}");

        expect(location()).toBe("/discovery");
    });

    it("keeps free chat available while the assistants load or fail to load", async () => {
        pickerData.current = { status: "error", recent: [], own: [], subscribed: [] };
        renderSwitcher();
        const listbox = await openSwitcher();

        expect(optionNames(listbox)).toEqual(["chat_header.free_chat", DISCOVER]);
        expect(within(listbox).getByRole("option", { name: "chat_header.load_error" })).toHaveAttribute("aria-disabled", "true");
    });
});

describe("AssistantSwitcher keyboard shortcut", () => {
    const SHORTCUT = "{Control>}{Shift>}[Space]{/Shift}{/Control}";

    const renderEmptyChat = () => (
        <MemoryRouter initialEntries={["/chat"]}>
            <h1>
                <AssistantSwitcher selection={{ kind: "free" }} />
            </h1>
            <textarea aria-label="composer" />
        </MemoryRouter>
    );

    it("announces the shortcut on the trigger", () => {
        renderSwitcher();

        expect(screen.getByRole("button", { name: "chat_header.free_chat" })).toHaveAttribute("aria-keyshortcuts", "Control+Shift+Space");
    });

    it("opens the switcher from the composer with a focused search", async () => {
        render(renderEmptyChat());
        await userEvent.click(screen.getByRole("textbox", { name: "composer" }));

        await userEvent.keyboard(SHORTCUT);

        expect(await screen.findByRole("listbox")).toBeInTheDocument();
        expect(screen.getByRole("combobox", { name: "chat_header.search_placeholder" })).toHaveFocus();
        expect(screen.getByRole("textbox", { name: "composer" })).toHaveValue("");
    });

    it("returns to the composer after closing with Escape", async () => {
        render(renderEmptyChat());
        await userEvent.click(screen.getByRole("textbox", { name: "composer" }));
        await userEvent.keyboard(SHORTCUT);
        await screen.findByRole("listbox");

        await userEvent.keyboard("{Escape}");

        await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
        expect(screen.getByRole("textbox", { name: "composer" })).toHaveFocus();
    });

    it("returns to the switcher trigger when the shortcut dismissed its focused hint", async () => {
        localStorage.removeItem("ASSISTANT_SWITCHER_HINT_SEEN");
        render(renderEmptyChat());
        const hintButton = await screen.findByRole("button", { name: "chat_header.hint.got_it" });
        hintButton.focus();

        await userEvent.keyboard(SHORTCUT);
        await screen.findByRole("listbox");
        expect(hintButton).not.toBeInTheDocument();
        await userEvent.keyboard("{Escape}");

        await waitFor(() => expect(screen.getByRole("button", { name: "chat_header.free_chat" })).toHaveFocus());
    });

    it("uses the trigger when the shortcut starts without a focused control", async () => {
        render(renderEmptyChat());
        expect(document.body).toHaveFocus();

        await userEvent.keyboard(SHORTCUT);
        await screen.findByRole("listbox");
        await userEvent.keyboard("{Escape}");

        await waitFor(() => expect(screen.getByRole("button", { name: "chat_header.free_chat" })).toHaveFocus());
    });

    it("opens the switcher in a chat with messages, without the one-time hint", async () => {
        localStorage.removeItem("ASSISTANT_SWITCHER_HINT_SEEN");
        render(
            <MemoryRouter initialEntries={["/chat"]}>
                <AssistantSwitcher selection={{ kind: "free" }} hasMessages />
                <h1>Projektplanung</h1>
                <textarea aria-label="composer" />
            </MemoryRouter>
        );
        expect(screen.queryByRole("button", { name: "chat_header.hint.got_it" })).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole("textbox", { name: "composer" }));

        await userEvent.keyboard(SHORTCUT);

        expect(await screen.findByRole("listbox")).toBeInTheDocument();
        expect(localStorage.getItem("ASSISTANT_SWITCHER_HINT_SEEN")).toBeNull();
    });

    it("ignores the shortcut on the phone layout", async () => {
        const matchMedia = vi
            .spyOn(window, "matchMedia")
            .mockImplementation(
                query => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList
            );
        try {
            render(renderEmptyChat());

            await userEvent.keyboard(SHORTCUT);

            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
            expect(screen.getByRole("button", { name: "chat_header.free_chat" })).not.toHaveAttribute("aria-keyshortcuts");
        } finally {
            matchMedia.mockRestore();
        }
    });

    it("leaves the keyboard to an open modal dialog", async () => {
        render(
            <>
                {renderEmptyChat()}
                <div role="dialog" aria-modal="true" aria-label="settings">
                    <input aria-label="setting" />
                </div>
            </>
        );
        await userEvent.click(screen.getByRole("textbox", { name: "setting" }));

        await userEvent.keyboard(SHORTCUT);

        expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    });

    it("needs exactly Ctrl and Shift", async () => {
        render(renderEmptyChat());
        await userEvent.click(screen.getByRole("textbox", { name: "composer" }));

        await userEvent.keyboard("{Control>}[Space]{/Control}{Shift>}[Space]{/Shift}{Control>}{Shift>}{Alt>}[Space]{/Alt}{/Shift}{/Control}");

        expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    });

    it("dismisses the one-time hint like opening the switcher with a click", async () => {
        localStorage.removeItem("ASSISTANT_SWITCHER_HINT_SEEN");
        render(renderEmptyChat());

        await userEvent.keyboard(SHORTCUT);

        expect(await screen.findByRole("listbox")).toBeInTheDocument();
        expect(localStorage.getItem("ASSISTANT_SWITCHER_HINT_SEEN")).toBe("true");
    });
});
