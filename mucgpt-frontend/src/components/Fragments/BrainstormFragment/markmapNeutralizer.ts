/**
 * Mindmap link/image neutralization on the syntax-tree level: markmap turns
 * link and image nodes into live elements (issue #228), so they are reduced to
 * their label text - regardless of which markdown geometry produced them
 * (references, multiline destinations, unbalanced code spans, bare URLs).
 * Real inline code stays untouched; raw HTML is parsed as plain text.
 */
interface MarkdownNode {
    type: string;
    value?: string;
    alt?: string | null;
    children?: MarkdownNode[];
}

interface MarkdownProcessor {
    data(): object;
}

const toInertNodes = (node: MarkdownNode): MarkdownNode[] => {
    if (node.type === "image") return [{ type: "text", value: node.alt ?? "" }];
    if (!node.children) return [node];
    const children = node.children.flatMap(toInertNodes);
    return node.type === "link" ? children : [{ ...node, children }];
};

export function neutralizeImagesAndLinks(this: MarkdownProcessor) {
    const data = this.data() as { micromarkExtensions?: object[] };
    data.micromarkExtensions = [...(data.micromarkExtensions ?? []), { disable: { null: ["htmlFlow", "htmlText"] } }];

    return (tree: MarkdownNode): void => {
        tree.children = tree.children?.flatMap(toInertNodes);
    };
}
