// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { ChatLayout } from "./ChatLayout";

vi.mock("react-i18next", () => {
    const t = (key: string) => key;
    return { useTranslation: () => ({ t, i18n: { language: "DE", resolvedLanguage: "DE" } }) };
});

vi.mock("../ChatDisclaimer", () => ({ ChatDisclaimer: () => null }));

const renderLayout = (props: Partial<Parameters<typeof ChatLayout>[0]>) =>
    render(
        <ChatLayout
            answers={null}
            input={null}
            showStarterPrompts={false}
            header="Projektplanung"
            header_as_markdown={false}
            messages_description="messages"
            {...props}
        />
    );

it("names the chat's assistant in front of the chat title", () => {
    renderLayout({ headerAssistant: "Meeting Minutes" });

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^Projektplanung$/);
    const assistant = screen.getByText("Meeting Minutes").parentElement!;
    expect(assistant).toHaveTextContent("chat_header.assistant_prefix Meeting Minutes");
    expect(assistant.compareDocumentPosition(screen.getByRole("heading", { level: 1 })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Projektplanung" })).not.toBeInTheDocument();
});

it("shows only the title for a free chat", () => {
    renderLayout({});

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Projektplanung");
    expect(screen.queryByText("chat_header.assistant_prefix", { exact: false })).not.toBeInTheDocument();
});

it("shows the suggestions below the composer of an empty chat", () => {
    renderLayout({ showStarterPrompts: true, input: <textarea aria-label="composer" />, suggestions: <p>Vorschläge</p> });

    const composer = screen.getByRole("textbox", { name: "composer" });
    const suggestions = screen.getByText("Vorschläge");
    expect(composer.compareDocumentPosition(suggestions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("hides the suggestions once the chat has messages", () => {
    renderLayout({ showStarterPrompts: false, suggestions: <p>Vorschläge</p> });

    expect(screen.queryByText("Vorschläge")).not.toBeInTheDocument();
});
