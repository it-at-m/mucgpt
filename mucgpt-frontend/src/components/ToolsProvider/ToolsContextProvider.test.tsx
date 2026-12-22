// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { getTools } from "../../api/core-client";
import type { ToolListResponse } from "../../api/models";
import { LanguageContext } from "../LanguageSelector/LanguageContextProvider";
import { ToolsProvider, useToolsContext } from "./ToolsContextProvider";

vi.mock("../../api/core-client", () => ({ getTools: vi.fn() }));

const firstInventory: ToolListResponse = { tools: [{ id: "first", name: "First", description: "" }] };
const secondInventory: ToolListResponse = { tools: [{ id: "second", name: "Second", description: "" }] };

const Inventory = () => {
    const { tools, isLoading, refreshTools } = useToolsContext();
    return (
        <>
            <output data-testid="inventory">{tools?.tools.map(tool => tool.id).join(",") ?? "unavailable"}</output>
            <output data-testid="loading">{String(isLoading)}</output>
            <button onClick={() => void refreshTools()}>Refresh tools</button>
        </>
    );
};

const renderProvider = () =>
    render(
        <LanguageContext.Provider value={{ language: "DE", setLanguage: vi.fn() }}>
            <ToolsProvider>
                <Inventory />
            </ToolsProvider>
        </LanguageContext.Provider>
    );

beforeEach(() => vi.mocked(getTools).mockReset());

it("refreshes the user inventory when the browser window regains focus", async () => {
    vi.mocked(getTools).mockResolvedValueOnce(firstInventory).mockResolvedValueOnce(secondInventory);
    renderProvider();
    await waitFor(() => expect(screen.getByTestId("inventory")).toHaveTextContent("first"));

    fireEvent.focus(window);

    await waitFor(() => expect(screen.getByTestId("inventory")).toHaveTextContent("second"));
    expect(getTools).toHaveBeenCalledTimes(2);
});

it("retains the last known inventory when a refresh fails", async () => {
    vi.mocked(getTools).mockResolvedValueOnce(firstInventory).mockRejectedValueOnce(new Error("offline"));
    renderProvider();
    await waitFor(() => expect(screen.getByTestId("inventory")).toHaveTextContent("first"));

    fireEvent.click(screen.getByRole("button", { name: "Refresh tools" }));

    await waitFor(() => expect(screen.getByTestId("loading")).toHaveTextContent("false"));
    expect(screen.getByTestId("inventory")).toHaveTextContent("first");
});

it("settles the initial inventory as empty when its first request fails", async () => {
    vi.mocked(getTools).mockRejectedValueOnce(new Error("offline"));
    renderProvider();

    await waitFor(() => expect(screen.getByTestId("loading")).toHaveTextContent("false"));

    expect(screen.getByTestId("inventory")).toHaveTextContent(/^$/);
});
