import { describe, expect, it } from "vitest";
import { isValidInfoLink, normalizeInfoLink } from "./infoLink";

describe("isValidInfoLink", () => {
    it("accepts empty and whitespace-only values (optional field)", () => {
        expect(isValidInfoLink("")).toBe(true);
        expect(isValidInfoLink("   ")).toBe(true);
        expect(isValidInfoLink(undefined)).toBe(true);
        expect(isValidInfoLink(null)).toBe(true);
    });

    it("accepts absolute https URLs", () => {
        expect(isValidInfoLink("https://wiki.example.com/my-assistant")).toBe(true);
        expect(isValidInfoLink("  https://wiki.example.com  ")).toBe(true);
        expect(isValidInfoLink("HTTPS://wiki.example.com")).toBe(true);
        expect(isValidInfoLink("\u0085https://wiki.example.com\u0085")).toBe(true);
    });

    it("rejects non-https schemes and scheme-less hosts", () => {
        expect(isValidInfoLink("http://intranet.local/page")).toBe(false);
        expect(isValidInfoLink("https:example.com")).toBe(false);
        expect(isValidInfoLink("https:///example.com")).toBe(false);
        expect(isValidInfoLink("https:////example.com")).toBe(false);
        expect(isValidInfoLink("javascript:alert(1)")).toBe(false);
        expect(isValidInfoLink("data:text/html;base64,AAAA")).toBe(false);
        expect(isValidInfoLink("ftp://example.com/file")).toBe(false);
        expect(isValidInfoLink("www.example.com")).toBe(false);
        expect(isValidInfoLink("https://")).toBe(false);
        expect(isValidInfoLink("not a url")).toBe(false);
    });

    it("rejects values longer than the backend limit of 2048 code points", () => {
        expect(isValidInfoLink(`https://example.com/${"a".repeat(2000)}`)).toBe(true);
        expect(isValidInfoLink(`https://example.com/${"a".repeat(2100)}`)).toBe(false);
    });

    it("rejects values containing whitespace, matching the backend rule", () => {
        expect(isValidInfoLink("https://example.com/a b")).toBe(false);
        expect(isValidInfoLink("https://example.com/a\u0085b")).toBe(false);
    });
});

describe("normalizeInfoLink", () => {
    it("trims and maps empty values to undefined", () => {
        expect(normalizeInfoLink("  https://wiki.example.com  ")).toBe("https://wiki.example.com");
        expect(normalizeInfoLink("\u0085https://wiki.example.com\u0085")).toBe("https://wiki.example.com");
        expect(normalizeInfoLink("\u0085")).toBeUndefined();
        expect(normalizeInfoLink("")).toBeUndefined();
        expect(normalizeInfoLink("   ")).toBeUndefined();
        expect(normalizeInfoLink(undefined)).toBeUndefined();
        expect(normalizeInfoLink(null)).toBeUndefined();
    });
});
