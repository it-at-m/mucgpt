// @vitest-environment jsdom
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { ApplicationConfig } from "../../api/models";
import { DEFAULT_APP_CONFIG } from "../../constants";
import { ConfigContext } from "../../context/ConfigContext";
import { expectNoAxeViolations } from "../../test/axe";
import { TermsOfUseDialog } from "./TermsOfUseDialog";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const LINKS = {
    faq_url: "https://intranet.example.org/help",
    contact_mail_url: "mailto:help@example.org",
    information_security_policy_url: "https://intranet.example.org/security-policy",
    service_desk_url: "https://intranet.example.org/service-desk"
};

const renderDialog = (props: { onAccept?: () => void; onClose?: () => void }, config: Partial<ApplicationConfig> = LINKS) =>
    render(
        <FluentProvider theme={webLightTheme}>
            <ConfigContext.Provider value={{ ...DEFAULT_APP_CONFIG, ...config }}>
                <TermsOfUseDialog open {...props} />
            </ConfigContext.Provider>
        </FluentProvider>
    );

describe("TermsOfUseDialog", () => {
    it("can only be left by accepting when acceptance is required", async () => {
        const onAccept = vi.fn();
        const { baseElement } = renderDialog({ onAccept });

        await userEvent.keyboard("{Escape}");
        expect(screen.getByRole("alertdialog", { name: "components.terms_of_use.label" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "common.close" })).not.toBeInTheDocument();
        await expectNoAxeViolations(baseElement);

        await userEvent.click(screen.getByRole("button", { name: "components.terms_of_use.accept" }));
        expect(onAccept).toHaveBeenCalledOnce();
    });

    it("can be closed without accepting when it is only read again", async () => {
        const onClose = vi.fn();
        const { baseElement } = renderDialog({ onClose });

        expect(screen.queryByRole("button", { name: "components.terms_of_use.accept" })).not.toBeInTheDocument();
        await expectNoAxeViolations(baseElement);

        await userEvent.click(screen.getByRole("button", { name: "common.close" }));
        await userEvent.keyboard("{Escape}");
        expect(onClose).toHaveBeenCalledTimes(2);
    });

    it("opens the configured links in a new tab so the app stays open", () => {
        renderDialog({ onAccept: vi.fn() });

        const policy = screen.getByRole("link", { name: "Regelwerk Informationssicherheit" });
        const serviceDesk = screen.getByRole("link", { name: "zuständigen Servicedesk" });
        expect(policy).toHaveAttribute("href", LINKS.information_security_policy_url);
        expect(serviceDesk).toHaveAttribute("href", LINKS.service_desk_url);
        [policy, serviceDesk, ...screen.getAllByRole("link", { name: "FAQs" })].forEach(link => expect(link).toHaveAttribute("target", "_blank"));
    });

    it("names the configured department responsible for the terms", () => {
        const owner = { terms_of_use_owner: "Compliance", terms_of_use_contact_mail_url: "mailto:terms@example.org?subject=MUCGPT" };
        const { unmount } = renderDialog({ onAccept: vi.fn() }, owner);
        expect(screen.getByText(/ist Compliance\. Bei Fragen oder Anmerkungen/)).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "terms@example.org" })).toHaveAttribute("href", owner.terms_of_use_contact_mail_url);
        unmount();

        renderDialog({ onAccept: vi.fn() }, {});
        expect(screen.queryByText(/Verantwortlich für die Nutzungsbedingungen/)).not.toBeInTheDocument();
    });

    it("keeps the wording without links when no address is configured", () => {
        renderDialog({ onAccept: vi.fn() }, {});

        expect(screen.queryByRole("link", { name: "Regelwerk Informationssicherheit" })).not.toBeInTheDocument();
        expect(screen.getByText(/\(siehe Regelwerk Informationssicherheit\) eingegeben werden\./)).toBeInTheDocument();
        expect(screen.getByText(/Technische Fehler bitte an den zuständigen Servicedesk melden\./)).toBeInTheDocument();
    });
});
