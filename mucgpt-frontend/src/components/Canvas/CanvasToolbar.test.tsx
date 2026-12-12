// @vitest-environment jsdom
import type { ComponentProps } from "react";
import type { ReactNode } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Editor } from "@tiptap/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CanvasController } from "../../hooks/useCanvasController";
import { CanvasToolbar } from "./CanvasToolbar";
import { canvasExtensions } from "./canvasExtensions";

vi.mock("react-i18next", () => ({
    /* count and filename messages must be assertable: append the interpolation params */
    useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key) })
}));
vi.mock("../GlobalToastHandler/GlobalToastContext", () => ({
    useGlobalToastContext: () => ({
        showError: vi.fn(),
        showSuccess: (...args: unknown[]) => showSuccessMock(...args),
        showWarning: (...args: unknown[]) => showWarningMock(...args)
    })
}));
vi.mock("../EdelweissSpinner", () => ({ EdelweissSpinner: () => <span /> }));
vi.mock("../../api/core-client", () => ({
    exportCanvasApi: (...args: unknown[]) => exportCanvasApiMock(...args)
}));
vi.mock("./canvasImageExport", async importOriginal => {
    const actual = await importOriginal<typeof import("./canvasImageExport")>();
    return { ...actual, inlineApprovedImages: (...args: unknown[]) => inlineApprovedImagesMock(...args) };
});

const exportCanvasApiMock = vi.hoisted(() => vi.fn());
const showSuccessMock = vi.hoisted(() => vi.fn());
const showWarningMock = vi.hoisted(() => vi.fn());
const inlineApprovedImagesMock = vi.hoisted(() => vi.fn());

const controllerStub = {
    getMarkdown: () => "",
    snapshot: vi.fn(),
    setIsOpen: vi.fn()
} as unknown as CanvasController;

const editorFor = (markdown: string) => new Editor({ extensions: canvasExtensions(), content: markdown });

const renderToolbar = (editor: Editor) => render(<CanvasToolbar editor={editor} controller={controllerStub} onOpenVersions={vi.fn()} disabled={false} />);

/** Puts the caret inside the first block so heading commands act on it. */
const focusEditor = (editor: Editor) => {
    editor.commands.setTextSelection(1);
};

describe("CanvasToolbar heading buttons", () => {
    let user: ReturnType<typeof userEvent.setup>;

    beforeEach(() => {
        user = userEvent.setup();
    });

    afterEach(() => {
        cleanup();
    });

    it("toggles a paragraph to H3 and back to normal text", async () => {
        const editor = editorFor("Schnellmeldung");
        try {
            renderToolbar(editor);
            focusEditor(editor);

            await user.click(screen.getByRole("button", { name: "canvas.toolbar.heading_3" }));
            await waitFor(() => expect(editor.getHTML()).toContain("<h3>"));

            await user.click(screen.getByRole("button", { name: "canvas.toolbar.heading_3" }));
            await waitFor(() => expect(editor.getHTML()).not.toContain("<h3>"));
        } finally {
            editor.destroy();
        }
    });

    it("shows H3 pressed while the caret is in an agent-authored H4 and toggles it back to normal text", async () => {
        const editor = editorFor("#### Stufe 4");
        try {
            renderToolbar(editor);
            focusEditor(editor);

            const h3Button = screen.getByRole("button", { name: "canvas.toolbar.heading_3" });
            await waitFor(() => expect(h3Button).toHaveAttribute("aria-pressed", "true"));

            await user.click(h3Button);
            await waitFor(() => {
                expect(editor.getHTML()).not.toContain("<h3>");
                expect(editor.getHTML()).not.toContain("<h4>");
            });
        } finally {
            editor.destroy();
        }
    });

    it.each(["##### Stufe 5", "###### Stufe 6"])("toggles agent-authored %s back to normal text with the H3 button", async markdown => {
        const editor = editorFor(markdown);
        try {
            renderToolbar(editor);
            focusEditor(editor);

            const h3Button = screen.getByRole("button", { name: "canvas.toolbar.heading_3" });
            await waitFor(() => expect(h3Button).toHaveAttribute("aria-pressed", "true"));

            await user.click(h3Button);
            await waitFor(() => {
                // The conversion may leave an empty trailing block; only the
                // heading node itself must be gone.
                expect(editor.getHTML()).not.toMatch(/<h[3-6]/);
                expect(editor.getHTML()).toContain(`<p>${markdown.replace(/^#+ /, "")}</p>`);
            });
        } finally {
            editor.destroy();
        }
    });
});

