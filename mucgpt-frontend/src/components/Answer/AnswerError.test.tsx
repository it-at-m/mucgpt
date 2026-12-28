// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AnswerError } from "./AnswerError";
import { ChatProviderError } from "../../utils/providerError";

const t = vi.hoisted(() => vi.fn((key: string) => key));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t }) }));

describe("AnswerError details dialog", () => {
    const detail = "exception: openai.InternalServerError\nbody: {..secret..}";
    const error = new ChatProviderError("server_error", detail, undefined, 500);
    const writeText = vi.fn();

    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    const renderClosedError = () => {
        vi.stubGlobal("navigator", { clipboard: { writeText } });
        return render(<AnswerError error={error} />);
    };

    it("shows technical details only inside the opened dialog", async () => {
        const user = userEvent.setup();
        renderClosedError();

        expect(screen.getByText("common.errors.provider.server_error")).toBeInTheDocument();
        expect(t).toHaveBeenCalledWith("common.errors.provider.server_error", { documents: "document_library.nav_label" });
        expect(screen.queryByText(/secret/)).not.toBeInTheDocument();

        await user.click(await screen.findByRole("button", { name: "common.errors.provider.details" }));
        // Tabster updates modal accessibility asynchronously after focus settles.
        await new Promise(resolve => setTimeout(resolve, 400));
        const dialog = await screen.findByRole("dialog");
        expect(dialog.contains(document.activeElement)).toBe(true);
        expect(within(dialog).getByText(/secret/)).toBeInTheDocument();
        expect(within(dialog).getByText(/HTTP status: 500/)).toBeInTheDocument();
    });

    it("confirms a successful copy", async () => {
        const user = userEvent.setup();
        writeText.mockResolvedValue(undefined);
        renderClosedError();

        await user.click(await screen.findByRole("button", { name: "common.errors.provider.details" }));
        await user.click(screen.getByRole("button", { name: "common.errors.provider.copy_details" }));

        expect(writeText).toHaveBeenCalledWith(expect.stringContaining("secret"));
        expect(screen.getByRole("button", { name: "common.errors.provider.details_copied" })).toBeInTheDocument();
    });

    it("shows feedback when copying fails", async () => {
        const user = userEvent.setup();
        writeText.mockRejectedValueOnce(new Error("clipboard unavailable"));
        renderClosedError();

        await user.click(await screen.findByRole("button", { name: "common.errors.provider.details" }));
        await user.click(screen.getByRole("button", { name: "common.errors.provider.copy_details" }));

        expect(screen.getByRole("button", { name: "common.errors.provider.details_copy_failed" })).toBeInTheDocument();
    });

    it("resets a failed copy when the dialog closes via the close button", async () => {
        const user = userEvent.setup();
        writeText.mockRejectedValue(new Error("clipboard unavailable"));
        renderClosedError();

        await user.click(await screen.findByRole("button", { name: "common.errors.provider.details" }));
        await user.click(screen.getByRole("button", { name: "common.errors.provider.copy_details" }));
        expect(screen.getByRole("button", { name: "common.errors.provider.details_copy_failed" })).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: "common.errors.provider.close_details" }));
        await user.click(await screen.findByRole("button", { name: "common.errors.provider.details" }));

        expect(screen.getByRole("button", { name: "common.errors.provider.copy_details" })).toBeInTheDocument();
    });

    it("resets a failed copy when the dialog closes via escape", async () => {
        const user = userEvent.setup();
        writeText.mockRejectedValue(new Error("clipboard unavailable"));
        renderClosedError();

        await user.click(await screen.findByRole("button", { name: "common.errors.provider.details" }));
        await user.click(screen.getByRole("button", { name: "common.errors.provider.copy_details" }));
        expect(screen.getByRole("button", { name: "common.errors.provider.details_copy_failed" })).toBeInTheDocument();

        await user.keyboard("{Escape}");
        await user.click(await screen.findByRole("button", { name: "common.errors.provider.details" }));

        expect(screen.getByRole("button", { name: "common.errors.provider.copy_details" })).toBeInTheDocument();
    });
});
