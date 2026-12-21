// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import { getAdminMcpSourcesApi, updateAdminMcpSourceToolsApi } from "../../api/core-client";
import { ApiError } from "../../api/fetch-utils";
import type { AdminMCPSourceInfo, AdminMCPSourceListResponse } from "../../api/models";
import { UserContext } from "../layout/UserContextProvider";
import McpTools from "./McpTools";

vi.mock("react-i18next", () => ({
    useTranslation: () => ({
        t: (key: string, options?: { id?: string }) => (key === "admin.mcp_tools.source_id" ? `${key}: ${options?.id}` : key)
    })
}));

vi.mock("../../api/core-client", () => ({
    getAdminMcpSourcesApi: vi.fn(),
    updateAdminMcpSourceToolsApi: vi.fn()
}));

const source = (overrides: Partial<AdminMCPSourceInfo> = {}) =>
    ({
        id: "knowledge",
        group: "knowledge",
        discovery_status: "available",
        allowlist_configured: false,
        admin_policy_configured: false,
        admin_allowed_tools: null,
        tools: [
            {
                name: "search",
                group: "knowledge",
                description: "Search <script>plain text</script>",
                permitted: true,
                deployment_permitted: true,
                admin_permitted: true
            },
            { name: "read", group: "knowledge", description: "Read an entry", permitted: true, deployment_permitted: true, admin_permitted: true }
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

const saveButton = () => screen.getByRole("button", { name: "components.assistant_editor.save", hidden: true });

/** Opens the confirmation dialog and confirms it. */
const saveAndConfirm = async () => {
    await userEvent.click(saveButton());
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "components.assistant_editor.save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
};

const chooseGroup = async (index: number) => {
    await userEvent.click(screen.getByRole("combobox", { name: "admin.mcp_tools.source" }));
    await userEvent.click(screen.getAllByRole("option")[index]);
};

const row = (toolName: string) => screen.getByText(toolName).closest("li")!;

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
    await userEvent.click(within(row("search")).getByRole("button", { name: "admin.mcp_tools.description" }));
    expect(await screen.findByText("Search <script>plain text</script>")).toBeInTheDocument();

    let resolvePut!: () => void;
    vi.mocked(updateAdminMcpSourceToolsApi).mockImplementationOnce(() => new Promise(resolve => (resolvePut = resolve)));
    await saveAndConfirm();
    expect(screen.getByRole("combobox", { name: "admin.mcp_tools.source", hidden: true })).toBeDisabled();
    expect(screen.getByRole("button", { name: "common.loading", hidden: true })).toBeDisabled();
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
    await saveAndConfirm();
    expect(updateAdminMcpSourceToolsApi).toHaveBeenCalledWith("knowledge", { allowed_tools: [] });
});

it("preserves restricted saved names during unrelated edits and provides an explicit removal", async () => {
    const configured = source({
        allowlist_configured: true,
        admin_policy_configured: true,
        admin_allowed_tools: ["export", "read", "retired"],
        missing_allowed_tools: ["retired"],
        tools: [
            { name: "read", group: "knowledge", description: "Read", permitted: true, deployment_permitted: true, admin_permitted: true },
            { name: "export", group: "knowledge", description: "Export", permitted: false, deployment_permitted: false, admin_permitted: true }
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
    expect(screen.getByRole("combobox", { name: "admin.mcp_tools.source" })).toBeEnabled();
    await userEvent.click(screen.getByRole("combobox", { name: "admin.mcp_tools.source" }));
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(screen.getByRole("button", { name: "admin.mcp_tools.discard" }));
    expect(screen.getByRole("checkbox", { name: "read" })).toBeChecked();
    expect(screen.getByRole("button", { name: "components.assistant_editor.save" })).toBeDisabled();

    await userEvent.click(screen.getByRole("checkbox", { name: "read" }));
    await saveAndConfirm();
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
    await saveAndConfirm();
    expect(await screen.findByText("admin.mcp_tools.validation_failed")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "search", hidden: true })).not.toBeChecked();
    await saveAndConfirm();
    expect(await screen.findByText("admin.mcp_tools.write_unknown")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "components.assistant_editor.save", hidden: true })).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "admin.mcp_tools.reload", hidden: true }));
    expect(await screen.findByText("admin.mcp_tools.reconciled")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "read", hidden: true })).toBeChecked();
    expect(screen.getByText("other_admin_tool")).toBeInTheDocument();
    expect(updateAdminMcpSourceToolsApi).toHaveBeenCalledTimes(2);

    await userEvent.click(screen.getByRole("button", { name: "admin.mcp_tools.reapply", hidden: true }));
    expect(screen.getByRole("checkbox", { name: "search", hidden: true })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "components.assistant_editor.save", hidden: true })).toBeEnabled();
});

