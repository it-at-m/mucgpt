import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

afterEach(() => {
    cleanup();
});

class ResizeObserverMock {
    observe() {}

    unobserve() {}

    disconnect() {}
}

function hasHiddenAncestor(element: HTMLElement | null): boolean {
    for (; element; element = element.parentElement) {
        if (element.hidden || element.style.display === "none") return true;
    }
    return false;
}

if (typeof window !== "undefined") {
    // jsdom has no layout: Tabster requires a visible body and non-null
    // offsetParent to find dialog controls and activate the modal.
    document.body.getBoundingClientRect = () => new DOMRect(0, 0, 1024, 768);
    Object.defineProperty(HTMLElement.prototype, "offsetParent", {
        configurable: true,
        get(this: HTMLElement) {
            if (!this.isConnected || this === document.body || this.style.position === "fixed") return null;
            if (hasHiddenAncestor(this)) return null;
            return this.parentElement;
        }
    });
    // jsdom has no layout; ProseMirror uses these browser APIs when focusing a selection.
    if (!window.Range.prototype.getClientRects) window.Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
    if (!window.Range.prototype.getBoundingClientRect) window.Range.prototype.getBoundingClientRect = () => new DOMRect();
    Object.defineProperty(window, "ResizeObserver", {
        configurable: true,
        writable: true,
        value: ResizeObserverMock
    });

    Object.defineProperty(window, "matchMedia", {
        configurable: true,
        value: (query: string) => ({
            matches: false,
            media: query,
            onchange: null,
            addListener: () => {},
            removeListener: () => {},
            addEventListener: () => {},
            removeEventListener: () => {},
            dispatchEvent: () => false
        })
    });
}
