// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { useUploadConfirmation } from "./useUploadConfirmation";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

let createConfirmation: ReturnType<typeof useUploadConfirmation>["createConfirmation"];

const Harness = ({ scope }: { scope?: string }) => {
    const confirmation = useUploadConfirmation(scope);
    createConfirmation = confirmation.createConfirmation;
    return confirmation.dialog;
};

beforeEach(() => vi.clearAllMocks());

it("cancels the visible confirmation and advances to the next upload", async () => {
    render(<Harness />);
    const first = new AbortController();
    const second = new AbortController();
    let firstDecision!: Promise<boolean>;
    let secondDecision!: Promise<boolean>;
    act(() => {
        firstDecision = createConfirmation(first.signal)("first.txt", []);
        secondDecision = createConfirmation(second.signal)("second.txt", []);
    });
    expect(screen.getByText(/first\.txt/)).toBeInTheDocument();

    act(() => first.abort());
    await expect(firstDecision).resolves.toBe(false);
    expect(screen.getByText(/second\.txt/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "document_library.save_document" }));
    await expect(secondDecision).resolves.toBe(true);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("cancels a queued confirmation without affecting the visible one", async () => {
    render(<Harness />);
    const second = new AbortController();
    let firstDecision!: Promise<boolean>;
    let secondDecision!: Promise<boolean>;
    act(() => {
        firstDecision = createConfirmation()("first.txt", []);
        secondDecision = createConfirmation(second.signal)("second.txt", []);
    });

    act(() => second.abort());
    await expect(secondDecision).resolves.toBe(false);
    expect(screen.getByText(/first\.txt/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "common.cancel" }));
    await expect(firstDecision).resolves.toBe(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("does not display confirmation for an already cancelled upload", async () => {
    render(<Harness />);
    const controller = new AbortController();
    controller.abort();

    await expect(createConfirmation(controller.signal)("cancelled.txt", [])).resolves.toBe(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("removes abort listeners when a decision is made, the scope changes, or the component unmounts", async () => {
    const { rerender, unmount } = render(<Harness scope="first" />);
    const decided = new AbortController();
    const pending = new AbortController();
    const onDecidedRemove = vi.spyOn(decided.signal, "removeEventListener");
    const onPendingRemove = vi.spyOn(pending.signal, "removeEventListener");
    let decidedPromise!: Promise<boolean>;
    let pendingPromise!: Promise<boolean>;
    const oldConfirmation = createConfirmation();
    act(() => {
        decidedPromise = createConfirmation(decided.signal)("decided.txt", []);
        pendingPromise = createConfirmation(pending.signal)("pending.txt", []);
    });

    fireEvent.click(screen.getByRole("button", { name: "document_library.save_document" }));
    await expect(decidedPromise).resolves.toBe(true);
    expect(onDecidedRemove).toHaveBeenCalledWith("abort", expect.any(Function));

    rerender(<Harness scope="second" />);
    await expect(pendingPromise).resolves.toBe(false);
    expect(onPendingRemove).toHaveBeenCalledWith("abort", expect.any(Function));
    await expect(oldConfirmation("old.txt", [])).resolves.toBe(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const last = new AbortController();
    const onLastRemove = vi.spyOn(last.signal, "removeEventListener");
    let lastPromise!: Promise<boolean>;
    act(() => {
        lastPromise = createConfirmation(last.signal)("last.txt", []);
    });
    unmount();
    await expect(lastPromise).resolves.toBe(false);
    expect(onLastRemove).toHaveBeenCalledWith("abort", expect.any(Function));
});
