// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { type ToolInfo, type ToolListResponse } from "../../api/models";
import { ToolsSelectorContent } from "./ToolsSelector";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const tools: ToolListResponse = {
    tools: [
        { id: "lookup", name: "Lookup", description: "", mcp_group: "Knowledge base" },
        { id: "export", name: "Export", description: "", mcp_group: "Knowledge base" },
        { id: "brainstorm", name: "Brainstorm", description: "" }
    ]
};

const Harness = ({ initialSelection }: { initialSelection: ToolInfo[] }) => {
    const [selectedTools, setSelectedTools] = useState(initialSelection);

    return (
        <>
            <ToolsSelectorContent tools={tools} selectedTools={selectedTools} onSelectionChange={setSelectedTools} showActions={false} />
            <output data-testid="selected-tools">{selectedTools.map(tool => tool.id).join(",")}</output>
        </>
    );
};

describe("ToolsSelectorContent", () => {
    it("selects every group member while retaining selections from other entries", async () => {
        const user = userEvent.setup();
        render(<Harness initialSelection={[tools.tools[2]]} />);

        await user.click(screen.getByRole("checkbox", { name: "Knowledge base" }));

        expect(screen.getByTestId("selected-tools")).toHaveTextContent("lookup,export,brainstorm");
    });

    it("removes every group member while retaining selections from other entries", async () => {
        const user = userEvent.setup();
        render(<Harness initialSelection={tools.tools} />);

        await user.click(screen.getByRole("checkbox", { name: "Knowledge base" }));

        expect(screen.getByTestId("selected-tools")).toHaveTextContent("brainstorm");
    });

    it("preserves selected tools that are currently unavailable when toggling a visible group", async () => {
        const user = userEvent.setup();
        const unavailableTool: ToolInfo = { id: "retired", name: "retired", description: "" };
        render(<HarnessWithInventory initialSelection={[tools.tools[0], unavailableTool]} />);

        await user.click(screen.getByRole("checkbox", { name: "Knowledge base" }));

        expect(screen.getByTestId("selected-tools")).toHaveTextContent("retired");
        expect(screen.getByTestId("selected-tools")).not.toHaveTextContent("lookup");
    });

    it("preserves unavailable selections when selecting all available tools", async () => {
        const user = userEvent.setup();
        const unavailableTool: ToolInfo = { id: "retired", name: "retired", description: "" };
        render(<HarnessWithInventory initialSelection={[unavailableTool]} showActions />);

        await user.click(screen.getByRole("button", { name: "components.toolsselector.select_all" }));

        expect(screen.getByTestId("selected-tools")).toHaveTextContent("lookup,export,retired");
    });
});

const HarnessWithInventory = ({ initialSelection, showActions = false }: { initialSelection: ToolInfo[]; showActions?: boolean }) => {
    const [selectedTools, setSelectedTools] = useState(initialSelection);

    return (
        <>
            <ToolsSelectorContent
                tools={{ tools: [tools.tools[0], tools.tools[1]] }}
                selectedTools={selectedTools}
                onSelectionChange={setSelectedTools}
                showActions={showActions}
            />
            <output data-testid="selected-tools">{selectedTools.map(tool => tool.id).join(",")}</output>
        </>
    );
};
