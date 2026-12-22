// @vitest-environment jsdom
import { parse } from "@markmap/parse";
import { describe, expect, it } from "vitest";
import { toFreeplaneXml } from "./freeplaneExport";

const exportMap = (markdown: string): XMLDocument => new DOMParser().parseFromString(toFreeplaneXml(parse(markdown).root), "application/xml");

describe("toFreeplaneXml", () => {
    it("exports the node hierarchy as plain text", () => {
        const doc = exportMap("# Verwaltung\n## **Online** & Vor-Ort\n- `Formular` 😀");
        const root = doc.querySelector("map > node");
        expect(doc.documentElement.getAttribute("version")).toBe("freeplane 1.11.1");
        expect(root?.getAttribute("TEXT")).toBe("Verwaltung");
        expect(root?.getAttribute("FOLDED")).toBe("false");
        expect(root?.querySelector(":scope > node")?.getAttribute("TEXT")).toBe("Online & Vor-Ort");
        expect(root?.querySelector(":scope > node > node")?.getAttribute("TEXT")).toBe("Formular 😀");
    });
});
