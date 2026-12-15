import type { AdminMCPSourceInfo } from "../../api/models";

/** A selectable tool group of one MCP server. Allowlists are stored per server, so a group never spans several. */
export interface McpToolGroup {
    key: string;
    sourceId: string;
    group: string;
    label: string;
}

/** Lists the groups of all servers, each server's default group first. Servers without tools keep their default group. */
export const buildMcpToolGroups = (sources: AdminMCPSourceInfo[]): McpToolGroup[] => {
    const entries = sources.flatMap(source => {
        const toolGroups = [...new Set(source.tools.map(tool => tool.group))];
        const groups = toolGroups.length === 0 ? [source.group] : toolGroups.sort((a, b) => Number(b === source.group) - Number(a === source.group));
        return groups.map(group => ({ sourceId: source.id, group }));
    });

    return entries.map(({ sourceId, group }) => {
        const isShared = entries.some(other => other.group === group && other.sourceId !== sourceId);
        return { key: JSON.stringify([sourceId, group]), sourceId, group, label: isShared ? `${group} (${sourceId})` : group };
    });
};
