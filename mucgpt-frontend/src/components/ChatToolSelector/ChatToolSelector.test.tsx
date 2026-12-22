// @vitest-environment jsdom
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getTools } from "../../api/core-client";
import { type ToolListResponse } from "../../api/models";
import { LanguageContext } from "../../components/LanguageSelector/LanguageContextProvider";
import { ToolsProvider, useToolsContext } from "../../components/ToolsProvider/ToolsContextProvider";
import { ChatToolSelector } from "./ChatToolSelector";

vi.mock("../../api/core-client", () => ({ getTools: vi.fn() }));

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const tools: ToolListResponse = {
    tools: [
        { id: "lookup", name: "Lookup", description: "", mcp_group: "Knowledge base" },
        { id: "export", name: "Export", description: "", mcp_group: "Knowledge base" },
        { id: "brainstorm", name: "Brainstorm", description: "" }
    ]
};

const Harness = ({ initialSelection }: { initialSelection: string[] }) => {
    const [selectedTools, setSelectedTools] = useState(initialSelection);
    const { tools: availableTools, isLoading } = useToolsContext();

    return (
        <>
            <output data-testid="tools-loading">{String(isLoading)}</output>
            {availableTools && <ChatToolSelector tools={availableTools} selectedTools={selectedTools} setSelectedTools={setSelectedTools} />}
            <output data-testid="selected-tools">{selectedTools.join(",")}</output>
        </>
    );
};

const TestToolsProvider = ({ children }: { children: ReactNode }) => {
    const [language, setLanguage] = useState("DE");

    return (
        <LanguageContext.Provider value={{ language, setLanguage }}>
            <ToolsProvider>{children}</ToolsProvider>
            <button onClick={() => setLanguage("EN")}>Change language</button>
        </LanguageContext.Provider>
    );
};

const renderHarness = async (initialSelection: string[] = []) => {
    const result = render(
        <TestToolsProvider>
            <Harness initialSelection={initialSelection} />
        </TestToolsProvider>
    );

    await waitFor(() => expect(screen.getByTestId("tools-loading")).toHaveTextContent("false"));
    return result;
};

const inventoryWithGroup = (id: string, group: string): ToolListResponse => ({
    tools: [{ id, name: id, description: "", mcp_group: group }]
});

const selectorButton = () => screen.getByRole("button", { name: /components\.questioninput/ });

beforeEach(() => {
    vi.mocked(getTools).mockReset().mockResolvedValue(tools);
});

describe("ChatToolSelector", () => {
    it("refreshes the tool inventory when the selector opens", async () => {
        const user = userEvent.setup();
        await renderHarness();

        await user.click(selectorButton());
        expect(await screen.findByRole("menuitemcheckbox", { name: "Knowledge base" })).toBeInTheDocument();

        expect(getTools).toHaveBeenCalledTimes(2);
    });

    it("waits for the current refresh when an older language refresh finishes first", async () => {
        const user = userEvent.setup();
        let finishGermanRefresh!: (inventory: ToolListResponse) => void;
        let finishEnglishRefresh!: (inventory: ToolListResponse) => void;
        vi.mocked(getTools)
            .mockResolvedValueOnce(inventoryWithGroup("initial", "Initial inventory"))
            .mockImplementationOnce(() => new Promise(resolve => (finishGermanRefresh = resolve)))
            .mockImplementationOnce(() => new Promise(resolve => (finishEnglishRefresh = resolve)));
        await renderHarness();

        await user.click(selectorButton());
        await waitFor(() => expect(screen.getByTestId("tools-loading")).toHaveTextContent("true"));
        await user.click(screen.getByRole("button", { name: "Change language" }));
        await waitFor(() => expect(getTools).toHaveBeenCalledTimes(3));

        await act(async () => {
            finishGermanRefresh(inventoryWithGroup("german", "German inventory"));
        });
        expect(screen.queryByRole("menuitemcheckbox", { name: "Initial inventory" })).not.toBeInTheDocument();

        await act(async () => {
            finishEnglishRefresh(inventoryWithGroup("english", "English inventory"));
        });
        expect(await screen.findByRole("menuitemcheckbox", { name: "English inventory" })).toBeInTheDocument();
    });

    it("preserves a partial group selection when toggling an unrelated entry", async () => {
        const user = userEvent.setup();
        await renderHarness(["lookup"]);

        await user.click(selectorButton());
        await user.click(screen.getByRole("menuitemcheckbox", { name: "Brainstorm" }));

        expect(screen.getByTestId("selected-tools")).toHaveTextContent("lookup,brainstorm");
        expect(screen.getByTestId("selected-tools")).not.toHaveTextContent("export");
    });

    it("selects every member when a group is toggled", async () => {
        const user = userEvent.setup();
        await renderHarness(["brainstorm"]);

        await user.click(selectorButton());
        await user.click(screen.getByRole("menuitemcheckbox", { name: "Knowledge base" }));

        expect(screen.getByTestId("selected-tools")).toHaveTextContent("brainstorm,lookup,export");
    });

    it("preserves selected ids that are absent from the current inventory", async () => {
        const user = userEvent.setup();
        await renderHarness(["retired-tool"]);

        await user.click(selectorButton());
        await user.click(screen.getByRole("menuitemcheckbox", { name: "Brainstorm" }));

        expect(screen.getByTestId("selected-tools")).toHaveTextContent("retired-tool,brainstorm");
    });
});
