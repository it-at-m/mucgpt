// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssistantStateCallout } from "./AssistantStateCallout";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const exportLabel = "components.assistantsettingsdrawer.export";

afterEach(() => {
    cleanup();
});

describe("AssistantStateCallout export action", () => {
    it("offers export for local assistants", async () => {
        const user = userEvent.setup();
        const onExport = vi.fn();
        render(<AssistantStateCallout state="local" context="details" onExport={onExport} />);

        await user.click(screen.getByRole("button", { name: exportLabel }));

        expect(onExport).toHaveBeenCalledTimes(1);
    });

    it("omits export when no handler is provided", () => {
        render(<AssistantStateCallout state="local" context="details" />);

        expect(screen.queryByRole("button", { name: exportLabel })).not.toBeInTheDocument();
    });

    it("ignores export for other assistant states", () => {
        render(<AssistantStateCallout state="deleted" context="details" onExport={vi.fn()} />);

        expect(screen.queryByRole("button", { name: exportLabel })).not.toBeInTheDocument();
    });
});
