import { MarkmapNode, toPlainText } from "@markmap/core";

const FREEPLANE_VERSION = "freeplane 1.11.1";

const createNodeElement = (doc: XMLDocument, node: MarkmapNode): Element => {
    const element = doc.createElement("node");
    element.setAttribute("TEXT", toPlainText(node.content));
    element.append(...node.children.map(child => createNodeElement(doc, child)));
    return element;
};

export const toFreeplaneXml = (root: MarkmapNode): string => {
    const doc = document.implementation.createDocument(null, null, null);
    const map = doc.createElement("map");
    map.setAttribute("version", FREEPLANE_VERSION);
    const rootElement = createNodeElement(doc, root);
    rootElement.setAttribute("FOLDED", "false");
    map.appendChild(rootElement);
    return new XMLSerializer().serializeToString(map);
};
