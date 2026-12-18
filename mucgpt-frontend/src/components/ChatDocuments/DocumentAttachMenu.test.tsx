// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { listDocumentsApi } from "../../api/documents-client";
import type { DocumentLibraryEntry } from "../../api/models";
import { DEFAULT_APP_CONFIG } from "../../constants";
import { ConfigContext } from "../../context/ConfigContext";
import { getStoredParsedDocuments } from "../../service/parsedDocumentStorage";
import { DocumentAttachMenu } from "./DocumentAttachMenu";

vi.mock("react-i18next", () => {
    const t = (key: string) => key;
    return { useTranslation: () => ({ t }) };
});
vi.mock("../../api/documents-client", () => ({ listDocumentsApi: vi.fn() }));
vi.mock("../../service/parsedDocumentStorage", () => ({ getStoredParsedDocuments: vi.fn(() => []) }));

const entry = (overrides: Partial<DocumentLibraryEntry> = {}): DocumentLibraryEntry => ({
    id: "ready",
    filename: "Policy.txt",
    mime_type: "text/plain",
    original_size: 5,
    text_length: 5,
    preview: "text",
    preview_kind: "initial_excerpt",
    path: "/documents/ready.txt",
    created_at: "2026-11-02",
    guardrails: { sensitive_content: { findings: [], occurrences: [], confirmed_at: null } },
    status: "ready",
    ...overrides
});

const openMenu = (onToggleDocument = vi.fn()) => {
    render(<DocumentAttachMenu documents={[]} onToggleDocument={onToggleDocument} onUploadFiles={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "document_library.menu_trigger" }));
    return onToggleDocument;
};

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getStoredParsedDocuments).mockReturnValue([]);
});

it("explains an empty library inside the submenu", async () => {
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
    openMenu();

    fireEvent.click(await screen.findByRole("menuitem", { name: "document_library.select_from_library" }));

    expect(await screen.findByRole("menuitem", { name: "document_library.menu_empty" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByText("document_library.menu_browser_documents_hint")).not.toBeInTheDocument();
});

it("moves keyboard focus to the documents once the loading item is replaced", async () => {
    let finishLoading: (documents: DocumentLibraryEntry[]) => void = () => {};
    vi.mocked(listDocumentsApi).mockReturnValue(new Promise(resolve => (finishLoading = resolve)));
    openMenu();

    fireEvent.click(await screen.findByRole("menuitem", { name: "document_library.select_from_library" }));
    const loadingItem = await screen.findByRole("menuitem", { name: "document_library.menu_loading" });
    expect(loadingItem).toHaveAttribute("aria-disabled", "true");
    loadingItem.focus();

    finishLoading([entry()]);

    await waitFor(() => expect(screen.getByRole("menuitemcheckbox", { name: "Policy.txt" })).toHaveFocus());
});

it("points to the documents page when documents only exist in this browser", async () => {
    vi.mocked(getStoredParsedDocuments).mockReturnValue([
        { id: "old", name: "Alt.pdf", content: "text", size: 4, mimeType: "application/pdf", lastModified: 0, fileSignature: "old", parsedAt: "2026-09-14" }
    ]);
    vi.mocked(listDocumentsApi).mockResolvedValue([]);
    openMenu();

    fireEvent.click(await screen.findByRole("menuitem", { name: "document_library.select_from_library" }));

    expect(await screen.findByText("document_library.menu_browser_documents_hint")).toBeInTheDocument();
    expect(screen.queryByText("document_library.menu_empty")).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /document_library.manage/ })).toHaveAttribute("href", "#/documents");
});

it("keeps the submenu open when its trigger is clicked again", async () => {
    vi.mocked(listDocumentsApi).mockResolvedValue([entry()]);
    openMenu();

    const trigger = await screen.findByRole("menuitem", { name: "document_library.select_from_library" });
    fireEvent.click(trigger);
    expect(await screen.findByRole("menuitemcheckbox", { name: "Policy.txt" })).toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByRole("menuitemcheckbox", { name: "Policy.txt" })).toBeInTheDocument();
});

it("attaches a library document from the submenu", async () => {
    const document = entry();
    vi.mocked(listDocumentsApi).mockResolvedValue([document]);
    const onToggleDocument = openMenu();

    fireEvent.click(await screen.findByRole("menuitem", { name: "document_library.select_from_library" }));
    fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: "Policy.txt" }));

    expect(onToggleDocument).toHaveBeenCalledWith(document, true);
});

