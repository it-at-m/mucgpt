// @vitest-environment jsdom

import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssistantInfoLinkButton } from "./AssistantInfoLinkButton";
import { ConfigContext } from "../../context/ConfigContext";
import { DEFAULT_APP_CONFIG } from "../../constants";
import { allowForSession, dismissExternalLink, useExternalLinkRequest } from "../MarkdownRenderer/externalLinkGuard";

vi.mock("react-i18next", () => ({
    useTranslation: () => ({ t: (key: string, params?: Record<string, string>) => (params ? `${key}:${params.name}` : key) })
}));

const renderButton = (href: string, allowedDomains: string[] = []) =>
    render(
        <ConfigContext.Provider value={{ ...DEFAULT_APP_CONFIG, allowed_link_domains: allowedDomains }}>
            <AssistantInfoLinkButton href={href} assistantName="My Assistant" />
        </ConfigContext.Provider>
    );

describe("AssistantInfoLinkButton", () => {
    beforeEach(() => {
        window.open = vi.fn();
        dismissExternalLink();
    });

    afterEach(() => {
        dismissExternalLink();
    });

    it("renders an icon-only link with an accessible name", () => {
        renderButton("https://trusted.example.com/info");
        const link = screen.getByRole("link");
        expect(link.getAttribute("aria-label")).toBe("common.info_link_button_label:My Assistant");
        expect(link.getAttribute("target")).toBe("_blank");
        expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    });

    it("opens allowlisted hosts directly in a new tab without confirmation", () => {
        const { result } = renderHook(() => useExternalLinkRequest());
        renderButton("https://trusted.example.com/info?q=1", ["trusted.example.com"]);
        fireEvent.click(screen.getByRole("link"));
        // The anchor's default behavior is untouched (jsdom does not navigate); no confirmation dialog appears.
        expect(result.current.url).toBeNull();
    });

    it("asks for confirmation before opening non-allowlisted hosts", async () => {
        const { result } = renderHook(() => useExternalLinkRequest());
        renderButton("https://foreign.example.com/info?private=1", ["trusted.example.com"]);
        fireEvent.click(screen.getByRole("link"));
        await waitFor(() => expect(result.current).toEqual({ url: "https://foreign.example.com/info", strippedParams: true }));
        // Still nothing opened directly.
        expect(window.open).not.toHaveBeenCalled();
    });

    it("guards middle-click but leaves right-click alone", () => {
        const { result } = renderHook(() => useExternalLinkRequest());
        renderButton("https://aux-info.example.com/info");
        const link = screen.getByRole("link");
        const right = new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 2 });
        fireEvent(link, right);
        expect(right.defaultPrevented).toBe(false);
        expect(result.current.url).toBeNull();
        const middle = new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 });
        fireEvent(link, middle);
        expect(middle.defaultPrevented).toBe(true);
        expect(result.current.url).toBe("https://aux-info.example.com/info");
    });

    it("opens directly once the URL was allowed for the session", () => {
        const href = "https://foreign.example.com/info";
        allowForSession(href);
        renderButton(href, ["trusted.example.com"]);
        const link = screen.getByRole("link");
        const event = new MouseEvent("click", { bubbles: true, cancelable: true });
        link.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
    });

    it("renders nothing for blocked destinations", () => {
        const { container } = renderButton("javascript:alert(1)");
        expect(container).toBeEmptyDOMElement();
    });

    it("shows a custom tooltip on focus, e.g. the raw URL in the admin view", async () => {
        render(
            <ConfigContext.Provider value={{ ...DEFAULT_APP_CONFIG, allowed_link_domains: [] }}>
                <AssistantInfoLinkButton
                    href="https://trusted.example.com/info"
                    assistantName="My Assistant"
                    tooltipContent="https://trusted.example.com/info"
                />
            </ConfigContext.Provider>
        );
        fireEvent.focus(screen.getByRole("link"));
        const tooltip = await screen.findByRole("tooltip");
        expect(tooltip.textContent).toBe("https://trusted.example.com/info");
    });
});