it("disables reconciliation choices while an inventory reload is pending", async () => {
    const authoritative = source({ admin_policy_configured: true, admin_allowed_tools: ["read", "search"] });
    vi.mocked(getAdminMcpSourcesApi).mockResolvedValueOnce(response(source())).mockResolvedValueOnce(response(authoritative));
    renderPage();

    await screen.findByRole("checkbox", { name: "search" });
    await userEvent.click(screen.getByRole("checkbox", { name: "search" }));
    await saveAndConfirm();
    expect(await screen.findByText("admin.mcp_tools.reconciled")).toBeInTheDocument();

    let resolveReload!: (inventory: AdminMCPSourceListResponse) => void;
    vi.mocked(getAdminMcpSourcesApi).mockImplementationOnce(() => new Promise(resolve => (resolveReload = resolve)));
    await userEvent.click(screen.getByRole("button", { name: "admin.mcp_tools.reload", hidden: true }));

    const useServer = screen.getByRole("button", { name: "admin.mcp_tools.use_server", hidden: true });
    const reapply = screen.getByRole("button", { name: "admin.mcp_tools.reapply", hidden: true });
    expect(useServer).toBeDisabled();
    expect(reapply).toBeDisabled();

    resolveReload(response(authoritative));
    await waitFor(() => expect(reapply).toBeEnabled());
    await userEvent.click(reapply);

    expect(screen.getByRole("checkbox", { name: "search", hidden: true })).not.toBeChecked();
    expect(saveButton()).toBeEnabled();
    expect(updateAdminMcpSourceToolsApi).toHaveBeenCalledExactlyOnceWith("knowledge", { allowed_tools: ["read"] });
});

it("disables missing-source reconciliation cancellation while an inventory reload is pending", async () => {
    const otherSource = source({ id: "other" });
    vi.mocked(getAdminMcpSourcesApi).mockResolvedValueOnce(response(source())).mockResolvedValueOnce(response(otherSource));
    renderPage();

    await screen.findByRole("checkbox", { name: "search" });
    await saveAndConfirm();
    expect(screen.getByRole("button", { name: "common.cancel", hidden: true })).toBeEnabled();

    let resolveReload!: (inventory: AdminMCPSourceListResponse) => void;
    vi.mocked(getAdminMcpSourcesApi).mockImplementationOnce(() => new Promise(resolve => (resolveReload = resolve)));
    await userEvent.click(screen.getByRole("button", { name: "admin.mcp_tools.reload", hidden: true }));

    const cancel = screen.getByRole("button", { name: "common.cancel", hidden: true });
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

    await saveAndConfirm();
    expect(await screen.findByText("admin.mcp_tools.saved_refresh_failed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "components.assistant_editor.save" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "admin.mcp_tools.reload" }));
    await waitFor(() => expect(screen.queryByText("admin.mcp_tools.saved_refresh_failed")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "components.assistant_editor.save" })).toBeDisabled();
    expect(getAdminMcpSourcesApi).toHaveBeenCalledTimes(3);
});

it("restores focus to the save status after a successful confirmed save", async () => {
    vi.mocked(getAdminMcpSourcesApi)
        .mockResolvedValueOnce(response(source()))
        .mockResolvedValueOnce(response(source({ admin_policy_configured: true, admin_allowed_tools: ["read"] })));
    renderPage();
    await userEvent.click(await screen.findByRole("checkbox", { name: "search" }));

    await saveAndConfirm();

    await waitFor(() => expect(screen.getByRole("status")).toHaveFocus());
});

it("restores focus to the enabled save button after a confirmed save is rejected", async () => {
    vi.mocked(updateAdminMcpSourceToolsApi).mockRejectedValueOnce(new ApiError("Invalid tool name", 422));
    renderPage();
    await userEvent.click(await screen.findByRole("checkbox", { name: "search" }));

    await saveAndConfirm();

    await screen.findByText("admin.mcp_tools.validation_failed");
    await waitFor(() => expect(saveButton()).toHaveFocus());
});

const tool = (name: string, group: string, overrides: Partial<AdminMCPSourceInfo["tools"][number]> = {}) => ({
    name,
    group,
    description: `${name} description`,
    permitted: true,
    deployment_permitted: true,
    admin_permitted: true,
    ...overrides
});

const splitSource = (overrides: Partial<AdminMCPSourceInfo> = {}) =>
    source({
        group: "Knowledge",
        admin_policy_configured: true,
        admin_allowed_tools: ["notes", "read", "search"],
        tools: [tool("search", "Knowledge"), tool("read", "Knowledge"), tool("notes", "Personal")],
        ...overrides
    });

it("shows only the chosen group's tools and lists a server without a group by its id", async () => {
    vi.mocked(getAdminMcpSourcesApi).mockResolvedValue(
        response(splitSource(), source({ id: "records", group: "records", tools: [tool("export", "records")] }))
    );
    renderPage();

    expect(await screen.findByRole("checkbox", { name: "search" })).toBeInTheDocument();
    expect(screen.queryByText("notes")).not.toBeInTheDocument();

    await chooseGroup(1);
    expect(screen.getByRole("checkbox", { name: "notes" })).toBeInTheDocument();
    expect(screen.queryByText("search")).not.toBeInTheDocument();

    await chooseGroup(2);
    expect(screen.getByRole("checkbox", { name: "export" })).toBeInTheDocument();
    expect(screen.queryByText("notes")).not.toBeInTheDocument();
});

it("distinguishes colliding group labels by source ID and identifies the source in save confirmation", async () => {
    const sourceA = source({ id: "A", group: "Knowledge", tools: [tool("first", "Knowledge")] });
    const sourceB = source({ id: "B", group: "Knowledge", tools: [tool("second", "Knowledge")] });
    const sourceC = source({ id: "C", group: "Knowledge (A)", tools: [tool("third", "Knowledge (A)")] });
    vi.mocked(getAdminMcpSourcesApi).mockResolvedValue(response(sourceA, sourceB, sourceC));
    renderPage();

    await screen.findByRole("checkbox", { name: "first" });
    await userEvent.click(screen.getByRole("combobox", { name: "admin.mcp_tools.source" }));
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(3);
    expect(options[0]).toHaveAccessibleName(/Knowledge \(A\).*admin\.mcp_tools\.source_id: A/);
    expect(options[1]).toHaveAccessibleName(/Knowledge \(B\).*admin\.mcp_tools\.source_id: B/);
    expect(options[2]).toHaveAccessibleName(/Knowledge \(A\).*admin\.mcp_tools\.source_id: C/);
    await userEvent.click(options[2]);

    await userEvent.click(screen.getByRole("checkbox", { name: "third" }));
    await userEvent.click(saveButton());
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("admin.mcp_tools.source_id: C")).toBeInTheDocument();
    expect(within(dialog).getByText("third")).toBeInTheDocument();
});

