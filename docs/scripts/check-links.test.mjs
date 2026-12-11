import assert from "node:assert/strict";
import test from "node:test";
import { linkDestinations } from "./check-links.mjs";

test("link destinations include titled inline and reference-style links", () => {
    const markdown = [
        '[inline](guide.md#inline "Inline title")',
        "[reference][guide]",
        "",
        '[guide]: guide.md#reference "Reference title"',
        "![image](image.png)",
        "`[inline code](ignored.md)`",
        "``[double-backtick code](ignored-double.md)``",
        "```md",
        "[fenced code](ignored-too.md)",
        "```"
    ].join("\n");

    assert.deepEqual(linkDestinations(markdown), ["guide.md#inline", "guide.md#reference", "image.png"]);
});
