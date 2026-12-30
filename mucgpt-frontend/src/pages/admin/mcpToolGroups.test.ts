import { expect, it } from "vitest";

import type { AdminMCPSourceInfo } from "../../api/models";
import { buildMcpToolGroups } from "./mcpToolGroups";

const source = (id: string, group: string, toolGroups: string[]) =>
    ({ id, group, tools: toolGroups.map((toolGroup, index) => ({ name: `${id}_${index}`, group: toolGroup })) }) as AdminMCPSourceInfo;

const labels = (...sources: AdminMCPSourceInfo[]) => buildMcpToolGroups(sources).map(entry => entry.label);

it("lists one entry per server group and keeps servers without tools selectable", () => {
    expect(labels(source("docs", "Docs", ["Docs", "Docs"]), source("offline", "offline", []))).toEqual(["Docs", "offline"]);
});

it("splits a server by its tool groups and lists its default group first", () => {
    const groups = buildMcpToolGroups([source("docs", "Docs", ["Personal", "Docs", "Personal"])]);

    expect(groups).toMatchObject([
        { sourceId: "docs", group: "Docs" },
        { sourceId: "docs", group: "Personal" }
    ]);
    expect(new Set(groups.map(entry => entry.key)).size).toBe(2);
});

it("omits a default group that no discovered tool belongs to", () => {
    expect(labels(source("docs", "Docs", ["Personal"]))).toEqual(["Personal"]);
});

it("adds the source id only to group names shared by several servers", () => {
    expect(labels(source("a", "Docs", ["Docs"]), source("b", "Docs", ["Docs", "Other"]))).toEqual(["Docs (a)", "Docs (b)", "Other"]);
});