it("does not show sensitive-content hints in the submenu", async () => {
    const emailFinding = [{ category: "email" as const, kind: "pii" as const, confidence: "certain" as const, count: 1 }];
    vi.mocked(listDocumentsApi).mockResolvedValue([
        entry({
            id: "confirmed",
            filename: "Confirmed.docx",
            guardrails: { sensitive_content: { findings: emailFinding, occurrences: [], confirmed_at: "2026-12-08T14:32:00.000Z" } }
        }),
        entry({
            id: "unconfirmed",
            filename: "Unconfirmed.docx",
            guardrails: { sensitive_content: { findings: emailFinding, occurrences: [], confirmed_at: null } }
        })
    ]);
    openMenu();

    fireEvent.click(await screen.findByRole("menuitem", { name: "document_library.select_from_library" }));
    const confirmedItem = await screen.findByRole("menuitemcheckbox", { name: /Confirmed\.docx/ });
    const unconfirmedItem = screen.getByRole("menuitemcheckbox", { name: /Unconfirmed\.docx/ });

    expect(confirmedItem).not.toHaveTextContent("document_library.guardrails_menu_hint");
    expect(unconfirmedItem).not.toHaveTextContent("document_library.guardrails_menu_hint");
});

it("shows only the confidentiality level as compact secondary content for ready documents", async () => {
    const config = {
        ...DEFAULT_APP_CONFIG,
        classifications: {
            confidentiality: {
                levels: [{ id: "internal", value: 1, title: "Beispielstufe 2", supported: true }]
            },
            personal_data: {
                levels: [
                    { id: "none", value: 0, title: "Keine personenbezogenen oder personenbeziehbaren Daten", supported: true },
                    { id: "personal", value: 1, title: "Enthalten", supported: false }
                ]
            }
        }
    };
    vi.mocked(listDocumentsApi).mockResolvedValue([
        entry({
            id: "unchanged",
            filename: "Brief.docx",
            source_confidentiality_level_id: "internal",
            confidentiality_level_id: "internal",
            source_personal_data_level_id: "none",
            personal_data_level_id: "none",
            attachable: true
        })
    ]);

    render(
        <ConfigContext.Provider value={config}>
            <DocumentAttachMenu documents={[]} onToggleDocument={vi.fn()} onUploadFiles={vi.fn()} />
        </ConfigContext.Provider>
    );
    fireEvent.click(screen.getByRole("button", { name: "document_library.menu_trigger" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "document_library.select_from_library" }));

    const item = await screen.findByRole("menuitemcheckbox", { name: /Brief\.docx/ });
    expect(item).toHaveTextContent("Beispielstufe 2");
    expect(item).not.toHaveTextContent("Keine personenbezogenen");
    expect(item).not.toHaveTextContent("→");
});

it("exposes a truncated confidentiality level in full as a tooltip", async () => {
    const longTitle = "Beispielstufe mit einem sehr langen konfigurierten Titel";
    const config = {
        ...DEFAULT_APP_CONFIG,
        classifications: {
            confidentiality: { levels: [{ id: "internal", value: 1, title: longTitle, supported: true }] },
            personal_data: { levels: [{ id: "none", value: 0, title: "Keine", supported: true }] }
        }
    };
    vi.mocked(listDocumentsApi).mockResolvedValue([
        entry({
            id: "long",
            filename: "Brief.docx",
            source_confidentiality_level_id: "internal",
            confidentiality_level_id: "internal",
            source_personal_data_level_id: "none",
            personal_data_level_id: "none",
            attachable: true
        })
    ]);

    render(
        <ConfigContext.Provider value={config}>
            <DocumentAttachMenu documents={[]} onToggleDocument={vi.fn()} onUploadFiles={vi.fn()} />
        </ConfigContext.Provider>
    );
    fireEvent.click(screen.getByRole("button", { name: "document_library.menu_trigger" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "document_library.select_from_library" }));

    const item = await screen.findByRole("menuitemcheckbox", { name: /Brief\.docx/ });
    expect(within(item).getByText(longTitle)).toHaveAttribute("title", longTitle);
});
