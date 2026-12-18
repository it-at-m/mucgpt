// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useCallback, useRef } from "react";
import { afterEach, expect, it } from "vitest";

import { requestComposerFocus, useComposerFocusRequest } from "./composerFocus";

const Composer = ({ disabled = false }: { disabled?: boolean }) => {
    const ref = useRef<HTMLTextAreaElement>(null);
    const focus = useCallback(() => ref.current?.focus(), []);
    useComposerFocusRequest(focus, !disabled);
    return <textarea ref={ref} aria-label="composer" disabled={disabled} />;
};

// Requests outlive a test until a key is pressed.
afterEach(() => {
    fireEvent.keyDown(document.body, { key: "Shift" });
});

const Page = ({ composerKey }: { composerKey?: string }) => (
    <>
        <button>elsewhere</button>
        {composerKey && <Composer key={composerKey} />}
    </>
);

it("focuses the composer that the page shows once it has started the new chat", () => {
    const { rerender } = render(<Page composerKey="running-chat" />);
    screen.getByRole("button").focus();

    act(() => requestComposerFocus());
    expect(screen.getByRole("textbox")).toHaveFocus();

    rerender(<Page composerKey="empty-chat" />);
    expect(screen.getByRole("textbox")).toHaveFocus();
});

it("focuses a composer that mounts after the navigation", () => {
    const { rerender } = render(<Page />);

    act(() => requestComposerFocus());
    rerender(<Page composerKey="new-chat" />);

    expect(screen.getByRole("textbox")).toHaveFocus();
});

it("lets the user take over once they press a key", () => {
    const { rerender } = render(<Page />);

    act(() => requestComposerFocus());
    fireEvent.keyDown(document.body, { key: "Tab" });
    rerender(<Page composerKey="new-chat" />);

    expect(screen.getByRole("textbox")).not.toHaveFocus();
});

it("does not retry after the user takes over while the composer is disabled", () => {
    const { rerender } = render(
        <>
            <button>elsewhere</button>
            <Composer disabled />
        </>
    );
    screen.getByRole("button").focus();
    act(() => requestComposerFocus());
    fireEvent.pointerDown(screen.getByRole("button"));

    rerender(
        <>
            <button>elsewhere</button>
            <Composer />
        </>
    );
    expect(screen.getByRole("textbox")).not.toHaveFocus();
});
