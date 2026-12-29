// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ErrorDetails } from "./ErrorDetails";

const t = vi.hoisted(() => vi.fn((key: string) => key));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t }) }));

describe("ErrorDetails copy status", () => {
    const writeText = vi.fn();

    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    const renderDetails = () => {
        vi.stubGlobal("navigator", { clipboard: { writeText } });
        return render(<ErrorDetails details="exception: something failed" />);
    };

    const openDialog = async (user: ReturnType<typeof userEvent.setup>) => {
        await user.click(await screen.findByRole("button", { name: "common.errors.provider.details" }));
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByText(/something failed/)).toBeInTheDocument();
        return dialog;
    };

    it("resets a failed copy when the dialog closes via the close button", async () => {
        const user = userEvent.setup();
        writeText.mockRejectedValue(new Error("clipboard unavailable"));
        renderDetails();

        await openDialog(user);
        await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "common.errors.provider.copy_details" }));
        expect(screen.getByRole("button", { name: "common.errors.provider.details_copy_failed" })).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: "common.errors.provider.close_details" }));
        await openDialog(user);
        expect(screen.getByRole("button", { name: "common.errors.provider.copy_details" })).toBeInTheDocument();
    });

    it("resets a failed copy when the dialog closes via escape", async () => {
        const user = userEvent.setup();
        writeText.mockRejectedValue(new Error("clipboard unavailable"));
        renderDetails();

        const dialog = await openDialog(user);
        await user.click(within(dialog).getByRole("button", { name: "common.errors.provider.copy_details" }));
        expect(screen.getByRole("button", { name: "common.errors.provider.details_copy_failed" })).toBeInTheDocument();

        await user.keyboard("{Escape}");
        await openDialog(user);
        expect(screen.getByRole("button", { name: "common.errors.provider.copy_details" })).toBeInTheDocument();
    });

    it("shows the copied confirmation and returns to idle", async () => {
        const user = userEvent.setup();
        writeText.mockResolvedValue(undefined);
        renderDetails();

        const dialog = await openDialog(user);
        await user.click(within(dialog).getByRole("button", { name: "common.errors.provider.copy_details" }));
        expect(screen.getByRole("button", { name: "common.errors.provider.details_copied" })).toBeInTheDocument();
        expect(writeText).toHaveBeenCalledWith("exception: something failed");
    });
});
