// @vitest-environment jsdom
import { FluentProvider, MenuList, webLightTheme } from "@fluentui/react-components";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { CreativityRadioGroup } from "../components/CreativityRadioGroup/CreativityRadioGroup";
import { StarterPrompt } from "../components/StarterPrompt/StarterPrompt";
import { VersionInfo } from "../components/VersionInfo/VersionInfo";
import { expectNoAxeViolations, runAxe } from "./axe";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

function renderInTheme(ui: ReactElement) {
    return render(<FluentProvider theme={webLightTheme}>{ui}</FluentProvider>);
}

describe("axe accessibility check", () => {
    it("reports a button without an accessible name and an image without alt text", async () => {
        const { container } = render(
            <div>
                <button type="button" />
                <img src="logo.png" />
            </div>
        );

        const { violations } = await runAxe(container);

        expect(violations.map(violation => violation.id).sort()).toEqual(["button-name", "image-alt"]);
    });

    it("finds no violations in the creativity radio group", async () => {
        const { container } = renderInTheme(<CreativityRadioGroup value="low" onChange={vi.fn()} ariaLabel="Creativity" />);

        await expectNoAxeViolations(container);
    });

    it("finds no violations in a starter prompt", async () => {
        const { container } = renderInTheme(<StarterPrompt text="Summarize a text" value="Please summarize the following text." onClick={vi.fn()} />);

        await expectNoAxeViolations(container);
    });

    it("finds no violations in the version info inside the menu it is mounted in", async () => {
        const { container } = renderInTheme(
            <MenuList>
                <VersionInfo core_version="1.0.0" frontend_version="1.0.0" assistant_version="1.0.0" />
            </MenuList>
        );

        await expectNoAxeViolations(container);
    });
});
