// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ComponentProps } from "react";

import { ConfirmationDialog } from "./ConfirmationDialog";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

type DialogProps = ComponentProps<typeof ConfirmationDialog>;

const Harness = (props: Partial<Omit<DialogProps, "open" | "onOpenChange">>) => {
    const [open, setOpen] = useState(false);
    return (
        <main>
            <button onClick={() => setOpen(true)}>Delete chat</button>
            <ConfirmationDialog
                open={open}
                onOpenChange={setOpen}
                onConfirm={() => undefined}
                title="Delete chat?"
                message="This cannot be undone."
                confirmLabel="Delete"
                {...props}
            />
        </main>
    );
};

const openDialog = async (props: Partial<DialogProps> = {}) => {
    const user = userEvent.setup();
    render(<Harness {...props} />);
    await user.click(screen.getByRole("button", { name: "Delete chat" }));
    return user;
};

describe("ConfirmationDialog", () => {
    afterEach(cleanup);

    it("announces a destructive confirmation as alert dialog and focuses the confirm action", async () => {
        await openDialog({ tone: "danger" });

        const dialog = await screen.findByRole("alertdialog", { name: "Delete chat?" });
        expect(dialog).toHaveAccessibleDescription("This cannot be undone.");
        await waitFor(() => expect(screen.getByRole("button", { name: "Delete" })).toHaveFocus());
    });

    it("focuses the confirm action of a regular confirmation", async () => {
        await openDialog();

        expect(await screen.findByRole("dialog", { name: "Delete chat?" })).toBeInTheDocument();
        await waitFor(() => expect(screen.getByRole("button", { name: "Delete" })).toHaveFocus());
    });

    it("cancels on Escape without confirming", async () => {
        const onConfirm = vi.fn();
        const onCancel = vi.fn();
        const user = await openDialog({ tone: "danger", onConfirm, onCancel });
        await screen.findByRole("alertdialog");

        await user.keyboard("{Escape}");

        await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
        expect(onCancel).toHaveBeenCalledTimes(1);
        expect(onConfirm).not.toHaveBeenCalled();
    });

    it("confirms once, closes and returns focus to the trigger", async () => {
        const onConfirm = vi.fn();
        const user = await openDialog({ tone: "danger", onConfirm });

        await user.click(await screen.findByRole("button", { name: "Delete" }));

        await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
        expect(onConfirm).toHaveBeenCalledTimes(1);
        await waitFor(() => expect(screen.getByRole("button", { name: "Delete chat" })).toHaveFocus());
    });

    it("returns focus only once the confirmed action has settled", async () => {
        let finishAction = () => undefined as void;
        const onConfirm = () => new Promise<void>(resolve => (finishAction = resolve));
        const user = await openDialog({ onConfirm });
        await screen.findByRole("dialog");

        await user.click(screen.getByRole("button", { name: "Delete" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        await new Promise(resolve => requestAnimationFrame(resolve));
        expect(screen.getByRole("button", { name: "Delete chat" })).not.toHaveFocus();

        finishAction();
        await waitFor(() => expect(screen.getByRole("button", { name: "Delete chat" })).toHaveFocus());
    });

    it("returns focus right away when a later prompt is cancelled while an earlier action runs", async () => {
        const onConfirm = () => new Promise<void>(() => undefined);
        const user = await openDialog({ onConfirm });
        await user.click(await screen.findByRole("button", { name: "Delete" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

        await user.click(screen.getByRole("button", { name: "Delete chat" }));
        await user.click(await screen.findByRole("button", { name: "common.cancel" }));

        await waitFor(() => expect(screen.getByRole("button", { name: "Delete chat" })).toHaveFocus());
    });

    it("does not confirm while the confirm action is disabled", async () => {
        const onConfirm = vi.fn();
        const user = await openDialog({ onConfirm, confirmDisabled: true });

        await user.click(await screen.findByRole("button", { name: "Delete" }));

        expect(onConfirm).not.toHaveBeenCalled();
        expect(screen.getByRole("dialog")).toBeInTheDocument();
    });
});
