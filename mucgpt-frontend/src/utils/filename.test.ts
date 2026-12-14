import { describe, expect, it } from "vitest";

import { sanitizeFilename, sanitizeFilenamePart } from "./filename";

describe("sanitizeFilenamePart", () => {
    it("keeps safe names", () => {
        expect(sanitizeFilenamePart("Kita Gebühren 2026")).toBe("Kita Gebühren 2026");
    });

    it("keeps Unicode-only names", () => {
        expect(sanitizeFilenamePart("Звіт")).toBe("Звіт");
        expect(sanitizeFilenamePart("Été")).toBe("Été");
    });

    it("replaces forbidden characters", () => {
        expect(sanitizeFilenamePart('a/b\\c:d*e?f"g<h>i|j.k')).toBe("a_b_c_d_e_f_g_h_i_j_k");
    });

    it("trims whitespace", () => {
        expect(sanitizeFilenamePart("  Titel  ")).toBe("Titel");
    });

    it("returns empty for names without usable characters", () => {
        expect(sanitizeFilenamePart("///")).toBe("");
        expect(sanitizeFilenamePart("___")).toBe("");
        expect(sanitizeFilenamePart("   ")).toBe("");
        expect(sanitizeFilenamePart("???")).toBe("");
        expect(sanitizeFilenamePart("🦆🦆")).toBe("");
    });
});

describe("sanitizeFilename", () => {
    it("falls back when nothing usable remains", () => {
        expect(sanitizeFilename("///", "canvas")).toBe("canvas");
        expect(sanitizeFilename("Bericht", "canvas")).toBe("Bericht");
        expect(sanitizeFilename("Звіт", "canvas")).toBe("Звіт");
    });
});
