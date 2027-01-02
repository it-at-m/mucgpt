// @vitest-environment jsdom
import { Menu, MenuList, MenuPopover, MenuTrigger } from "@fluentui/react-components";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { ApplicationConfig } from "../../api/models";
import { ConfigContext } from "../../context/ConfigContext";
import { HelpMenu } from "./HelpMenu";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const openSettingsMenu = async (config: Partial<ApplicationConfig>) => {
    render(
        <ConfigContext.Provider value={config as ApplicationConfig}>
            <Menu>
                <MenuTrigger>
                    <button>settings</button>
                </MenuTrigger>
                <MenuPopover>
                    <MenuList>
                        <HelpMenu />
                    </MenuList>
                </MenuPopover>
            </Menu>
        </ConfigContext.Provider>
    );
    await userEvent.click(screen.getByRole("button", { name: "settings" }));
};

describe("HelpMenu", () => {
    it("reveals all configured support links in the submenu", async () => {
        await openSettingsMenu({
            faq_url: "https://example.org/faq",
            incident_report_url: "https://example.org/incident",
            feature_request_url: "https://example.org/feature",
            contact_mail_url: "mailto:support@example.org"
        });
        expect(screen.queryByRole("menuitem", { name: "components.faqbutton.aria_label" })).not.toBeInTheDocument();

        await userEvent.click(screen.getByRole("menuitem", { name: "components.help_menu.label" }));

        const faq = await screen.findByRole("menuitem", { name: "components.faqbutton.aria_label" });
        expect(faq).toHaveAttribute("href", "https://example.org/faq");
        expect(faq).toHaveAttribute("target", "_blank");
        expect(screen.getByRole("menuitem", { name: "components.incident_report_button.aria_label" })).toHaveAttribute("href", "https://example.org/incident");
        expect(screen.getByRole("menuitem", { name: "components.feature_request_button.aria_label" })).toHaveAttribute("href", "https://example.org/feature");
        const feedback = screen.getByRole("menuitem", { name: "components.feedback.aria_label" });
        expect(feedback).toHaveAttribute("href", "mailto:support@example.org?subject=Feedback");
        expect(feedback).not.toHaveAttribute("target");
    });

    it("lists only the configured links", async () => {
        await openSettingsMenu({ incident_report_url: "https://example.org/incident" });
        await userEvent.click(screen.getByRole("menuitem", { name: "components.help_menu.label" }));

        expect(await screen.findByRole("menuitem", { name: "components.incident_report_button.aria_label" })).toBeInTheDocument();
        expect(screen.queryByRole("menuitem", { name: "components.faqbutton.aria_label" })).not.toBeInTheDocument();
        expect(screen.queryByRole("menuitem", { name: "components.feedback.aria_label" })).not.toBeInTheDocument();
    });

    it("is hidden when no support link is configured", async () => {
        await openSettingsMenu({});

        expect(screen.queryByRole("menuitem", { name: "components.help_menu.label" })).not.toBeInTheDocument();
    });
});
