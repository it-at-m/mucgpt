// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AssistantPickerData, PickerAssistant, PickerAssistantSource } from "../../hooks/useAssistantPickerData";
import type { RecommendedAssistants } from "../../hooks/useRecommendedAssistants";
import { EmptyChatAssistants } from "./EmptyChatAssistants";

vi.mock("react-i18next", () => {
    const t = (key: string, fallback?: string) => (typeof fallback === "string" ? fallback : key);
    return { useTranslation: () => ({ t, i18n: { language: "DE", resolvedLanguage: "DE" } }) };
});

const pickerData = vi.hoisted(() => ({ current: undefined as unknown as AssistantPickerData }));
vi.mock("../../hooks/useAssistantPickerData", async importOriginal => ({
    ...(await importOriginal<typeof import("../../hooks/useAssistantPickerData")>()),
    useAssistantPickerData: () => pickerData.current
}));

const recommendedData = vi.hoisted(() => ({ current: undefined as unknown as RecommendedAssistants }));
vi.mock("../../hooks/useRecommendedAssistants", () => ({ useRecommendedAssistants: () => recommendedData.current }));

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
const subMeeting = assistant("sub-meeting", "Meeting Minutes", "subscribed", 100);
const formerCommunity = assistant("former", "Ehemals abonniert", "community", 400);
const deleted = assistant("deleted", "Gelöscht", "orphaned", 500);

const featured = assistant("featured", "Empfohlener Assistent", "community");
const popular = assistant("popular", "Beliebter Assistent", "community");
const recommendedOwnLetters = assistant("own-letters", "Briefe schreiben", "community");

const picker = (recent: PickerAssistant[], own: PickerAssistant[] = []): AssistantPickerData => ({ status: "ready", recent, own, subscribed: [] });

const renderSection = () =>
    render(
        <MemoryRouter>
            <EmptyChatAssistants />
        </MemoryRouter>
    );

const cardLinks = () =>
    within(screen.getByRole("list"))
        .getAllByRole("link")
        .map(link => ({ name: link.textContent, href: link.getAttribute("href") }));

beforeEach(() => {
    recommendedData.current = { status: "ready", assistants: [featured, popular] };
});

describe("EmptyChatAssistants", () => {
    it("shows the recently used assistants first once at least two can start a chat", () => {
        pickerData.current = picker([localNotes, ownLetters, subMeeting]);

        renderSection();

        expect(screen.getByRole("heading", { name: "empty_chat.recent_assistants" })).toBeInTheDocument();
        expect(cardLinks().map(link => link.name)).toEqual(["Notizen", "Briefe schreiben", "Meeting Minutes", "Empfohlener Assistent", "Beliebter Assistent"]);
    });

    it("fills the free places with recommended assistants marked as recommended", () => {
        pickerData.current = picker([localNotes, subMeeting]);
        recommendedData.current = { status: "ready", assistants: [subMeeting, featured] };

        renderSection();

        expect(cardLinks().map(link => link.name)).toEqual(["Notizen", "Meeting Minutes", "Empfohlener Assistent"]);
        const items = screen.getAllByRole("listitem");
        expect(within(items[1]).queryByText("empty_chat.recommended_badge")).not.toBeInTheDocument();
        expect(within(items[2]).getByText("empty_chat.recommended_badge")).toBeInTheDocument();
    });

    it("shows at most six assistants", () => {
        pickerData.current = picker([localNotes, ownLetters, subMeeting, assistant("l2", "L2", "local", 9), assistant("l3", "L3", "local", 8)]);
        recommendedData.current = { status: "ready", assistants: [featured, popular] };

        renderSection();

        expect(cardLinks()).toHaveLength(6);
    });

    it("recommends assistants while fewer than two recently used ones can start a chat", () => {
        pickerData.current = picker([deleted, formerCommunity, localNotes]);

        renderSection();

        expect(screen.getByRole("heading", { name: "empty_chat.recommended_assistants" })).toBeInTheDocument();
        expect(cardLinks().map(link => link.name)).toEqual(["Empfohlener Assistent", "Beliebter Assistent"]);
        expect(screen.queryByText("empty_chat.recommended_badge")).not.toBeInTheDocument();
    });

    it("recommends assistants when the recently used ones cannot be loaded", () => {
        pickerData.current = { status: "error", recent: [], own: [], subscribed: [] };

        renderSection();

        expect(screen.getByRole("heading", { name: "empty_chat.recommended_assistants" })).toBeInTheDocument();
    });

    it("starts a new chat with the chosen assistant", () => {
        pickerData.current = picker([localNotes, subMeeting]);

        renderSection();

        const [notes, meeting] = cardLinks();
        expect(notes.href).toMatch(/^\/assistant\/local-notes\?new=\d+$/);
        expect(meeting.href).toMatch(/^\/communityassistant\/sub-meeting\?new=\d+$/);
    });

    it("opens a recommended assistant the user owns on its owner route", () => {
        pickerData.current = picker([], [ownLetters]);
        recommendedData.current = { status: "ready", assistants: [recommendedOwnLetters] };

        renderSection();

        expect(cardLinks()[0].href).toMatch(/^\/owned\/communityassistant\/own-letters\?new=\d+$/);
    });

    it("links to all assistants", () => {
        pickerData.current = picker([localNotes, subMeeting]);

        renderSection();

        expect(screen.getByRole("link", { name: "empty_chat.all_assistants" })).toHaveAttribute("href", "/discovery");
    });

    it("shows an assistant's information link on its card", () => {
        pickerData.current = picker([]);
        recommendedData.current = { status: "ready", assistants: [{ ...featured, infoLink: "https://example.com/info" }] };

        renderSection();

        expect(screen.getByRole("link", { name: "common.info_link_button_label" })).toHaveAttribute("href", "https://example.com/info");
    });

    it("shows placeholders while loading", () => {
        pickerData.current = { status: "loading", recent: [], own: [], subscribed: [] };

        renderSection();

        expect(screen.getByRole("region", { name: "empty_chat.recommended_assistants" })).toHaveAttribute("aria-busy", "true");
        expect(screen.queryByRole("list")).not.toBeInTheDocument();
    });

    it("shows the recently used assistants when the recommendations cannot be loaded", () => {
        pickerData.current = picker([localNotes, subMeeting]);
        recommendedData.current = { status: "error", assistants: [] };

        renderSection();

        expect(cardLinks().map(link => link.name)).toEqual(["Notizen", "Meeting Minutes"]);
    });

    it("shows nothing when there is no assistant to suggest", () => {
        pickerData.current = picker([]);
        recommendedData.current = { status: "error", assistants: [] };

        const { container } = renderSection();

        expect(container).toBeEmptyDOMElement();
    });
});
