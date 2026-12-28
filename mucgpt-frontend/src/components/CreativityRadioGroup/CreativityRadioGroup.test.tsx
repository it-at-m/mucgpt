// @vitest-environment jsdom
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { render } from "@testing-library/react";
import { describe, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../test/axe";
import { CreativityRadioGroup } from "./CreativityRadioGroup";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe("CreativityRadioGroup", () => {
    it("has no axe violations", async () => {
        const { baseElement } = render(
            <FluentProvider theme={webLightTheme}>
                <CreativityRadioGroup value="low" onChange={vi.fn()} ariaLabel="Creativity" />
            </FluentProvider>
        );

        await expectNoAxeViolations(baseElement);
    });
});
