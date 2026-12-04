import assert from "node:assert/strict";
import test from "node:test";
import { headings } from "./check-locale-parity.mjs";

test("headings ignores backtick and tilde fenced examples using fence lengths", () => {
    const markdown = [
        "# Visible",
        "````",
        "# Hidden",
        "```",
        "# Still hidden",
        "~~~~",
        "````",
        "## Visible too",
        "~~~~~",
        "# Hidden in tilde fence",
        "~~~",
        "# Still hidden",
        "~~~~~",
        "### Last visible"
    ].join("\n");

    assert.deepEqual(headings(markdown), [
        { level: 1, text: "Visible", line: 1 },
        { level: 2, text: "Visible too", line: 8 },
        { level: 3, text: "Last visible", line: 14 }
    ]);
});

test("a fence closes only with the opening marker family and sufficient length", () => {
    const markdown = ["~~~", "# Hidden", "```", "# Still hidden", "~~~~", "# Visible"].join("\n");

    assert.deepEqual(headings(markdown), [{ level: 1, text: "Visible", line: 6 }]);
});
