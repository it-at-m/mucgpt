// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ApplicationConfig } from "../../api/models";
import { ConfigContext } from "../../context/ConfigContext";
import { AppCredit, getCreditHref } from "./AppCredit";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe("AppCredit", () => {
    it("links the configured organization in a new tab", () => {
        render(
            <ConfigContext.Provider value={{ footer_label: "Example Organization", footer_link_url: "https://intranet.example.org" } as ApplicationConfig}>
                <AppCredit />
            </ConfigContext.Provider>
        );

        expect(screen.getByText("common.footer_credit", { exact: false })).toBeInTheDocument();
        const link = screen.getByRole("link", { name: "Example Organization" });
        expect(link).toHaveAttribute("href", "https://intranet.example.org");
        expect(link).toHaveAttribute("target", "_blank");
    });

    it.each([
        [undefined, "https://ki.muenchen.de"],
        ["  https://example.org/team ", "https://example.org/team"],
        ["/#/tutorials", "/#/tutorials"],
        ["javascript:alert(1)", "https://ki.muenchen.de"],
        ["example.org", "https://ki.muenchen.de"]
    ])("only links to web or app pages (%s)", (configured, expected) => {
        expect(getCreditHref(configured)).toBe(expected);
    });
});