describe("CanvasToolbar export failure toast", () => {
    const user = userEvent.setup();

    const exportPdf = async () => {
        const editor = editorFor("Text");
        try {
            renderToolbar(editor);
            await user.click(screen.getByRole("button", { name: "canvas.toolbar.export" }));
            await user.click(screen.getByRole("menuitem", { name: "canvas.toolbar.export_pdf" }));
            await waitFor(() => expect(showWarningMock).toHaveBeenCalled());
        } finally {
            editor.destroy();
        }
    };

    const assertWarned = async (): Promise<unknown[]> => {
        await exportPdf();
        expect(showWarningMock.mock.calls).toHaveLength(1);
        return showWarningMock.mock.calls[0];
    };

    const capturedMessage = async (): Promise<{ container: HTMLElement }> => {
        const [, message] = await assertWarned();
        return render(message as ReactNode);
    };

    const bullets = (container: HTMLElement): string[] => [...container.querySelectorAll("li")].map(li => li.textContent ?? "");

    beforeEach(() => {
        showWarningMock.mockClear();
        inlineApprovedImagesMock.mockReset();
        inlineApprovedImagesMock.mockResolvedValue({ html: "<p>Text</p>", rejectedImages: [], failedImages: [], oversizedImages: [] });
    });

    afterEach(() => {
        cleanup();
    });

    it("warns with one bullet per non-zero failure reason", async () => {
        exportCanvasApiMock.mockResolvedValue({
            blob: new Blob([], { type: "application/pdf" }),
            imageFailures: { forbidden: 3, unsupported: 2, tooLarge: 1, error: 0 }
        });

        const { container } = await capturedMessage();

        expect(container.textContent).toContain("canvas.toolbar.export_images_failed_intro");
        expect(bullets(container)).toStrictEqual([
            'canvas.toolbar.export_images_failure_forbidden {"count":3}',
            'canvas.toolbar.export_images_failure_unsupported {"count":2}',
            'canvas.toolbar.export_images_failure_too_large {"count":1}'
        ]);
    });

    it("merges the browser-refused images into the forbidden count", async () => {
        exportCanvasApiMock.mockResolvedValue({
            blob: new Blob([], { type: "application/pdf" }),
            imageFailures: { forbidden: 3, unsupported: 0, tooLarge: 0, error: 0 }
        });
        inlineApprovedImagesMock.mockResolvedValue({
            html: "<p>Text</p>",
            rejectedImages: ["https://example.com/a.png", "https://example.com/a.png", "https://example.com/b.png"],
            failedImages: [],
            oversizedImages: []
        });

        const { container } = await capturedMessage();

        expect(bullets(container)).toStrictEqual(['canvas.toolbar.export_images_failure_forbidden {"count":5}']);
    });

    it("merges the oversized images into the too-large count", async () => {
        exportCanvasApiMock.mockResolvedValue({
            blob: new Blob([], { type: "application/pdf" }),
            imageFailures: { forbidden: 0, unsupported: 0, tooLarge: 1, error: 0 }
        });
        inlineApprovedImagesMock.mockResolvedValue({
            html: "<p>Text</p>",
            rejectedImages: [],
            failedImages: [],
            oversizedImages: ["https://example.com/x.png", "https://example.com/y.png"]
        });

        const { container } = await capturedMessage();

        expect(bullets(container)).toStrictEqual(['canvas.toolbar.export_images_failure_too_large {"count":3}']);
    });

    it("adds broken browser-side images as their own bullet", async () => {
        exportCanvasApiMock.mockResolvedValue({
            blob: new Blob([], { type: "application/pdf" }),
            imageFailures: { forbidden: 0, unsupported: 0, tooLarge: 0, error: 0 }
        });
        inlineApprovedImagesMock.mockResolvedValue({
            html: "<p>Text</p>",
            rejectedImages: [],
            failedImages: ["https://example.com/blocked.png"],
            oversizedImages: []
        });

        const [title, message] = await assertWarned();
        expect(title).toBe('canvas.toolbar.export_images_failed_title {"filename":"Canvas.pdf"}');
        expect(bullets(render(message as ReactNode).container)).toStrictEqual(['canvas.toolbar.export_images_failure_load_failed {"count":1}']);
    });

    it("names the export file in the warning title", async () => {
        exportCanvasApiMock.mockResolvedValue({
            blob: new Blob([], { type: "application/pdf" }),
            imageFailures: { forbidden: 1, unsupported: 0, tooLarge: 0, error: 0 }
        });
        const editor = editorFor("Text");
        try {
            render(<CanvasToolbar editor={editor} controller={controllerStub} onOpenVersions={vi.fn()} disabled={false} chatTitle="Kita Gebühren" />);
            await user.click(screen.getByRole("button", { name: "canvas.toolbar.export" }));
            await user.click(screen.getByRole("menuitem", { name: "canvas.toolbar.export_pdf" }));
            await waitFor(() => expect(showWarningMock).toHaveBeenCalled());
            expect(showWarningMock.mock.calls[0][0]).toBe('canvas.toolbar.export_images_failed_title {"filename":"Kita Gebühren.pdf"}');
        } finally {
            editor.destroy();
        }
    });
});

