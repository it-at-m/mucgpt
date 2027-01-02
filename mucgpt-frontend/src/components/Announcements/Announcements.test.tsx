// @vitest-environment jsdom
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { announcementsApi } from "../../api/core-client";
import type { Announcements } from "../../api/models";
import { runAxe } from "../../test/axe";
import { AnnouncementsProvider, InfoAnnouncement, WarningAnnouncement } from ".";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../../api/core-client", () => ({ announcementsApi: vi.fn() }));

const INFO = { id: "info-1", message: "**Neues Modell** ist da" };
const WARNING = { id: "warning-1", message: "Wartung am Freitag", closable: true };

const respondWith = (announcements: Partial<Announcements>) => vi.mocked(announcementsApi).mockResolvedValue({ info: null, warning: null, ...announcements });

const renderAnnouncements = () =>
    render(
        <AnnouncementsProvider>
            <WarningAnnouncement />
            <main>
                <InfoAnnouncement />
            </main>
        </AnnouncementsProvider>
    );

const returnToTab = () => act(async () => void document.dispatchEvent(new Event("visibilitychange")));

beforeEach(() => {
    localStorage.clear();
});

afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
});

describe("announcements", () => {
    it("shows an info and a warning at the same time", async () => {
        respondWith({ info: INFO, warning: WARNING });
        const { baseElement } = renderAnnouncements();

        expect(await screen.findByRole("group", { name: "components.announcements.info" })).toHaveTextContent("Neues Modell ist da");
        expect(screen.getByRole("region", { name: "components.announcements.warning" })).toHaveTextContent("Wartung am Freitag");
        expect((await runAxe(baseElement)).violations).toEqual([]);
    });

    it("keeps a dismissed info hidden after a reload and leaves the warning alone", async () => {
        respondWith({ info: INFO, warning: WARNING });
        const { unmount } = renderAnnouncements();

        await userEvent.click(await screen.findByRole("button", { name: "components.announcements.dismiss_info" }));
        expect(screen.queryByText("Neues Modell")).not.toBeInTheDocument();
        unmount();

        renderAnnouncements();
        expect(await screen.findByText("Wartung am Freitag")).toBeInTheDocument();
        expect(screen.queryByText("Neues Modell")).not.toBeInTheDocument();
    });

    it("shows the next announcement after a dismissed one", async () => {
        respondWith({ warning: WARNING });
        renderAnnouncements();
        await userEvent.click(await screen.findByRole("button", { name: "components.announcements.dismiss_warning" }));
        expect(screen.queryByText("Wartung am Freitag")).not.toBeInTheDocument();

        respondWith({ warning: { ...WARNING, id: "warning-2", message: "Wartung am Montag" } });
        await returnToTab();

        expect(await screen.findByText("Wartung am Montag")).toBeInTheDocument();
    });

    it("offers no way to close a permanent warning", async () => {
        respondWith({ warning: { ...WARNING, closable: false } });
        renderAnnouncements();

        expect(await screen.findByText("Wartung am Freitag")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "components.announcements.dismiss_warning" })).not.toBeInTheDocument();
    });

    it("keeps the last warning while the backend cannot be reached", async () => {
        const logError = vi.spyOn(console, "error").mockImplementation(() => undefined);
        respondWith({ warning: WARNING });
        renderAnnouncements();
        await screen.findByText("Wartung am Freitag");

        vi.mocked(announcementsApi).mockRejectedValue(new Error("down"));
        await returnToTab();

        await waitFor(() => expect(logError).toHaveBeenCalled());
        expect(screen.getByText("Wartung am Freitag")).toBeInTheDocument();
    });

    it("opens app pages in the same tab and other links in a new one", async () => {
        respondWith({ info: { id: "info-2", message: "[Neues](#/version) [Wiki](https://example.org/wiki)" } });
        renderAnnouncements();

        expect(await screen.findByRole("link", { name: "Wiki" })).toHaveAttribute("target", "_blank");
        expect(screen.getByRole("link", { name: "Neues" })).not.toHaveAttribute("target");
    });

    it("lets users expand a message that does not fit", async () => {
        vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(200);
        vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(60);
        respondWith({ info: INFO });
        renderAnnouncements();

        const toggle = await screen.findByRole("button", { name: "components.community_assistants.show_more" });
        expect(toggle).toHaveAttribute("aria-expanded", "false");
        await userEvent.click(toggle);

        expect(screen.getByRole("button", { name: "components.community_assistants.show_less" })).toHaveAttribute("aria-expanded", "true");
    });
});
