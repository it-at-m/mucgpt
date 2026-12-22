interface MarkdownNode {
    type: string;
    value?: string;
    ordered?: boolean | null;
    start?: number | null;
    children?: MarkdownNode[];
}

const numberLists = (parent: MarkdownNode): void => {
    for (const list of parent.children ?? []) {
        if (list.type !== "list") continue;
        list.children?.forEach((item, index) => {
            const label = item.children?.[0];
            if (list.ordered && (label?.type === "paragraph" || label?.type === "heading")) {
                label.children?.unshift({ type: "text", value: `${(list.start ?? 1) + index}. ` });
            }
            numberLists(item);
        });
    }
};

/** markmap drops the numbers of ordered lists, so they become part of the label. */
export const keepListNumbers = () => numberLists;
