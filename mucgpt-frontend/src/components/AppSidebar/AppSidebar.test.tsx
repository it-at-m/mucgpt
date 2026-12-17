// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { expect, it, vi } from "vitest";

import { UnifiedHistoryProvider, useUnifiedHistoryRegistration } from "../UnifiedHistory";
import { AppSidebar } from "./AppSidebar";

vi.mock("react-i18next", () => {
    const t = (key: string, fallback?: string) => (typeof fallback === "string" ? fallback : key);
    return { useTranslation: () => ({ t, i18n: { language: "DE", resolvedLanguage: "DE" } }) };
});

const CHAT_CONTEXT = { kind: "chat" } as const;
const ASSISTANT_CONTEXT = { kind: "assistant", assistantId: "assistant-1", canStartNewChat: true } as const;
const UNUSABLE_ASSISTANT_CONTEXT = { kind: "assistant", assistantId: "assistant-1", canStartNewChat: false } as const;

const ChatPage = () => {
    useUnifiedHistoryRegistration(CHAT_CONTEXT);
    return null;
};

const AssistantPage = ({ context }: { context: typeof ASSISTANT_CONTEXT | typeof UNUSABLE_ASSISTANT_CONTEXT }) => {
    useUnifiedHistoryRegistration(context);
    return null;
};

const CurrentLocation = () => {
    const location = useLocation();
    return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
};

const renderSidebarAt = (
    path: string,
    onNavigate = vi.fn(),
    assistantContext: typeof ASSISTANT_CONTEXT | typeof UNUSABLE_ASSISTANT_CONTEXT = ASSISTANT_CONTEXT
) => {
    const assistantPage = <AssistantPage context={assistantContext} />;
    render(
        <MemoryRouter initialEntries={[path]}>
            <UnifiedHistoryProvider>
                <AppSidebar collapsed={false} isMobile={false} onNavigate={onNavigate} logoSrc="" appTitle="MUCGPT" appTitleAriaLabel="MUCGPT" />
                <Routes>
                    <Route path="/chat" element={<ChatPage />} />
                    <Route path="/assistant/:id" element={assistantPage} />
                    <Route path="/communityassistant/:id" element={assistantPage} />
                    <Route path="/owned/communityassistant/:id" element={assistantPage} />
                    <Route path="/deleted/communityassistant/:id" element={assistantPage} />
                    <Route path="*" element={null} />
                </Routes>
                <CurrentLocation />
            </UnifiedHistoryProvider>
        </MemoryRouter>
    );
    return onNavigate;
};

const clickNewChat = () => userEvent.click(screen.getByRole("button", { name: "app_sidebar.start_new_chat" }));

it.each(["/chat", "/discovery"])("starts a new free chat without a dialog from %s", async path => {
    const onNavigate = renderSidebarAt(path);

    await clickNewChat();

    expect(screen.getByTestId("location")).toHaveTextContent(/^\/chat\?new=\d+$/);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onNavigate).toHaveBeenCalledOnce();
});

it.each(["/assistant/a1", "/communityassistant/c1", "/owned/communityassistant/o1", "/deleted/communityassistant/d1"])(
    "starts a new chat with the current assistant from %s",
    async path => {
        const onNavigate = renderSidebarAt(path);

        await clickNewChat();

        expect(screen.getByTestId("location").textContent).toMatch(new RegExp(`^${path}\\?new=\\d+$`));
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(onNavigate).toHaveBeenCalledOnce();
    }
);

it("starts a fresh chat again when the current assistant chat was just reset", async () => {
    renderSidebarAt("/assistant/a1?new=1");

    await clickNewChat();

    const location = screen.getByTestId("location").textContent;
    expect(location).toMatch(/^\/assistant\/a1\?new=\d+$/);
    expect(location).not.toBe("/assistant/a1?new=1");
});

it.each(["/assistant/a1", "/communityassistant/c1", "/owned/communityassistant/o1", "/deleted/communityassistant/d1"])(
    "starts a new free chat from %s when no new chat with the current assistant is possible",
    async path => {
        const onNavigate = renderSidebarAt(path, vi.fn(), UNUSABLE_ASSISTANT_CONTEXT);

        await clickNewChat();

        expect(screen.getByTestId("location")).toHaveTextContent(/^\/chat\?new=\d+$/);
        expect(onNavigate).toHaveBeenCalledOnce();
    }
);
