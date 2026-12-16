// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import { getAdminMcpSourcesApi, updateAdminMcpSourceToolsApi } from "../../api/core-client";
import { ApiError } from "../../api/fetch-utils";
import type { AdminMCPSourceInfo, AdminMCPSourceListResponse } from "../../api/models";
import { UserContext } from "../layout/UserContextProvider";
import McpTools from "./McpTools";

vi.mock("react-i18next", () => ({
    useTranslation: () => ({ t: (key: string) => key })
}));

vi.mock("../../api/core-client", () => ({
    getAdminMcpSourcesApi: vi.fn(),
    updateAdminMcpSourceToolsApi: vi.fn()
}));

const source = (overrides: Partial<AdminMCPSourceInfo> = {}) =>
    ({
        id: "knowledge",
        discovery_status: "available",
        allowlist_configured: false,
        admin_policy_configured: false,
        admin_allowed_tools: null,
        tools: [
            { name: "search", description: "Search <script>plain text</script>", permitted: true, deployment_permitted: true, admin_permitted: true },
            { name: "read", description: "Read an entry", permitted: true, deployment_permitted: true, admin_permitted: true }
        ],
        ...overrides
    }) as AdminMCPSourceInfo;

const response = (...sources: AdminMCPSourceInfo[]): AdminMCPSourceListResponse => ({ sources });

const renderPage = (isAdmin = true, isLoading = false) =>
    render(
        <UserContext.Provider value={{ user: null, isAdmin, isLoading, error: null }}>
            <MemoryRouter initialEntries={["/admin/mcp-tools"]}>
                <McpTools />
            </MemoryRouter>
        </UserContext.Provider>
    );

beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getAdminMcpSourcesApi).mockResolvedValue(response(source()));
    vi.mocked(updateAdminMcpSourceToolsApi).mockResolvedValue(undefined);
});

it.each([true, false])("keeps one main landmark within the layout (isAdmin=%s)", async isAdmin => {
    render(
        <UserContext.Provider value={{ user: null, isAdmin, isLoading: false, error: null }}>
            <MemoryRouter initialEntries={["/admin/mcp-tools"]}>
                <main aria-label="main content">
                    <McpTools />
                </main>
            </MemoryRouter>
        </UserContext.Provider>
    );

    expect(await screen.findByText(isAdmin ? "admin.mcp_tools.title" : "common.errors.unauthorized_title")).toBeInTheDocument();
    expect(screen.getAllByRole("main")).toHaveLength(1);
});

it("gates inventory on admin status and keeps slash-containing source IDs read-only", async () => {
    const { rerender, unmount } = renderPage(false, true);
    expect(getAdminMcpSourcesApi).not.toHaveBeenCalled();

    rerender(
        <UserContext.Provider value={{ user: null, isAdmin: false, isLoading: false, error: null }}>
            <MemoryRouter initialEntries={["/admin/mcp-tools"]}>
                <McpTools />
            </MemoryRouter>
        </UserContext.Provider>
    );
    expect(await screen.findByText("common.errors.unauthorized_title")).toBeInTheDocument();
    expect(getAdminMcpSourcesApi).not.toHaveBeenCalled();
    unmount();

    vi.mocked(getAdminMcpSourcesApi).mockResolvedValue(response(source({ id: "source/legacy" })));
    renderPage();
    expect(await screen.findByText("admin.mcp_tools.slash_read_only")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "search" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "components.assistant_editor.save" })).toBeDisabled();
});

it("lets an administrator create an explicit policy without changing the prospective selection", async () => {
    vi.mocked(getAdminMcpSourcesApi)
        .mockResolvedValueOnce(response(source(), source({ id: "other" })))
        .mockResolvedValueOnce(response(source({ admin_policy_configured: true, admin_allowed_tools: ["read", "search"] })));
    renderPage();

    const search = await screen.findByRole("checkbox", { name: "search" });
    expect(search).toBeChecked();
    expect(await screen.findByText("Search <script>plain text</script>")).toBeInTheDocument();

    let resolvePut!: () => void;
    vi.mocked(updateAdminMcpSourceToolsApi).mockImplementationOnce(() => new Promise(resolve => (resolvePut = resolve)));
    await userEvent.click(screen.getByRole("button", { name: "components.assistant_editor.save" }));
    expect(screen.getByRole("combobox", { name: "admin.mcp_tools.source" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "common.loading" })).toBeDisabled();
    resolvePut();

    expect(updateAdminMcpSourceToolsApi).toHaveBeenCalledExactlyOnceWith("knowledge", { allowed_tools: ["read", "search"] });
    await waitFor(() => expect(screen.getByRole("button", { name: "components.assistant_editor.save" })).toBeDisabled());
    expect(getAdminMcpSourcesApi).toHaveBeenCalledTimes(2);
});

