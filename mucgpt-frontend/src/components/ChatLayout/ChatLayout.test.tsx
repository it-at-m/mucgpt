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

it("shows the switcher in front of the chat title, outside the heading", () => {
    renderLayout({ headerSwitcher: <button>Meeting Minutes</button> });

    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent(/^Projektplanung$/);
    const switcher = screen.getByRole("button", { name: "Meeting Minutes" });
    expect(heading).not.toContainElement(switcher);
    expect(switcher.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Projektplanung" })).not.toBeInTheDocument();
});

it("keeps the heading but no separator while the chat has no title yet", () => {
    renderLayout({ header: "Unbenannter Chat", headerSwitcher: <button>Freier Chat</button>, headerTitlePending: true });

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Unbenannter Chat");
    expect(screen.getByRole("button", { name: "Freier Chat" })).toBeInTheDocument();
    expect(screen.queryByText("/")).not.toBeInTheDocument();
});

it("shows only the header content without a switcher", () => {
    renderLayout({ header: <button>Freier Chat</button> });

    expect(screen.getByRole("heading", { level: 1 })).toContainElement(screen.getByRole("button", { name: "Freier Chat" }));
    expect(screen.queryByText("/")).not.toBeInTheDocument();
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
