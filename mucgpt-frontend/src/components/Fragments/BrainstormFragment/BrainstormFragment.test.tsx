// @vitest-environment jsdom
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { Markmap } from "@markmap/view";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { BrainstormFragment } from "./BrainstormFragment";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: translate }) }));

const translate = (key: string) => key;

const renderFragment = (content: string) =>
    render(
        <FluentProvider theme={webLightTheme}>
            <BrainstormFragment content={content} />
        </FluentProvider>
    );

const nodeLabels = () => Array.from(document.querySelectorAll("#markmap text")).map(label => label.textContent);

describe("BrainstormFragment", () => {
    beforeEach(() => {
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
            measureText: (text: string) => ({ width: text.length * 8 })
        } as unknown as CanvasRenderingContext2D);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it("renders inert labels and folds everything below the third level", () => {
        renderFragment("# Wurzel\n## Ast\n### Zweig\n- [Blatt](https://evil.example.com)\n  - Tief");

        expect(nodeLabels()).toEqual(expect.arrayContaining(["Wurzel", "Ast", "Zweig", "Blatt"]));
        expect(nodeLabels()).not.toContain("Tief");
        expect(document.querySelector("#markmap a")).toBeNull();
    });

    it("leaves out content that is neither a heading nor a list item", () => {
        const create = vi.spyOn(Markmap, "create");
        renderFragment("# Wurzel\n\n**Kernaussage**\n\n## Ast\n\n| A |\n|---|\n| 1 |");
        const markmap: Markmap = create.mock.results.at(-1)?.value;

        expect(nodeLabels()).toEqual(expect.arrayContaining(["Wurzel", "Ast"]));
        expect(nodeLabels()).toHaveLength(2);
        expect([markmap.tree, ...markmap.tree!.children].flatMap(node => node!.notes)).toEqual([]);
    });

    it("fits the view again after folding", () => {
        const create = vi.spyOn(Markmap, "create");
        renderFragment("# Wurzel\n## Ast\n- Blatt");
        const markmap: Markmap = create.mock.results.at(-1)?.value;
        const fit = vi.spyOn(markmap, "fit");

        markmap.toggle(markmap.tree!.id);

        expect(fit).toHaveBeenCalledOnce();
    });

    it("fits the view again when its size changes", () => {
        const observers: { resize: () => void; observe: Mock; disconnect: Mock }[] = [];
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe = vi.fn();
                disconnect = vi.fn();
                constructor(public resize: () => void) {
                    observers.push(this);
                }
            }
        );
        const create = vi.spyOn(Markmap, "create");
        const { unmount } = renderFragment("# Wurzel\n## Ast\n- Blatt");
        const markmap: Markmap = create.mock.results.at(-1)?.value;
        const fit = vi.spyOn(markmap, "fit");
        const svg = document.querySelector("#markmap");
        const active = observers.filter(observer => observer.observe.mock.calls.some(([target]) => target === svg));

        active.forEach(observer => observer.resize());
        expect(fit).toHaveBeenCalledOnce();

        unmount();
        active.forEach(observer => expect(observer.disconnect).toHaveBeenCalled());
    });

    it("removes the mindmap in the source view and restores it afterwards", async () => {
        const destroy = vi.spyOn(Markmap.prototype, "destroy");
        renderFragment("# Wurzel\n## Ast\n- Blatt");

        await userEvent.click(screen.getByRole("button", { name: "components.mindmap.source" }));
        expect(destroy).toHaveBeenCalledOnce();
        expect(document.querySelector("#markmap")).toBeNull();

        await userEvent.click(screen.getByRole("button", { name: "components.mindmap.mindmap" }));
        expect(nodeLabels()).toContain("Blatt");
    });

    it("shows the mindmap in a fullscreen dialog and keeps folded nodes", async () => {
        const create = vi.spyOn(Markmap, "create");
        renderFragment("# Wurzel\n## Ast\n- Blatt");
        const markmap: Markmap = create.mock.results.at(-1)?.value;
        act(() => markmap.setFolded(markmap.tree!.children[0].id, true));

        await userEvent.click(screen.getByRole("button", { name: "components.mindmap.fullscreen" }));
        const dialog = screen.getByRole("dialog", { name: "components.mindmap.mindmap" });
        expect(document.querySelectorAll("#markmap")).toHaveLength(1);
        expect(dialog.querySelector("#markmap")).not.toBeNull();
        expect(nodeLabels()).toEqual(expect.arrayContaining(["Wurzel", "Ast"]));
        expect(nodeLabels()).not.toContain("Blatt");

        await userEvent.click(screen.getByRole("button", { name: "components.mindmap.exitFullscreen" }));
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(nodeLabels()).not.toContain("Blatt");
    });

    it("destroys the mindmap on unmount", () => {
        const destroy = vi.spyOn(Markmap.prototype, "destroy");
        const { unmount } = renderFragment("# Wurzel\n## Ast\n- Blatt");

        unmount();

        expect(destroy).toHaveBeenCalledOnce();
    });

    it("reports content that is too short for a mindmap", () => {
        renderFragment("# Kurz");

        expect(screen.getByText("components.mindmap.errors.insufficientContent")).toBeInTheDocument();
    });
});
