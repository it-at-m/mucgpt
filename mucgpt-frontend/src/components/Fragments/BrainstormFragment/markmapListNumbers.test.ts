import { toPlainText } from "@markmap/core";
import { parse } from "@markmap/parse";
import { describe, expect, it } from "vitest";
import { keepListNumbers } from "./markmapListNumbers";

const parseRoot = (markdown: string) => parse(markdown, { plugins: [keepListNumbers] }).root;
const labels = (markdown: string) => parseRoot(markdown).children.map(node => toPlainText(node.content));

describe("keepListNumbers", () => {
    it("keeps the numbers of ordered lists", () => {
        expect(labels("# Ideen\n1. Erstens\n2. **Zweitens**")).toEqual(["1. Erstens", "2. Zweitens"]);
    });

    it("respects the start number", () => {
        expect(labels("# Ideen\n3. Drittens\n4. Viertens")).toEqual(["3. Drittens", "4. Viertens"]);
    });

    it("keeps the numbers of list items that contain a heading", () => {
        expect(labels("# Ideen\n1. ## Erstens\n2. Zweitens")).toEqual(["1. Erstens", "2. Zweitens"]);
    });

    it("numbers ordered lists nested in bullet lists only", () => {
        const [parent] = parseRoot("# Ideen\n- Eltern\n  1. Kind").children;
        expect(toPlainText(parent.content)).toBe("Eltern");
        expect(toPlainText(parent.children[0].content)).toBe("1. Kind");
    });
});