it("distinguishes successful empty discovery and allows saving an explicit empty policy", async () => {
    const empty = source({ tools: [], admin_policy_configured: false });
    vi.mocked(getAdminMcpSourcesApi)
        .mockResolvedValueOnce(response(empty))
        .mockResolvedValueOnce(response(source({ tools: [], admin_policy_configured: true, admin_allowed_tools: [] })));
    renderPage();

    expect(await screen.findByText("admin.mcp_tools.empty")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "components.assistant_editor.save" }));
    expect(updateAdminMcpSourceToolsApi).toHaveBeenCalledWith("knowledge", { allowed_tools: [] });
});

it("preserves restricted saved names during unrelated edits and provides an explicit removal", async () => {
    const configured = source({
        allowlist_configured: true,
        admin_policy_configured: true,
        admin_allowed_tools: ["export", "read", "retired"],
        missing_allowed_tools: ["retired"],
        tools: [
            { name: "read", description: "Read", permitted: true, deployment_permitted: true, admin_permitted: true },
            { name: "export", description: "Export", permitted: false, deployment_permitted: false, admin_permitted: true }
        ]
    });
    vi.mocked(getAdminMcpSourcesApi)
        .mockResolvedValueOnce(response(configured, source({ id: "other" })))
        .mockResolvedValueOnce(response(source({ ...configured, admin_allowed_tools: ["export", "retired"] }), source({ id: "other" })));
    renderPage();

    expect(await screen.findByRole("checkbox", { name: "read" })).toBeChecked();
    expect(screen.queryByRole("checkbox", { name: "export" })).not.toBeInTheDocument();
    expect(screen.getByText("admin.mcp_tools.deployment_restricted_saved")).toBeInTheDocument();
    expect(screen.getByText("admin.mcp_tools.unavailable_saved")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("checkbox", { name: "read" }));
    expect(screen.getByRole("button", { name: "components.assistant_editor.save" })).toBeEnabled();
    expect(screen.getByRole("combobox", { name: "admin.mcp_tools.source" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "common.cancel" }));
    expect(screen.getByRole("checkbox", { name: "read" })).toBeChecked();
    expect(screen.getByRole("button", { name: "components.assistant_editor.save" })).toBeDisabled();

    await userEvent.click(screen.getByRole("checkbox", { name: "read" }));
    await userEvent.click(screen.getByRole("button", { name: "components.assistant_editor.save" }));
    expect(updateAdminMcpSourceToolsApi).toHaveBeenCalledWith("knowledge", { allowed_tools: ["export", "retired"] });
    await waitFor(() => expect(screen.getAllByRole("button", { name: "admin.mcp_tools.remove" })).toHaveLength(2));
    await userEvent.click(screen.getAllByRole("button", { name: "admin.mcp_tools.remove" })[0]);
    await waitFor(() => expect(screen.getAllByRole("button", { name: "admin.mcp_tools.remove" })).toHaveLength(1));
});

it("keeps unavailable policies read-only and fails closed when inventory retrieval fails", async () => {
    vi.mocked(getAdminMcpSourcesApi).mockResolvedValue(
        response(
            source({
                discovery_status: "unavailable",
                admin_policy_configured: true,
                admin_allowed_tools: ["remembered"]
            })
        )
    );
    const rendered = renderPage();

    expect(await screen.findByText("admin.mcp_tools.unavailable")).toBeInTheDocument();
    expect(screen.getByText("remembered")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "components.assistant_editor.save" })).toBeDisabled();

    rendered.unmount();
    vi.mocked(getAdminMcpSourcesApi).mockRejectedValueOnce(new Error("inventory unavailable"));
    const failedPage = renderPage();

    expect(await screen.findByText("inventory unavailable")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "components.assistant_editor.save" })).not.toBeInTheDocument();
    expect(updateAdminMcpSourceToolsApi).not.toHaveBeenCalled();
    failedPage.unmount();
    vi.mocked(getAdminMcpSourcesApi).mockResolvedValueOnce({ sources: [] });
    renderPage();
    expect(await screen.findByText("admin.mcp_tools.no_sources")).toBeInTheDocument();
});

