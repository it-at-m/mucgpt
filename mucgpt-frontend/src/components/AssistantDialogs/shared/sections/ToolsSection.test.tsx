// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import type { ToolBase, ToolInfo, ToolListResponse } from "../../../../api";
import { ToolsSection } from "./ToolsSection";

const { refreshTools } = vi.hoisted(() => ({ refreshTools: vi.fn() }));

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../../../ToolsProvider", () => ({ useToolsContext: () => ({ refreshTools }) }));

const availableTools: ToolListResponse = {
    tools: [{ id: "search", name: "Search", description: "", mcp_group: "Knowledge" }]
};
const selectedToolAssociations: ToolBase[] = [
    { id: "search", config: { mode: "full" } },
    { id: "disabled", config: { scope: "restricted" } }
];
const selectedTools: ToolInfo[] = [availableTools.tools[0], { id: "disabled", name: "disabled", description: "" }];

it("preserves unavailable assistant tools and their configuration when deselecting a visible group", async () => {
    const user = userEvent.setup();
    const onToolsChange = vi.fn();
    render(
        <ToolsSection
            selectedTools={selectedTools}
            selectedToolAssociations={selectedToolAssociations}
            availableTools={availableTools}
            onToolsChange={onToolsChange}
        />
    );

    await user.click(screen.getByRole("checkbox", { name: "Knowledge" }));

    expect(onToolsChange).toHaveBeenCalledWith([{ id: "disabled", config: { scope: "restricted" } }]);
});

it("refreshes tool availability when the assistant tool editor opens", () => {
    refreshTools.mockClear();
    render(<ToolsSection selectedTools={[]} selectedToolAssociations={[]} availableTools={availableTools} onToolsChange={vi.fn()} />);

    expect(refreshTools).toHaveBeenCalledOnce();
});
