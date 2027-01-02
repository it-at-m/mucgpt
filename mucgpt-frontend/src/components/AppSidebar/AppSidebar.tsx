import { Divider, Tooltip } from "@fluentui/react-components";
import {
    Bot20Regular,
    ChatAdd20Regular,
    ChevronLeft24Regular,
    ChevronRight24Regular,
    Dismiss24Regular,
    DocumentMultiple20Regular,
    PeopleCommunity20Regular,
    WrenchScrewdriver20Regular,
    Shield20Regular
} from "@fluentui/react-icons";
import { useLocation, useNavigate } from "react-router-dom";
import { useContext, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactElement, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { useUnifiedHistory } from "../UnifiedHistory";
import { UserSidebarProfile } from "../UserSidebarProfile/UserSidebarProfile";
import { Button } from "../../ui/Button";
import { UserContext } from "../../pages/layout/UserContextProvider";
import { useConfigContext } from "../../context/ConfigContext";
import { requestComposerFocus } from "../QuestionInput/composerFocus";
import { formatKeyboardShortcut, getAriaKeyShortcuts, KEYBOARD_SHORTCUTS, useKeyboardShortcut, type KeyboardShortcut } from "../../hooks/useKeyboardShortcut";
import styles from "./AppSidebar.module.css";
import itemStyles from "./SidebarItem.module.css";

interface AppSidebarProps {
    collapsed: boolean;
    isMobile: boolean;
    onToggleCollapsed?: () => void;
    onNavigate?: () => void;
    secondaryContent?: ReactNode | null;
    secondaryTitle?: string | null;
    utilitiesContent?: ReactNode | null;
    utilitiesTriggerRef?: Ref<HTMLButtonElement>;
    logoSrc: string;
    appTitle: string;
    appTitleAriaLabel: string;
}

interface NavigationItem {
    id: string;
    kind: "link" | "action";
    label: string;
    ariaLabel: string;
    to?: string;
    icon: ReactElement;
    isActive: boolean;
}

const isAssistantRoute = (pathname: string) => {
    const normalizedPathname = pathname.replace(/\/+$/, "");

    return (
        normalizedPathname === "/discovery" ||
        normalizedPathname.startsWith("/discovery/") ||
        normalizedPathname.startsWith("/assistant/") ||
        normalizedPathname.startsWith("/communityassistant/") ||
        normalizedPathname.startsWith("/owned/communityassistant/") ||
        normalizedPathname.startsWith("/deleted/communityassistant/")
    );
};

const isPlainLeftClick = (event: MouseEvent) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

export const AppSidebar = ({
    collapsed,
    isMobile,
    onToggleCollapsed,
    onNavigate,
    secondaryContent = null,
    secondaryTitle = null,
    utilitiesContent = null,
    utilitiesTriggerRef,
    logoSrc,
    appTitle,
    appTitleAriaLabel
}: AppSidebarProps) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const location = useLocation();
    const { pageContext } = useUnifiedHistory();
    const { isAdmin } = useContext(UserContext);
    const { document_processing_enabled: isDocumentProcessingEnabled } = useConfigContext();
    const [visibleTooltip, setVisibleTooltip] = useState<string | null>(null);
    const handleTooltipVisibility = (id: string, visible: boolean) => {
        setVisibleTooltip(current => (visible ? id : current === id ? null : current));
    };
    const isCurrentAssistantChatRoute =
        pageContext?.kind === "assistant" &&
        (/^\/assistant\/[^/]+$/.test(location.pathname) ||
            /^\/communityassistant\/[^/]+$/.test(location.pathname) ||
            /^\/owned\/communityassistant\/[^/]+$/.test(location.pathname) ||
            /^\/deleted\/communityassistant\/[^/]+$/.test(location.pathname));

    const navigationItems = useMemo<NavigationItem[]>(
        () => [
            {
                id: "new-chat",
                kind: "action",
                label: t("app_sidebar.new_chat"),
                ariaLabel: t("app_sidebar.start_new_chat"),
                icon: <ChatAdd20Regular />,
                isActive: false
            },
            {
                id: "assistants",
                kind: "link",
                label: t("app_sidebar.assistants"),
                ariaLabel: t("app_sidebar.go_assistants"),
                to: "/discovery",
                icon: <Bot20Regular />,
                isActive: isAssistantRoute(location.pathname)
            },
            ...(isDocumentProcessingEnabled
                ? [
                      {
                          id: "documents",
                          kind: "link" as const,
                          label: t("document_library.nav_label"),
                          ariaLabel: t("document_library.nav_aria"),
                          to: "/documents",
                          icon: <DocumentMultiple20Regular />,
                          isActive: location.pathname.startsWith("/documents")
                      }
                  ]
                : []),
            ...(isAdmin
                ? [
                      {
                          id: "admin-assistants",
                          kind: "link" as const,
                          label: t("app_sidebar.admin_assistants", "All assistants"),
                          ariaLabel: t("app_sidebar.go_admin_assistants", "Open all assistants"),
                          to: "/admin/assistants",
                          icon: <PeopleCommunity20Regular />,
                          isActive: location.pathname.startsWith("/admin/assistants")
                      },
                      {
                          id: "legal-review",
                          kind: "link" as const,
                          label: t("app_sidebar.legal_review", "Legal review"),
                          ariaLabel: t("app_sidebar.go_legal_review", "Open legal review"),
                          to: "/admin/legal-review",
                          icon: <Shield20Regular />,
                          isActive: location.pathname.startsWith("/admin/legal-review")
                      },
                      {
                          id: "admin-mcp-tools",
                          kind: "link" as const,
                          label: t("admin.mcp_tools.nav"),
                          ariaLabel: t("admin.mcp_tools.nav"),
                          to: "/admin/mcp-tools",
                          icon: <WrenchScrewdriver20Regular />,
                          isActive: location.pathname.startsWith("/admin/mcp-tools")
                      }
                  ]
                : [])
        ],
        [isAdmin, isDocumentProcessingEnabled, location.pathname, t]
    );

    const handleNavigate = (to: string) => {
        navigate(to);
        onNavigate?.();
    };

    const handleNewChat = () => {
        const startsAssistantChat = isCurrentAssistantChatRoute && pageContext.canStartNewChat;
        const basePath = startsAssistantChat ? location.pathname : "/chat";
        handleNavigate(`${basePath}?new=${Date.now()}`);
        // A new chat is ready to type into; on phones the focus would open the on-screen keyboard over the start page.
        if (!isMobile) requestComposerFocus();
    };

    const handleNavLinkClick = (event: MouseEvent<HTMLAnchorElement>, to: string) => {
        if (!isPlainLeftClick(event)) {
            return;
        }
        event.preventDefault();
        handleNavigate(to);
    };

    const handleHomeClick = (event: MouseEvent<HTMLElement>) => {
        if (!isPlainLeftClick(event)) {
            return;
        }
        event.preventDefault();
        navigate("/");
        onNavigate?.();
    };

    // Clicking empty space in the collapsed rail also expands it; clicks on
    // real controls (buttons/links) are left to their own handlers.
    const handleBodyClick = (event: MouseEvent<HTMLDivElement>) => {
        if (!isExpandableRail) {
            return;
        }
        const target = event.target as HTMLElement;
        // React also bubbles clicks from portaled menus up to here.
        if (!event.currentTarget.contains(target) || target.closest("button, a")) {
            return;
        }
        onToggleCollapsed?.();
    };

    const isCollapsed = collapsed && !isMobile;
    const collapseButtonRef = useRef<HTMLButtonElement>(null);
    const expandButtonRef = useRef<HTMLButtonElement>(null);
    const restoreToggleFocusRef = useRef(false);
    const handleToggleCollapsed = () => {
        restoreToggleFocusRef.current = true;
        setVisibleTooltip(null);
        onToggleCollapsed?.();
    };

    useEffect(() => {
        if (restoreToggleFocusRef.current) {
            (isCollapsed ? expandButtonRef : collapseButtonRef).current?.focus();
            restoreToggleFocusRef.current = false;
        }
    }, [isCollapsed]);
    const toggleLabel = isCollapsed ? t("app_sidebar.open_navigation") : t("app_sidebar.close_navigation");
    const isExpandableRail = isCollapsed && !!onToggleCollapsed;
    const withShortcut = (label: string, shortcut: KeyboardShortcut) => (isMobile ? label : `${label} (${formatKeyboardShortcut(shortcut, t)})`);
    const ariaKeyShortcuts = (shortcut: KeyboardShortcut) => (isMobile ? undefined : getAriaKeyShortcuts(shortcut));

    // Only the desktop sidebar listens; the phone layout has no keyboard to use the shortcuts.
    useKeyboardShortcut(KEYBOARD_SHORTCUTS.newChat, handleNewChat, !isMobile);
    // Unlike the toggle button, the shortcut leaves the focus where the user works.
    useKeyboardShortcut(
        KEYBOARD_SHORTCUTS.toggleSidebar,
        () => {
            setVisibleTooltip(null);
            onToggleCollapsed?.();
        },
        !isMobile && !!onToggleCollapsed
    );
    return (
        <div className={`${styles.root} ${isMobile ? styles.rootMobile : ""}`}>
            <div className={`${styles.body} ${isExpandableRail ? styles.bodyExpandable : ""}`} onClick={isExpandableRail ? handleBodyClick : undefined}>
                <div className={styles.content}>
                    <div className={styles.brandHeader}>
                        <Button
                            as="a"
                            href="/"
                            appearance="transparent"
                            size="large"
                            className={`${itemStyles.control} ${styles.brandButton} ${isCollapsed ? itemStyles.collapsed : ""}`}
                            icon={{ className: itemStyles.icon, children: <img src={logoSrc} alt="" className={styles.brandLogo} /> }}
                            aria-label={t("common.home_link", "Zur Startseite")}
                            onClick={handleHomeClick}
                        >
                            <span className={itemStyles.label} aria-hidden={isCollapsed}>
                                <span className={`${itemStyles.text} ${styles.brandTitle}`} aria-label={appTitleAriaLabel}>
                                    {appTitle}
                                </span>
                            </span>
                        </Button>
                        {onToggleCollapsed && (
                            <Tooltip
                                content={withShortcut(toggleLabel, KEYBOARD_SHORTCUTS.toggleSidebar)}
                                relationship="description"
                                positioning="after"
                                visible={!isCollapsed && visibleTooltip === "collapse"}
                                onVisibleChange={(_, data) => handleTooltipVisibility("collapse", data.visible)}
                            >
                                <Button
                                    ref={collapseButtonRef}
                                    appearance="subtle"
                                    size="small"
                                    className={`${styles.topCollapseButton} ${isCollapsed ? styles.topCollapseButtonHidden : ""}`}
                                    icon={isMobile ? <Dismiss24Regular /> : <ChevronLeft24Regular />}
                                    aria-label={toggleLabel}
                                    aria-keyshortcuts={ariaKeyShortcuts(KEYBOARD_SHORTCUTS.toggleSidebar)}
                                    aria-expanded={true}
                                    aria-hidden={isCollapsed}
                                    tabIndex={isCollapsed ? -1 : undefined}
                                    onClick={handleToggleCollapsed}
                                />
                            </Tooltip>
                        )}
                    </div>

                    <nav className={styles.navGroup}>
                        {navigationItems.map(item => {
                            const navItemClassName = `${itemStyles.control} ${styles.navButton} ${isCollapsed ? itemStyles.collapsed : ""}`;
                            const navLabel = (
                                <span className={itemStyles.label} aria-hidden={isCollapsed}>
                                    <span className={`${itemStyles.text} ${styles.navLabel}`}>{item.label}</span>
                                </span>
                            );
                            const icon = { className: itemStyles.icon, children: item.icon };
                            const navItem =
                                item.kind === "link" && item.to ? (
                                    <Button
                                        as="a"
                                        // The app uses a hash router, so new-tab and modified clicks need the hash URL.
                                        href={`#${item.to}`}
                                        appearance="subtle"
                                        icon={icon}
                                        className={navItemClassName}
                                        aria-label={item.ariaLabel}
                                        aria-current={item.isActive ? "page" : undefined}
                                        onClick={event => handleNavLinkClick(event, item.to!)}
                                    >
                                        {navLabel}
                                    </Button>
                                ) : (
                                    <Button
                                        appearance="subtle"
                                        icon={icon}
                                        className={navItemClassName}
                                        aria-label={item.ariaLabel}
                                        aria-keyshortcuts={ariaKeyShortcuts(KEYBOARD_SHORTCUTS.newChat)}
                                        onClick={handleNewChat}
                                    >
                                        {navLabel}
                                    </Button>
                                );

                            return (
                                <Tooltip
                                    key={item.id}
                                    content={item.kind === "action" ? withShortcut(item.label, KEYBOARD_SHORTCUTS.newChat) : item.label}
                                    relationship="description"
                                    positioning="after"
                                    visible={isCollapsed && visibleTooltip === item.id}
                                    onVisibleChange={(_, data) => handleTooltipVisibility(item.id, data.visible)}
                                >
                                    {navItem}
                                </Tooltip>
                            );
                        })}
                    </nav>

                    {secondaryContent && secondaryTitle && (
                        <div className={styles.secondaryGroup} hidden={collapsed && !isMobile}>
                            <section className={styles.secondarySection} aria-label={secondaryTitle}>
                                <div className={styles.secondaryPanelContent}>{secondaryContent}</div>
                            </section>
                        </div>
                    )}
                </div>

                {isExpandableRail && (
                    <Tooltip
                        content={withShortcut(toggleLabel, KEYBOARD_SHORTCUTS.toggleSidebar)}
                        relationship="description"
                        positioning="after"
                        visible={visibleTooltip === "expand"}
                        onVisibleChange={(_, data) => handleTooltipVisibility("expand", data.visible)}
                    >
                        <Button
                            ref={expandButtonRef}
                            appearance="subtle"
                            size="small"
                            className={styles.expandButton}
                            icon={<ChevronRight24Regular />}
                            aria-label={toggleLabel}
                            aria-keyshortcuts={ariaKeyShortcuts(KEYBOARD_SHORTCUTS.toggleSidebar)}
                            aria-expanded={false}
                            onClick={handleToggleCollapsed}
                        />
                    </Tooltip>
                )}

                <div className={styles.footer}>
                    {utilitiesContent && (
                        <div className={styles.footerSection}>
                            <Divider className={styles.edgeDivider} />
                            <UserSidebarProfile
                                collapsed={collapsed}
                                isMobile={isMobile}
                                utilitiesContent={utilitiesContent}
                                utilitiesTriggerRef={utilitiesTriggerRef}
                            />
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
