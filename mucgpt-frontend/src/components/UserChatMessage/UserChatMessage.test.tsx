// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UserChatMessage } from "./UserChatMessage";
import styles from "./UserChatMessage.module.css";

vi.mock("react-i18next", () => ({
    useTranslation: () => ({
        t: (key: string) => key
    })
}));

vi.mock("../MarkdownRenderer/MarkdownRenderer", () => ({
    MarkdownRenderer: ({ children }: { children: string }) => <div>{children}</div>
}));

let currentScrollHeight = 0;
let resizeCallbacks: ResizeObserverCallback[] = [];

class MockResizeObserver {
    private readonly callback: ResizeObserverCallback;

    constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
        resizeCallbacks.push(callback);
    }

    observe() {}
    unobserve() {}
    disconnect() {
        resizeCallbacks = resizeCallbacks.filter(cb => cb !== this.callback);
    }
}

const triggerResize = () => {
    act(() => {
        for (const callback of resizeCallbacks) {
            callback([], {} as ResizeObserver);
        }
    });
};

describe("UserChatMessage", () => {
    const originalScrollHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight");
    const originalResizeObserver = globalThis.ResizeObserver;

    beforeEach(() => {
        currentScrollHeight = 0;
        resizeCallbacks = [];
        Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
            configurable: true,
            get: () => currentScrollHeight
        });
        const originalGetComputedStyle = window.getComputedStyle.bind(window);
        vi.spyOn(window, "getComputedStyle").mockImplementation((elt, pseudoElt) => {
            const style = originalGetComputedStyle(elt, pseudoElt);
            return new Proxy(style, {
                get(target, prop) {
                    if (prop === "lineHeight") return "22px";
                    if (prop === "fontSize") return "16px";
                    const value = Reflect.get(target, prop);
                    return typeof value === "function" ? value.bind(target) : value;
                }
            });
        });
        globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
    });

    afterEach(() => {
        if (originalScrollHeight) {
            Object.defineProperty(HTMLElement.prototype, "scrollHeight", originalScrollHeight);
        }
        globalThis.ResizeObserver = originalResizeObserver;
        vi.restoreAllMocks();
    });

    it("does not collapse short or medium messages below the threshold", () => {
        currentScrollHeight = 154; // 7 lines at 22px
        render(<UserChatMessage message="Mittellange Nachricht" />);

        expect(screen.queryByRole("button")).not.toBeInTheDocument();
        const content = screen.getByText("Mittellange Nachricht").parentElement;
        expect(content).not.toHaveClass(styles.collapsed);
    });

    it("automatically collapses long messages and toggles expansion on click", async () => {
        const user = userEvent.setup();
        currentScrollHeight = 220; // > 7.5 * 22px
        render(<UserChatMessage message="Sehr lange Nachricht mit vielen Zeilen" />);

        const toggle = screen.getByRole("button", { name: "components.user_message.show_more" });
        expect(toggle).toHaveAttribute("aria-expanded", "false");

        const contentId = toggle.getAttribute("aria-controls");
        expect(contentId).toBeTruthy();
        const content = document.getElementById(contentId!);
        expect(content).toHaveClass(styles.collapsed);

        await user.click(toggle);

        const collapseButton = screen.getByRole("button", { name: "components.user_message.show_less" });
        expect(collapseButton).toHaveAttribute("aria-expanded", "true");
        expect(content).not.toHaveClass(styles.collapsed);

        await user.click(collapseButton);

        expect(screen.getByRole("button", { name: "components.user_message.show_more" })).toHaveAttribute("aria-expanded", "false");
        expect(content).toHaveClass(styles.collapsed);
    });

    it("resets expanded state when the message prop changes", async () => {
        const user = userEvent.setup();
        currentScrollHeight = 180;
        const { rerender } = render(<UserChatMessage message="Erste lange Nachricht" />);

        await user.click(screen.getByRole("button", { name: "components.user_message.show_more" }));
        expect(screen.getByRole("button", { name: "components.user_message.show_less" })).toHaveAttribute("aria-expanded", "true");

        rerender(<UserChatMessage message="Zweite lange Nachricht" />);
        expect(screen.getByRole("button", { name: "components.user_message.show_more" })).toHaveAttribute("aria-expanded", "false");
    });

    it("updates collapsibility when the container resizes", () => {
        currentScrollHeight = 66;
        render(<UserChatMessage message="Nachricht die bei schmalerem Fenster umbricht" />);
        expect(screen.queryByRole("button")).not.toBeInTheDocument();

        currentScrollHeight = 220;
        triggerResize();
        expect(screen.getByRole("button", { name: "components.user_message.show_more" })).toBeInTheDocument();

        currentScrollHeight = 66;
        triggerResize();
        expect(screen.queryByRole("button")).not.toBeInTheDocument();
    });
});
