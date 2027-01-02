// @vitest-environment jsdom
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { ApplicationConfig } from "../../api/models";
import { DEFAULT_APP_CONFIG } from "../../constants";
import { ConfigContext } from "../../context/ConfigContext";
import { expectNoAxeViolations } from "../../test/axe";
import Version from "./Version";

vi.mock("react-i18next", () => ({
    useTranslation: () => ({ t: (key: string, options?: { version?: string }) => (options?.version ? `${key} ${options.version}` : key) })
}));

const renderPage = (config: Partial<ApplicationConfig>) =>
    render(
        <FluentProvider theme={webLightTheme}>
            <ConfigContext.Provider value={{ ...DEFAULT_APP_CONFIG, ...config }}>
                <Version />
            </ConfigContext.Provider>
        </FluentProvider>
    );

describe("Version", () => {
    it("shows every release under its version without expanding anything", async () => {
        const { baseElement } = renderPage({
            release_notes: [
                { version: "2.1", content: "Latest notes" },
                { version: "2.0", content: "Earlier notes" }
            ]
        });

        expect(within(screen.getByRole("article", { name: "version.release 2.1" })).getByText("Latest notes")).toBeInTheDocument();
        expect(within(screen.getByRole("article", { name: "version.release 2.0" })).getByText("Earlier notes")).toBeInTheDocument();
        await expectNoAxeViolations(baseElement);
    });

    it("explains that there are no release notes yet", () => {
        renderPage({ release_notes: [] });

        expect(screen.getByText("version.empty")).toBeInTheDocument();
        expect(screen.queryByRole("article")).not.toBeInTheDocument();
    });

    it("lists the version of every service on request", async () => {
        const { baseElement } = renderPage({ app_version: "9.0.0", frontend_version: "1.0.0", core_version: "2.0.0", assistant_version: "3.0.0" });

        await userEvent.click(screen.getByRole("button", { name: "version.release 9.0.0" }));
        const versions = screen.getAllByRole("definition").map(definition => definition.textContent);
        expect(versions).toEqual(["9.0.0", "1.0.0", "2.0.0", "3.0.0"]);
        await expectNoAxeViolations(baseElement);
    });
});
