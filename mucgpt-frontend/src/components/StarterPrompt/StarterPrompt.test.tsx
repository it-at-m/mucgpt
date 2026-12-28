// @vitest-environment jsdom
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { render } from "@testing-library/react";
import { describe, it, vi } from "vitest";
import { expectNoAxeViolations } from "../../test/axe";
import { StarterPrompt } from "./StarterPrompt";

describe("StarterPrompt", () => {
    it("has no axe violations", async () => {
        const { baseElement } = render(
            <FluentProvider theme={webLightTheme}>
                <StarterPrompt text="Summarize a text" value="Please summarize the following text." onClick={vi.fn()} />
            </FluentProvider>
        );

        await expectNoAxeViolations(baseElement);
    });
});
