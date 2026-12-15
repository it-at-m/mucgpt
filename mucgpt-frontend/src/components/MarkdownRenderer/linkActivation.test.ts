import { beforeEach, describe, expect, it, vi } from "vitest";
import { isAllowedForSession, openExternalUrl, requestExternalLink } from "./externalLinkGuard";
import { handleLinkActivation } from "./linkActivation";

vi.mock("./externalLinkGuard", () => ({
    isAllowedForSession: vi.fn(),
    openExternalUrl: vi.fn(),
    paramsWereStripped: vi.fn(() => true),
    requestExternalLink: vi.fn()
}));

describe("handleLinkActivation", () => {
    const url = "https://example.com/page";
    const options = { rawUrl: `${url}?secret=1` };
    const event = (type: string, button: number) => ({ type, button, preventDefault: vi.fn() });

    beforeEach(() => vi.clearAllMocks());

    it("does not intercept blocked links or non-middle auxiliary clicks", () => {
        const blocked = event("click", 0);
        const right = event("auxclick", 2);
        expect(handleLinkActivation(blocked, "blocked", url, options)).toBe(false);
        expect(handleLinkActivation(right, "sanitized", url, options)).toBe(false);
        expect(blocked.preventDefault).not.toHaveBeenCalled();
        expect(right.preventDefault).not.toHaveBeenCalled();
        expect(requestExternalLink).not.toHaveBeenCalled();
    });

    it("confirms an unapproved sanitized link", () => {
        vi.mocked(isAllowedForSession).mockReturnValue(false);
        const middle = event("auxclick", 1);
        expect(handleLinkActivation(middle, "sanitized", url, options)).toBe(true);
        expect(middle.preventDefault).toHaveBeenCalled();
        expect(requestExternalLink).toHaveBeenCalledWith(url, { strippedParams: true });
    });

    it("leaves allowed anchors to the browser and opens canvas links explicitly", () => {
        vi.mocked(isAllowedForSession).mockReturnValue(true);
        const anchor = event("click", 0);
        expect(handleLinkActivation(anchor, "sanitized", url, options)).toBe(false);
        expect(anchor.preventDefault).not.toHaveBeenCalled();
        const canvas = event("auxclick", 1);
        expect(handleLinkActivation(canvas, "sanitized", url, { ...options, openExplicitly: true })).toBe(true);
        expect(canvas.preventDefault).toHaveBeenCalled();
        expect(openExternalUrl).toHaveBeenCalledWith(url);
    });
});
