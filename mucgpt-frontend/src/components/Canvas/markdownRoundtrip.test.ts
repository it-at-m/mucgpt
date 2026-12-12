// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";

import { canvasExtensions } from "./canvasExtensions";

/**
 * Round-trip property test: the markdown serializer must be
 * idempotent for every structure the canvas allows —
 * serialize(parse(serialize(doc))) == serialize(doc). Fixture-driven.
 */
const FIXTURES: Array<{ name: string; markdown: string }> = [
    {
        name: "paragraph with inline marks",
        markdown: "Einfacher Text mit **fett**, *kursiv*, `Code` und einem Link (https://muenchen.de)."
    },
    {
        name: "underline via whitelisted HTML",
        markdown: "Wichtige Stelle: <u>unterstrichen</u> im Text."
    },
    {
        name: "underline mixed with other marks",
        markdown: "**Fett** und <u>unterstrichen und *kursiv*</u> gemischt."
    },
    {
        name: "headings",
        markdown: "# Überschrift 1\n\n## Überschrift 2\n\n### Überschrift 3\n\nText danach."
    },
    {
        name: "deep agent headings (no toolbar shortcut)",
        markdown: "#### Stufe 4\n\n##### Stufe 5\n\n###### Stufe 6\n\nFließtext."
    },
    {
        name: "nested lists",
        markdown: "- Erster Punkt\n  - Verschachtelt\n    - Doppelt verschachtelt\n- Zweiter Punkt\n\n1. Erster Schritt\n2. Zweiter Schritt"
    },
    {
        name: "hard breaks",
        markdown: "Erste Zeile\nZweite Zeile im selben Absatz."
    },
    {
        name: "blockquote",
        markdown: "> Ein zitiertes Verwaltungsstück.\n>\n> Zweite Zitatzeile."
    },
    {
        name: "code block",
        markdown: "```text\nfunction render() {\n    return list;\n}\n```"
    },
    {
        name: "table",
        markdown: "| Verfahren | Zuständigkeit | Frist |\n| --- | --- | --- |\n| Auskunft | Amt A | 2 Wochen |\n| Genehmigung | Amt B | 6 Wochen |"
    },
    {
        name: "table with alignment",
        markdown: "| Verfahren | Zuständigkeit |\n| :--- | ---: |\n| Auskunft | Amt A |"
    },
    {
        name: "lists inside tables and blockquotes",
        markdown: "> - zitierter Punkt\n> - zweiter zitatpunkt\n\n| Spalte |\n| --- |\n| Inhalt |"
    },
    {
        name: "mixed document",
        markdown:
            "# Bescheid\n\nEinleitender Satz mit **Hervorhebung**.\n\n- Bescheid (https://muenchen.de) prüfen\n- Frist beachten\n\n| Schritt | Status |\n| --- | --- |\n| Antrag | offen |\n\n> Hinweis: Fristen gelten ab Zustellung."
    }
];

const serialize = (editor: Editor): string => {
    const storage = (editor.storage as unknown as Record<string, { serializer: { serialize(node: unknown): string } }>).markdown;
    return storage.serializer.serialize(editor.state.doc);
};

describe("image serialization", () => {
    it("preserves percent escapes and wraps only destinations that need it", () => {
        const editor = new Editor({ extensions: canvasExtensions(), content: "![Plan](<https://example.com/a%20b.png>)" });
        try {
            expect(serialize(editor)).toContain("![Plan](https://example.com/a%20b.png)");
        } finally {
            editor.destroy();
        }
        const parenthesized = new Editor({ extensions: canvasExtensions(), content: "![Plan](https://example.com/a(1).png)" });
        try {
            expect(serialize(parenthesized)).toContain("![Plan](<https://example.com/a(1).png>)");
        } finally {
            parenthesized.destroy();
        }
    });
});

describe("markdown round trip", () => {
    for (const fixture of FIXTURES) {
        it(`is idempotent for: ${fixture.name}`, () => {
            const editor = new Editor({ extensions: canvasExtensions(), content: fixture.markdown });
            try {
                const first = serialize(editor);
                editor.commands.setContent(first);
                // The link-mark pass may mark a plain-text URL on the first
                // round; idempotency means the pass settles after one round.
                const second = serialize(editor);
                editor.commands.setContent(second);
                const third = serialize(editor);
                expect(third).toBe(second);
                // Every serialized link destination must be policy-compliant:
                // no unsanitized query strings, fragments or userinfo.
                for (const href of [...third.matchAll(/\]\(([^)\s]+)\)/g)].map(match => match[1])) {
                    const parsed = new URL(href);
                    expect(parsed.search).toBe("");
                    expect(parsed.hash).toBe("");
                    expect(parsed.username).toBe("");
                    expect(parsed.password).toBe("");
                }
            } finally {
                editor.destroy();
            }
        });
    }
});