it("keeps descriptions closed until they are opened", async () => {
    vi.mocked(getAdminMcpSourcesApi).mockResolvedValue(
        response(source({ tools: [tool("search", "knowledge"), tool("silent", "knowledge", { description: "" })] }))
    );
    renderPage();

    await screen.findByRole("checkbox", { name: "search" });
    expect(screen.queryByText("search description")).not.toBeInTheDocument();
    expect(within(row("silent")).queryByRole("button")).not.toBeInTheDocument();

    const toggle = within(row("search")).getByRole("button", { name: "admin.mcp_tools.description" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("search description")).toBeInTheDocument();
    await userEvent.click(toggle);
    expect(screen.queryByText("search description")).not.toBeInTheDocument();
});

it("keeps the other groups of a split server when one group is saved", async () => {
    vi.mocked(getAdminMcpSourcesApi)
        .mockResolvedValueOnce(response(splitSource()))
        .mockResolvedValueOnce(response(splitSource({ admin_allowed_tools: ["read", "search"] })));
    renderPage();
    await screen.findByRole("checkbox", { name: "search" });
    await chooseGroup(1);

    await userEvent.click(screen.getByRole("checkbox", { name: "notes" }));
    await saveAndConfirm();

    expect(updateAdminMcpSourceToolsApi).toHaveBeenCalledExactlyOnceWith("knowledge", { allowed_tools: ["read", "search"] });
    // The refresh after saving must not jump back to the server's first group.
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "notes" })).toBeEnabled());
    expect(screen.getByRole("checkbox", { name: "notes" })).not.toBeChecked();
});

it("preserves a source-wide draft across groups and blocks other sources until it is saved", async () => {
    const initial = splitSource({ admin_allowed_tools: ["search"] });
    const other = source({ id: "records", group: "records", tools: [tool("export", "records")] });
    vi.mocked(getAdminMcpSourcesApi)
        .mockResolvedValueOnce(response(initial, other))
        .mockResolvedValueOnce(response(splitSource({ admin_allowed_tools: ["notes"] }), other));
    renderPage();

    await userEvent.click(await screen.findByRole("checkbox", { name: "search" }));
    const selector = screen.getByRole("combobox", { name: "admin.mcp_tools.source" });
    expect(selector).toBeEnabled();
    await userEvent.click(selector);
    const groupOptions = screen.getAllByRole("option");
    expect(groupOptions[2]).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(groupOptions[2]);
    expect(screen.getByRole("checkbox", { name: "search" })).not.toBeChecked();
    await userEvent.click(groupOptions[1]);
    await userEvent.click(screen.getByRole("checkbox", { name: "notes" }));
    await chooseGroup(0);
    expect(screen.getByRole("checkbox", { name: "search" })).not.toBeChecked();
    expect(updateAdminMcpSourceToolsApi).not.toHaveBeenCalled();

    await saveAndConfirm();
    expect(updateAdminMcpSourceToolsApi).toHaveBeenCalledExactlyOnceWith("knowledge", { allowed_tools: ["notes"] });
    await waitFor(() => expect(screen.getByRole("button", { name: "components.assistant_editor.save" })).toBeDisabled());
    await chooseGroup(2);
    expect(screen.getByRole("checkbox", { name: "export" })).toBeInTheDocument();
});