describe("CanvasToolbar export filename", () => {
    beforeEach(() => {
        inlineApprovedImagesMock.mockReset();
        inlineApprovedImagesMock.mockResolvedValue({ html: "<p>Inhalt</p>", rejectedImages: [], failedImages: [], oversizedImages: [] });
    });

    afterEach(() => {
        cleanup();
        showSuccessMock.mockClear();
        vi.restoreAllMocks();
    });

    /** Captures the download attribute of the anchor the toolbar clicks. */
    const captureDownload = () => {
        let download: string | undefined;
        vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
            download = this.download;
        });
        vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock");
        vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
        return () => download;
    };

    const exportMarkdown = async (props?: Partial<ComponentProps<typeof CanvasToolbar>>) => {
        cleanup();
        const editor = editorFor("Inhalt");
        try {
            render(<CanvasToolbar editor={editor} controller={controllerStub} onOpenVersions={vi.fn()} disabled={false} {...props} />);
            const readDownload = captureDownload();
            await userEvent.setup().click(screen.getByRole("button", { name: "canvas.toolbar.export" }));
            await userEvent.setup().click(await screen.findByRole("menuitem", { name: "canvas.toolbar.export_md" }));
            return readDownload();
        } finally {
            editor.destroy();
        }
    };

    it("uses the sanitized chat title as file name and confirms the download", async () => {
        expect(await exportMarkdown({ chatTitle: "Beantragung: Zuschüsse?" })).toBe("Beantragung_ Zuschüsse_.md");
        expect(showSuccessMock).toHaveBeenCalledWith('canvas.toolbar.export_started {"filename":"Beantragung_ Zuschüsse_.md"}');
    });

    it("falls back to Canvas without a chat title and for the unnamed placeholder", async () => {
        expect(await exportMarkdown()).toBe("Canvas.md");
        expect(await exportMarkdown({ chatTitle: "components.history.unnamed_chat" })).toBe("Canvas.md");
    });

    it("joins the prefix with the chat title", async () => {
        expect(await exportMarkdown({ chatTitle: "Zuschüsse", titlePrefix: "Antragsassistent" })).toBe("Antragsassistent - Zuschüsse.md");
        expect(await exportMarkdown({ titlePrefix: "Antragsassistent" })).toBe("Antragsassistent - Canvas.md");
    });

    it("names backend exports with the same base name and target extension", async () => {
        exportCanvasApiMock.mockResolvedValue({
            blob: new Blob([], { type: "application/pdf" }),
            imageFailures: { forbidden: 0, unsupported: 0, tooLarge: 0, error: 0 }
        });
        const editor = editorFor("Inhalt");
        try {
            render(<CanvasToolbar editor={editor} controller={controllerStub} onOpenVersions={vi.fn()} disabled={false} chatTitle="Kita Gebühren" />);
            const readDownload = captureDownload();
            await userEvent.setup().click(screen.getByRole("button", { name: "canvas.toolbar.export" }));
            await userEvent.setup().click(await screen.findByRole("menuitem", { name: "canvas.toolbar.export_pdf" }));
            await waitFor(() => expect(readDownload()).toBe("Kita Gebühren.pdf"));
            expect(showSuccessMock).toHaveBeenCalledWith('canvas.toolbar.export_started {"filename":"Kita Gebühren.pdf"}');
        } finally {
            editor.destroy();
        }
    });
});
