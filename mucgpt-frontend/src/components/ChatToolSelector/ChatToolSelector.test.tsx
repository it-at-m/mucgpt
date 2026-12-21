// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { type ToolListResponse } from "../../api/models";
import { ChatToolSelector } from "./ChatToolSelector";

const { refreshTools } = vi.hoisted(() => ({ refreshTools: vi.fn(() => Promise.resolve()) }));

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../../components/ToolsProvider", () => ({ useToolsContext: () => ({ refreshTools }) }));

const tools: ToolListResponse = {
    tools: [
        { id: "lookup", name: "Lookup", description: "", mcp_group: "Knowledge base" },
        { id: "export", name: "Export", description: "", mcp_group: "Knowledge base" },
        { id: "brainstorm", name: "Brainstorm", description: "" }
    ]
};

const Harness = ({ initialSelection }: { initialSelection: string[] }) => {
    const [selectedTools, setSelectedTools] = useState(initialSelection);

    return (
        <>
            <ChatToolSelector tools={tools} selectedTools={selectedTools} setSelectedTools={setSelectedTools} />
            <output data-testid="selected-tools">{selectedTools.join(",")}</output>
        </>
    );
};

describe("ChatToolSelector", () => {
    it("refreshes the tool inventory when the selector opens", async () => {
        const user = userEvent.setup();
        refreshTools.mockClear();
        render(<Harness initialSelection={[]} />);

        await user.click(screen.getByRole("button"));

        expect(refreshTools).toHaveBeenCalledOnce();
    });

    it("waits for the inventory refresh before exposing selector entries", async () => {
        const user = userEvent.setup();
        let finishRefresh!: () => void;
        refreshTools.mockReturnValueOnce(new Promise<void>(resolve => (finishRefresh = resolve)));
        render(<Harness initialSelection={[]} />);

        await user.click(screen.getByRole("button"));

        expect(screen.queryByRole("menuitemcheckbox", { name: "Knowledge base" })).not.toBeInTheDocument();
        finishRefresh();
        expect(await screen.findByRole("menuitemcheckbox", { name: "Knowledge base" })).toBeInTheDocument();
    });

    it("preserves a partial group selection when toggling an unrelated entry", async () => {
        const user = userEvent.setup();
        render(<Harness initialSelection={["lookup"]} />);

        await user.click(screen.getByRole("button"));
        await user.click(screen.getByRole("menuitemcheckbox", { name: "Brainstorm" }));

        expect(screen.getByTestId("selected-tools")).toHaveTextContent("lookup,brainstorm");
        expect(screen.getByTestId("selected-tools")).not.toHaveTextContent("export");
    });

    it("selects every member when a group is toggled", async () => {
        const user = userEvent.setup();
        render(<Harness initialSelection={["brainstorm"]} />);

        await user.click(screen.getByRole("button"));
        await user.click(screen.getByRole("menuitemcheckbox", { name: "Knowledge base" }));

        expect(screen.getByTestId("selected-tools")).toHaveTextContent("brainstorm,lookup,export");
    });

    it("preserves selected ids that are absent from the current inventory", async () => {
        const user = userEvent.setup();
        render(<Harness initialSelection={["retired-tool"]} />);

        await user.click(screen.getByRole("button"));
        await user.click(screen.getByRole("menuitemcheckbox", { name: "Brainstorm" }));

        expect(screen.getByTestId("selected-tools")).toHaveTextContent("retired-tool,brainstorm");
    });
});
