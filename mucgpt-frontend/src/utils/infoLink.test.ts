import { describe, expect, it } from "vitest";
import { isValidInfoLink, normalizeInfoLink } from "./infoLink";

describe("isValidInfoLink", () => {
    it("accepts empty and whitespace-only values (optional field)", () => {
        expect(isValidInfoLink("")).toBe(true);
        expect(isValidInfoLink("   ")).toBe(true);
        expect(isValidInfoLink(undefined)).toBe(true);
        expect(isValidInfoLink(null)).toBe(true);
    });

    it("accepts absolute http(s) URLs", () => {
        expect(isValidInfoLink("https://wiki.example.com/my-assistant")).toBe(true);
        expect(isValidInfoLink("http://intranet.local/page")).toBe(true);
        expect(isValidInfoLink("  https://wiki.example.com  ")).toBe(true);
    });

    it("rejects non-http(s) schemes and scheme-less hosts", () => {
        expect(isValidInfoLink("javascript:alert(1)")).toBe(false);
        expect(isValidInfoLink("data:text/html;base64,AAAA")).toBe(false);
        expect(isValidInfoLink("ftp://example.com/file")).toBe(false);
        expect(isValidInfoLink("www.example.com")).toBe(false);
        expect(isValidInfoLink("https://")).toBe(false);
        expect(isValidInfoLink("not a url")).toBe(false);
    });
});

describe("normalizeInfoLink", () => {
    it("trims and maps empty values to undefined", () => {
        expect(normalizeInfoLink("  https://wiki.example.com  ")).toBe("https://wiki.example.com");
        expect(normalizeInfoLink("")).toBeUndefined();
        expect(normalizeInfoLink("   ")).toBeUndefined();
        expect(normalizeInfoLink(undefined)).toBeUndefined();
        expect(normalizeInfoLink(null)).toBeUndefined();
    });
});