it("sends nothing before the changes are confirmed and keeps the draft when the dialog is cancelled", async () => {
    vi.mocked(getAdminMcpSourcesApi).mockResolvedValue(response(splitSource({ admin_allowed_tools: ["read"] })));
    renderPage();
    await userEvent.click(await screen.findByRole("checkbox", { name: "search" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "read" }));

    await userEvent.click(saveButton());
    const dialog = await screen.findByRole("dialog");
    expect(within(within(dialog).getByRole("list", { name: "admin.mcp_tools.newly_allowed" })).getByText("search")).toBeInTheDocument();
    expect(within(within(dialog).getByRole("list", { name: "admin.mcp_tools.no_longer_allowed" })).getByText("read")).toBeInTheDocument();
    expect(within(dialog).queryByText("admin.mcp_tools.no_policy")).not.toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "common.cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(updateAdminMcpSourceToolsApi).not.toHaveBeenCalled();
    expect(screen.getByRole("checkbox", { name: "search", hidden: true })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "read", hidden: true })).not.toBeChecked();
});

it("warns about the lasting effect only when a server gets its first fixed list", async () => {
    renderPage();
    await screen.findByRole("checkbox", { name: "search" });

    await userEvent.click(saveButton());

    expect(within(await screen.findByRole("dialog")).getByText("admin.mcp_tools.no_policy")).toBeInTheDocument();
});

it("toggles only the editable tools of the current group at once", async () => {
    vi.mocked(getAdminMcpSourcesApi).mockResolvedValue(
        response(
            splitSource({
                allowlist_configured: true,
                missing_allowed_tools: [],
                admin_allowed_tools: ["notes", "search"],
                tools: [
                    tool("search", "Knowledge"),
                    tool("read", "Knowledge"),
                    tool("blocked", "Knowledge", { deployment_permitted: false }),
                    tool("notes", "Personal")
                ]
            })
        )
    );
    renderPage();

    const all = await screen.findByRole("checkbox", { name: "admin.mcp_tools.all_tools" });
    expect(all).toBePartiallyChecked();
    await userEvent.click(all);
    await saveAndConfirm();
    expect(updateAdminMcpSourceToolsApi).toHaveBeenLastCalledWith("knowledge", { allowed_tools: ["notes", "read", "search"] });
});

it("removes every editable tool of the group but keeps names that are not shown as editable", async () => {
    vi.mocked(getAdminMcpSourcesApi).mockResolvedValue(response(splitSource({ admin_allowed_tools: ["notes", "read", "retired", "search"] })));
    renderPage();

    await userEvent.click(await screen.findByRole("checkbox", { name: "admin.mcp_tools.all_tools" }));
    expect(screen.getByText("retired")).toBeInTheDocument();
    await saveAndConfirm();

    expect(updateAdminMcpSourceToolsApi).toHaveBeenCalledWith("knowledge", { allowed_tools: ["notes", "retired"] });
});

it("forces rediscovery only for a deliberate reload, not for loading, saving or recovery", async () => {
    vi.mocked(getAdminMcpSourcesApi)
        .mockResolvedValueOnce(response(splitSource()))
        .mockResolvedValueOnce(response(splitSource()))
        .mockRejectedValueOnce(new Error("inventory unavailable"))
        .mockResolvedValueOnce(response(splitSource({ admin_allowed_tools: ["notes", "read"] })));
    renderPage();
    await screen.findByRole("checkbox", { name: "search" });

    const reload = screen.getByRole("button", { name: "admin.mcp_tools.reload" });
    await userEvent.click(reload);
    await waitFor(() => expect(reload).toBeEnabled());

    await userEvent.click(screen.getByRole("checkbox", { name: "search" }));
    await saveAndConfirm();
    await screen.findByText("admin.mcp_tools.saved_refresh_failed");
    await userEvent.click(reload);
    await waitFor(() => expect(screen.queryByText("admin.mcp_tools.saved_refresh_failed")).not.toBeInTheDocument());

    const forced = vi.mocked(getAdminMcpSourcesApi).mock.calls.map(([forceReload]) => Boolean(forceReload));
    expect(forced).toEqual([false, true, false, false]);
});
