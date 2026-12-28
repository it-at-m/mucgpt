// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { runAxe } from "./axe";

describe("axe accessibility check", () => {
    it("reports a button without an accessible name and an image without alt text", async () => {
        const { baseElement } = render(
            <div>
                <button type="button" />
                <img src="logo.png" />
            </div>
        );

        const { violations } = await runAxe(baseElement);

        expect(violations.map(violation => violation.id).sort()).toEqual(["button-name", "image-alt"]);
    });
});
