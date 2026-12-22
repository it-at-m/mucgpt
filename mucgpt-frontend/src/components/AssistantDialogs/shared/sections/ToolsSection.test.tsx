// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { ToolBase, ToolInfo, ToolListResponse } from "../../../../api";
import { ToolsSection } from "./ToolsSection";

const { refreshTools, loading } = vi.hoisted(() => ({ refreshTools: vi.fn(), loading: { current: false } }));

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../../../ToolsProvider", () => ({ useToolsContext: () => ({ refreshTools, isLoading: loading.current }) }));

const availableTools: ToolListResponse = {
    tools: [{ id: "search", name: "Search", description: "", mcp_group: "Knowledge" }]
};
const selectedToolAssociations: ToolBase[] = [
    { id: "search", config: { mode: "full" } },
    { id: "disabled", config: { scope: "restricted" } }
];
const selectedTools: ToolInfo[] = [availableTools.tools[0], { id: "disabled", name: "disabled", description: "" }];

beforeEach(() => {
    loading.current = false;
    refreshTools.mockReset();
});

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

it("shows only loading feedback during the initial inventory load", () => {
    loading.current = true;
    render(<ToolsSection selectedTools={[]} selectedToolAssociations={[]} onToolsChange={vi.fn()} />);

    expect(screen.getByText("common.loading")).toBeInTheDocument();
    expect(screen.queryByText("components.toolsselector.none")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Knowledge" })).not.toBeInTheDocument();
});

it("keeps the focused tool list mounted during a background refresh", () => {
    const onToolsChange = vi.fn();
    const props = { selectedTools, selectedToolAssociations, availableTools, onToolsChange };
    const { rerender } = render(<ToolsSection {...props} />);
    const checkbox = screen.getByRole("checkbox", { name: "Knowledge" });
    checkbox.focus();
    expect(document.activeElement).toBe(checkbox);

    loading.current = true;
    rerender(<ToolsSection {...props} />);

    expect(screen.getByText("common.loading")).toBeInTheDocument();
    expect(screen.queryByText("components.toolsselector.none")).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Knowledge" })).toBe(checkbox);
    expect(document.activeElement).toBe(checkbox);
    expect(onToolsChange).not.toHaveBeenCalled();

    loading.current = false;
    rerender(<ToolsSection {...props} />);

    expect(screen.getByRole("checkbox", { name: "Knowledge" })).toBeInTheDocument();
    expect(onToolsChange).not.toHaveBeenCalled();
});
