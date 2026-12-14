// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { AdminAssistantStateDialog, type AdminAssistantStateDialogProps } from "./AdminAssistantStateDialog";

vi.mock("react-i18next", () => ({
    useTranslation: () => ({ t: (key: string) => key })
}));

const renderDialog = (overrides: Partial<AdminAssistantStateDialogProps> = {}) => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(
        <AdminAssistantStateDialog
            open
            assistantId="a-1"
            assistantName="Example assistant"
            targetState="inactive"
            onClose={onClose}
            onConfirm={onConfirm}
            {...overrides}
        />
    );
    return { onConfirm, onClose };
};

describe("AdminAssistantStateDialog", () => {
    it("blocks the decision until a reason is entered", async () => {
        const { onConfirm } = renderDialog();

        await userEvent.click(screen.getByRole("button", { name: "admin.assistants.deactivate" }));

        expect(onConfirm).not.toHaveBeenCalled();
        expect(screen.getByText("admin.assistants.state_reason_required")).toBeInTheDocument();
    });

    it("submits the trimmed reason", async () => {
        const { onConfirm } = renderDialog();

        await userEvent.type(screen.getByRole("textbox"), "  Misuse reported  ");
        await userEvent.click(screen.getByRole("button", { name: "admin.assistants.deactivate" }));

        expect(onConfirm).toHaveBeenCalledExactlyOnceWith("Misuse reported");
        expect(screen.queryByText("admin.assistants.state_reason_required")).not.toBeInTheDocument();
    });

    it("explains the deactivation consequence", () => {
        renderDialog();

        expect(screen.getByText("admin.assistants.deactivate_title")).toBeInTheDocument();
        expect(screen.getByText("admin.assistants.deactivate_message")).toBeInTheDocument();
    });

    it("offers reactivation for an inactive assistant", () => {
        renderDialog({ targetState: "active" });

        expect(screen.getByText("admin.assistants.reactivate_title")).toBeInTheDocument();
        expect(screen.getByText("admin.assistants.reactivate_message")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "admin.assistants.reactivate" })).toBeInTheDocument();
    });

    it("keeps the dialog open and shows the request error", () => {
        renderDialog({ error: "The status could not be changed." });

        expect(screen.getByText("The status could not be changed.")).toBeInTheDocument();
    });

    it("disables both actions while saving", () => {
        renderDialog({ isSaving: true });

        expect(screen.getByRole("button", { name: "common.cancel" })).toBeDisabled();
        expect(screen.getByRole("button", { name: "common.loading" })).toBeDisabled();
    });
});
