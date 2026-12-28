// @vitest-environment jsdom
import { FluentProvider, MenuList, webLightTheme } from "@fluentui/react-components";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../test/axe";
import { VersionInfo } from "./VersionInfo";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe("VersionInfo", () => {
    it("has no axe violations with its submenu open", async () => {
        const { baseElement } = render(
            <FluentProvider theme={webLightTheme}>
                <MenuList>
                    <VersionInfo core_version="1.0.0" frontend_version="2.0.0" assistant_version="3.0.0" />
                </MenuList>
            </FluentProvider>
        );

        await userEvent.click(screen.getByRole("menuitem", { name: /components.versioninfo.label/ }));
        expect(await screen.findByText("mucgpt-core")).toBeVisible();

        await expectNoAxeViolations(baseElement);
    });
});