it("requires reconciliation after an ambiguous write and never silently overwrites returned changes", async () => {
    const reloaded = source({
        admin_policy_configured: true,
        admin_allowed_tools: ["read", "other_admin_tool"]
    });
    vi.mocked(getAdminMcpSourcesApi).mockResolvedValueOnce(response(source())).mockResolvedValueOnce(response(reloaded));
    vi.mocked(updateAdminMcpSourceToolsApi).mockRejectedValueOnce(new ApiError("Invalid tool name", 422)).mockRejectedValueOnce(new Error("connection lost"));
    renderPage();

    await screen.findByRole("checkbox", { name: "search" });
    await userEvent.click(screen.getByRole("checkbox", { name: "search" }));
    await userEvent.click(screen.getByRole("button", { name: "components.assistant_editor.save" }));
    expect(await screen.findByText("admin.mcp_tools.validation_failed")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "search" })).not.toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "components.assistant_editor.save" }));
    expect(await screen.findByText("admin.mcp_tools.write_unknown")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "components.assistant_editor.save" })).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "admin.mcp_tools.reload" }));
    expect(await screen.findByText("admin.mcp_tools.reconciled")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "read" })).toBeChecked();
    expect(screen.getByText("other_admin_tool")).toBeInTheDocument();
    expect(updateAdminMcpSourceToolsApi).toHaveBeenCalledTimes(2);

    await userEvent.click(screen.getByRole("button", { name: "admin.mcp_tools.reapply" }));
    expect(screen.getByRole("checkbox", { name: "search" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "components.assistant_editor.save" })).toBeEnabled();
});

it("disables reconciliation choices while an inventory reload is pending", async () => {
    const authoritative = source({ admin_policy_configured: true, admin_allowed_tools: ["read", "search"] });
    vi.mocked(getAdminMcpSourcesApi).mockResolvedValueOnce(response(source())).mockResolvedValueOnce(response(authoritative));
    renderPage();

    await screen.findByRole("checkbox", { name: "search" });
    await userEvent.click(screen.getByRole("checkbox", { name: "search" }));
    await userEvent.click(screen.getByRole("button", { name: "components.assistant_editor.save" }));
    expect(await screen.findByText("admin.mcp_tools.reconciled")).toBeInTheDocument();

    let resolveReload!: (inventory: AdminMCPSourceListResponse) => void;
    vi.mocked(getAdminMcpSourcesApi).mockImplementationOnce(() => new Promise(resolve => (resolveReload = resolve)));
    await userEvent.click(screen.getByRole("button", { name: "admin.mcp_tools.reload" }));

    const useServer = screen.getByRole("button", { name: "admin.mcp_tools.use_server" });
    const reapply = screen.getByRole("button", { name: "admin.mcp_tools.reapply" });
    expect(useServer).toBeDisabled();
    expect(reapply).toBeDisabled();

    resolveReload(response(authoritative));
    await waitFor(() => expect(reapply).toBeEnabled());
    await userEvent.click(reapply);

    expect(screen.getByRole("checkbox", { name: "search" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "components.assistant_editor.save" })).toBeEnabled();
    expect(updateAdminMcpSourceToolsApi).toHaveBeenCalledExactlyOnceWith("knowledge", { allowed_tools: ["read"] });
});

it("disables missing-source reconciliation cancellation while an inventory reload is pending", async () => {
    const otherSource = source({ id: "other" });
    vi.mocked(getAdminMcpSourcesApi).mockResolvedValueOnce(response(source())).mockResolvedValueOnce(response(otherSource));
    renderPage();

    await screen.findByRole("checkbox", { name: "search" });
    await userEvent.click(screen.getByRole("button", { name: "components.assistant_editor.save" }));
    expect(screen.getByRole("button", { name: "common.cancel" })).toBeEnabled();

    let resolveReload!: (inventory: AdminMCPSourceListResponse) => void;
    vi.mocked(getAdminMcpSourcesApi).mockImplementationOnce(() => new Promise(resolve => (resolveReload = resolve)));
    await userEvent.click(screen.getByRole("button", { name: "admin.mcp_tools.reload" }));

    const cancel = screen.getByRole("button", { name: "common.cancel" });
    expect(cancel).toBeDisabled();

    resolveReload(response(otherSource));
    await waitFor(() => expect(cancel).toBeEnabled());
    expect(updateAdminMcpSourceToolsApi).toHaveBeenCalledExactlyOnceWith("knowledge", { allowed_tools: ["read", "search"] });
});

it("blocks writes after a successful save whose inventory reload fails, until reconciliation succeeds", async () => {
    vi.mocked(getAdminMcpSourcesApi)
        .mockResolvedValueOnce(response(source()))
        .mockRejectedValueOnce(new Error("inventory unavailable"))
        .mockResolvedValueOnce(response(source({ admin_policy_configured: true, admin_allowed_tools: ["read", "search"] })));
    renderPage();
    await screen.findByRole("checkbox", { name: "search" });

    await userEvent.click(screen.getByRole("button", { name: "components.assistant_editor.save" }));
    expect(await screen.findByText("admin.mcp_tools.saved_refresh_failed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "components.assistant_editor.save" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "admin.mcp_tools.reload" }));
    await waitFor(() => expect(screen.queryByText("admin.mcp_tools.saved_refresh_failed")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "components.assistant_editor.save" })).toBeDisabled();
    expect(getAdminMcpSourcesApi).toHaveBeenCalledTimes(3);
});
