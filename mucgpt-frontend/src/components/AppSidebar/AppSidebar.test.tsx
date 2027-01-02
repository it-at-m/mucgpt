// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MenuItem } from "@fluentui/react-components";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { useCallback, useRef } from "react";
import { expect, it, vi } from "vitest";

import { useComposerFocusRequest } from "../QuestionInput/composerFocus";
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

const NEW_CHAT_SHORTCUT = "{Control>}{Shift>}o{/Shift}{/Control}";
const SIDEBAR_SHORTCUT = "{Control>}{Shift>}s{/Shift}{/Control}";

it.each([
    ["/discovery", /^\/chat\?new=\d+$/],
    ["/assistant/a1", /^\/assistant\/a1\?new=\d+$/]
])("starts a new chat with the keyboard shortcut from %s", async (path, expected) => {
    renderSidebarAt(path);

    await userEvent.keyboard(NEW_CHAT_SHORTCUT);

    expect(screen.getByTestId("location").textContent).toMatch(expected);
});

it("opens and closes the sidebar with the keyboard shortcut and leaves the focus where it was", async () => {
    const onToggleCollapsed = vi.fn();
    render(
        <MemoryRouter initialEntries={["/chat"]}>
            <UnifiedHistoryProvider>
                <AppSidebar collapsed={false} isMobile={false} onToggleCollapsed={onToggleCollapsed} logoSrc="" appTitle="MUCGPT" appTitleAriaLabel="MUCGPT" />
                <textarea aria-label="composer" />
            </UnifiedHistoryProvider>
        </MemoryRouter>
    );
    await userEvent.click(screen.getByRole("textbox", { name: "composer" }));

    await userEvent.keyboard(SIDEBAR_SHORTCUT);

    expect(onToggleCollapsed).toHaveBeenCalledOnce();
    expect(screen.getByRole("textbox", { name: "composer" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "app_sidebar.close_navigation" })).toHaveAttribute("aria-keyshortcuts", "Control+Shift+S");
    expect(screen.getByRole("button", { name: "app_sidebar.start_new_chat" })).toHaveAttribute("aria-keyshortcuts", "Control+Shift+O");
});

it("leaves the shortcuts to the desktop sidebar on phones", async () => {
    const onToggleCollapsed = vi.fn();
    render(
        <MemoryRouter initialEntries={["/discovery"]}>
            <UnifiedHistoryProvider>
                <AppSidebar collapsed={false} isMobile onToggleCollapsed={onToggleCollapsed} logoSrc="" appTitle="MUCGPT" appTitleAriaLabel="MUCGPT" />
                <CurrentLocation />
            </UnifiedHistoryProvider>
        </MemoryRouter>
    );

    await userEvent.keyboard(NEW_CHAT_SHORTCUT + SIDEBAR_SHORTCUT);

    expect(screen.getByTestId("location")).toHaveTextContent("/discovery");
    expect(onToggleCollapsed).not.toHaveBeenCalled();
});

it("gets the new chat ready to type into on the desktop", async () => {
    const Composer = () => {
        const ref = useRef<HTMLTextAreaElement>(null);
        useComposerFocusRequest(useCallback(() => ref.current?.focus(), []));
        return <textarea ref={ref} aria-label="composer" />;
    };
    render(
        <MemoryRouter initialEntries={["/discovery"]}>
            <UnifiedHistoryProvider>
                <AppSidebar collapsed={false} isMobile={false} logoSrc="" appTitle="MUCGPT" appTitleAriaLabel="MUCGPT" />
                <Routes>
                    <Route path="/chat" element={<Composer />} />
                    <Route path="*" element={null} />
                </Routes>
            </UnifiedHistoryProvider>
        </MemoryRouter>
    );

    await userEvent.keyboard(NEW_CHAT_SHORTCUT);

    expect(screen.getByRole("textbox", { name: "composer" })).toHaveFocus();
});

it("keeps the collapsed sidebar closed when an entry of its settings menu is clicked", async () => {
    const onToggleCollapsed = vi.fn();
    render(
        <MemoryRouter>
            <UnifiedHistoryProvider>
                <AppSidebar
                    collapsed
                    isMobile={false}
                    onToggleCollapsed={onToggleCollapsed}
                    utilitiesContent={<MenuItem>entry</MenuItem>}
                    logoSrc=""
                    appTitle="MUCGPT"
                    appTitleAriaLabel="MUCGPT"
                />
            </UnifiedHistoryProvider>
        </MemoryRouter>
    );

    await userEvent.click(screen.getByRole("button", { name: "common.settings" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "entry" }));
    expect(onToggleCollapsed).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("navigation"));
    expect(onToggleCollapsed).toHaveBeenCalledOnce();
});
