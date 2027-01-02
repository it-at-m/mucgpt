import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { MenuDivider, DrawerBody, OverlayDrawer, FluentProvider, InlineDrawer } from "@fluentui/react-components";
import {
    Book24Regular,
    CalendarNote24Regular,
    DocumentBulletListMultiple24Regular,
    Keyboard24Regular,
    Lightbulb24Regular,
    Mail24Regular,
    Navigation24Regular,
    QuestionCircle24Regular,
    Warning24Regular
} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";

import styles from "./Layout.module.css";
import logo from "../../assets/edelweiss_white.svg";
import alternative_logo from "../../assets/mugg_tschibidi.png";
import logo_black from "../../assets/edelweiss.svg";
import { DEFAULTLANG, LanguageContext } from "../../components/LanguageSelector/LanguageContextProvider";
import { TermsOfUseDialog } from "../../components/TermsOfUseDialog";
import { ApplicationConfig } from "../../api";
import { STORAGE_KEYS } from "./LayoutHelper";
import { createMucgptTheme, createScaledTypographyTheme } from "../../ui/theme/fluentTheme";
import { createAppCssVars, getAppTokens } from "../../ui/theme/appTokens";
import { DEFAULTLLM, LLMContext } from "../../components/LLMSelector/LLMContextProvider";
import { AppThemeContext } from "../../ui/theme/AppThemeContext";
import { DEFAULT_APP_CONFIG, MOBILE_LAYOUT_BREAKPOINT } from "../../constants";
import { UserContextProvider } from "./UserContextProvider";
import { LanguageSelector } from "../../components/LanguageSelector";
import { ThemeSelector } from "../../components/ThemeSelector";
import { ThemePreference, useThemePreference } from "../../hooks/useThemePreference";
import { ExternalLinkMenuItem } from "../../components/ExternalLinkMenuItem";
import { configApi } from "../../api/core-client";
import { ApiError } from "../../api/fetch-utils";
import { useGlobalToastContext } from "../../components/GlobalToastHandler/GlobalToastContext";
import GlobalToastHandler from "../../components/GlobalToastHandler/GlobalToastHandler";
import { TranscriptionProvider } from "../../components/Transcription/TranscriptionContext";
import { ToolsProvider } from "../../components/ToolsProvider";
import Unauthorized from "../Unauthorized";
import { ConfigContext } from "../../context/ConfigContext";
import { TermsOfUseContext } from "../../context/TermsOfUseContext";
import { AnnouncementsProvider, WarningAnnouncement } from "../../components/Announcements";
import { AppSidebar } from "../../components/AppSidebar";
import { UnifiedHistoryProvider, UnifiedSidebarHistory } from "../../components/UnifiedHistory";
import { ExternalLinkDialog } from "../../components/MarkdownRenderer/ExternalLinkDialog";
import { EdelweissSpinner } from "../../components/EdelweissSpinner";
import { VersionInfo } from "../../components/VersionInfo";
import { Button } from "../../ui/Button";
import { MenuItem } from "../../ui/MenuItem";
import { KeyboardShortcutsDialog } from "../../components/KeyboardShortcutsDialog";
import { KEYBOARD_SHORTCUTS, useKeyboardShortcut } from "../../hooks/useKeyboardShortcut";

const APP_NAV_COLLAPSED_KEY = "APP_NAV_COLLAPSED";

/** Formats a date as d-m-yyyy for the display version string. */
const formatDate = (date: Date) => {
    const formatted_date = date.getDate() + "-" + (date.getMonth() + 1) + "-" + date.getFullYear();
    return formatted_date;
};

const buildMailtoLink = (mailUrl: string, subject: string) =>
    mailUrl.includes("subject=") ? mailUrl : `${mailUrl}${mailUrl.includes("?") ? "&" : "?"}subject=${encodeURIComponent(subject)}`;

interface AppShellProps {
    config: ApplicationConfig;
    isLight: boolean;
    languagePreference: string;
    onLanguageSelectionChanged: (nextLanguage: string) => void;
    themePreference: ThemePreference;
    onThemePreferenceChange: (themePreference: ThemePreference) => void;
    onAcceptTermsOfUse: () => void;
    termsOfUseRead: boolean;
}

export const AppShell = ({
    config,
    isLight,
    languagePreference,
    onLanguageSelectionChanged,
    themePreference,
    onThemePreferenceChange,
    onAcceptTermsOfUse,
    termsOfUseRead
}: AppShellProps) => {
    const { t } = useTranslation();
    const location = useLocation();
    const navigate = useNavigate();
    const faqUrl = config.faq_url;
    const incidentReportUrl = config.incident_report_url;
    const featureRequestUrl = config.feature_request_url;
    const contactMailUrl = config.contact_mail_url;
    const [isMobile, setIsMobile] = useState<boolean>(window.innerWidth <= MOBILE_LAYOUT_BREAKPOINT);
    const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);
    const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => localStorage.getItem(APP_NAV_COLLAPSED_KEY) === "true");
    const [termsOfUseOpen, setTermsOfUseOpen] = useState<boolean>(false);
    const [keyboardShortcutsOpen, setKeyboardShortcutsOpen] = useState<boolean>(false);
    // The overview has no trigger to return to, so Fluent would drop the focus to the page start when it closes.
    const keyboardShortcutsFocusOrigin = useRef<HTMLElement | null>(null);
    const utilitiesTriggerRef = useRef<HTMLButtonElement>(null);

    useKeyboardShortcut(
        KEYBOARD_SHORTCUTS.shortcutOverview,
        () => {
            const origin = document.activeElement;
            keyboardShortcutsFocusOrigin.current = origin instanceof HTMLElement ? origin : null;
            setKeyboardShortcutsOpen(true);
        },
        !isMobile
    );

    useEffect(() => {
        if (keyboardShortcutsOpen) return;
        const origin = keyboardShortcutsFocusOrigin.current;
        keyboardShortcutsFocusOrigin.current = null;
        if (origin?.isConnected) origin.focus();
    }, [keyboardShortcutsOpen]);

    useEffect(() => {
        /** Tracks the viewport against the mobile breakpoint and closes mobile chrome on desktop. */
        const handleResize = () => {
            const nextIsMobile = window.innerWidth <= MOBILE_LAYOUT_BREAKPOINT;
            setIsMobile(nextIsMobile);
            if (!nextIsMobile) {
                setMobileSidebarOpen(false);
            }
        };

        window.addEventListener("resize", handleResize);
        return () => window.removeEventListener("resize", handleResize);
    }, []);

    useEffect(() => {
        setMobileSidebarOpen(false);
    }, [location.pathname, location.search]);

    const toggleSidebarCollapsed = useCallback(() => {
        setIsSidebarCollapsed(previous => {
            const next = !previous;
            localStorage.setItem(APP_NAV_COLLAPSED_KEY, String(next));
            return next;
        });
    }, []);

    const secondaryTitle = t("components.history.history");
    const secondaryContent = !isMobile ? <UnifiedSidebarHistory /> : null;
    const mobileSecondaryContent = isMobile ? <UnifiedSidebarHistory requestClose={() => setMobileSidebarOpen(false)} /> : null;
    const handleOpenVersionNotes = useCallback(() => {
        navigate("/version");
        setMobileSidebarOpen(false);
    }, [navigate]);

    const utilitiesContent = (
        <>
            <LanguageSelector defaultlang={languagePreference} onSelectionChange={onLanguageSelectionChanged} />
            <ThemeSelector themePreference={themePreference} onThemePreferenceChange={onThemePreferenceChange} />
            <MenuDivider />
            <MenuItem icon={<Book24Regular />} onClick={() => navigate("/tutorials")}>
                {t("header.go_to_tutorials", { defaultValue: "Tutorials" })}
            </MenuItem>
            {!isMobile && (
                <MenuItem
                    icon={<Keyboard24Regular />}
                    onClick={() => {
                        keyboardShortcutsFocusOrigin.current = utilitiesTriggerRef.current;
                        setKeyboardShortcutsOpen(true);
                    }}
                >
                    {t("keyboard_shortcuts.title")}
                </MenuItem>
            )}
            {faqUrl && (
                <ExternalLinkMenuItem
                    href={faqUrl}
                    icon={<QuestionCircle24Regular />}
                    label={t("components.faqbutton.label", "Fragen & Antworten")}
                    ariaLabel={t("components.faqbutton.aria_label", "Fragen und Antworten öffnen")}
                />
            )}
            {incidentReportUrl && (
                <ExternalLinkMenuItem
                    href={incidentReportUrl}
                    icon={<Warning24Regular />}
                    label={t("components.incident_report_button.label", "Störung melden")}
                    ariaLabel={t("components.incident_report_button.aria_label", "Störung melden")}
                />
            )}
            {featureRequestUrl && (
                <ExternalLinkMenuItem
                    href={featureRequestUrl}
                    icon={<Lightbulb24Regular />}
                    label={t("components.feature_request_button.label", "Verbesserungswunsch vorschlagen")}
                    ariaLabel={t("components.feature_request_button.aria_label", "Verbesserungswunsch vorschlagen")}
                />
            )}
            {contactMailUrl && (
                <ExternalLinkMenuItem
                    href={buildMailtoLink(contactMailUrl, "Feedback")}
                    icon={<Mail24Regular />}
                    label={t("components.feedback.label", "Feedback")}
                    ariaLabel={t("components.feedback.aria_label", "Send feedback via email")}
                    external={false}
                />
            )}
            <MenuDivider />
            <MenuItem icon={<DocumentBulletListMultiple24Regular />} onClick={() => setTermsOfUseOpen(true)}>
                {t("components.terms_of_use.label", "Nutzungsbedingungen")}
            </MenuItem>
            <MenuItem icon={<CalendarNote24Regular />} onClick={handleOpenVersionNotes}>
                {t("components.versioninfo.whats_new", "Was gibt's neues?")}
            </MenuItem>
            <VersionInfo
                app_version={config.app_version}
                core_version={config.core_version}
                frontend_version={config.frontend_version}
                assistant_version={config.assistant_version}
            />
        </>
    );
    const logoSrc = config.alternative_logo ? alternative_logo : isLight ? logo_black : logo;
    const appTitleAriaLabel = t("common.environment_label", "Umgebung: {{env}}", { env: config.env_name });

    return (
        <>
            <div className={styles.layout}>
                <a href="#main-content" className={styles.skipLink}>
                    {t("common.skip_to_content", "Zum Hauptinhalt springen")}
                </a>

                <WarningAnnouncement />

                <div
                    className={`${styles.shellBody} ${!isMobile && isSidebarCollapsed ? styles.shellBodyCollapsed : ""} ${
                        isMobile ? styles.shellBodyMobile : ""
                    }`}
                >
                    {!isMobile && (
                        <aside className={styles.sidebarColumn}>
                            <InlineDrawer open position="start" separator className={styles.desktopSidebarDrawer}>
                                <AppSidebar
                                    collapsed={isSidebarCollapsed}
                                    isMobile={false}
                                    onToggleCollapsed={toggleSidebarCollapsed}
                                    secondaryContent={secondaryContent}
                                    secondaryTitle={secondaryTitle}
                                    utilitiesContent={utilitiesContent}
                                    utilitiesTriggerRef={utilitiesTriggerRef}
                                    logoSrc={logoSrc}
                                    appTitle={config.env_name}
                                    appTitleAriaLabel={appTitleAriaLabel}
                                />
                            </InlineDrawer>
                        </aside>
                    )}

                    {isMobile && !mobileSidebarOpen && (
                        <Button
                            className={styles.mobileMenuButton}
                            icon={<Navigation24Regular className={styles.iconSize24} />}
                            onClick={() => setMobileSidebarOpen(true)}
                            aria-label={t("app_sidebar.open_navigation")}
                            aria-expanded={false}
                            size="medium"
                        />
                    )}

                    <main id="main-content" role="main" aria-label={t("common.main_content", "Hauptinhalt")} tabIndex={-1} className={styles.mainContent}>
                        <Outlet />
                    </main>
                </div>
            </div>

            {isMobile && (
                <OverlayDrawer
                    open={mobileSidebarOpen}
                    onOpenChange={(_event, data) => setMobileSidebarOpen(data.open)}
                    position="start"
                    className={styles.mobileSidebarSurface}
                >
                    <DrawerBody className={styles.mobileSidebarBody}>
                        <AppSidebar
                            collapsed={false}
                            isMobile={true}
                            onToggleCollapsed={() => setMobileSidebarOpen(false)}
                            onNavigate={() => setMobileSidebarOpen(false)}
                            secondaryContent={mobileSecondaryContent}
                            secondaryTitle={secondaryTitle}
                            utilitiesContent={utilitiesContent}
                            logoSrc={logoSrc}
                            appTitle={config.env_name}
                            appTitleAriaLabel={appTitleAriaLabel}
                        />
                    </DrawerBody>
                </OverlayDrawer>
            )}

            <TermsOfUseDialog defaultOpen={!termsOfUseRead} onAccept={onAcceptTermsOfUse} />
            <TermsOfUseDialog defaultOpen={false} requireAcceptance={false} open={termsOfUseOpen} onOpenChange={setTermsOfUseOpen} />
            <KeyboardShortcutsDialog open={keyboardShortcutsOpen} onOpenChange={setKeyboardShortcutsOpen} />
        </>
    );
};

/** Top-level page shell: loads the deployment config, wires providers and renders the AppShell. */
export const Layout = () => {
    const navigate = useNavigate();

    const { setLanguage } = useContext(LanguageContext);
    const { setLLM, setAvailableLLMs } = useContext(LLMContext);
    const { showError } = useGlobalToastContext();

    const configApiCalledRef = useRef(false);

    const { t, i18n } = useTranslation();

    const [config, setConfig] = useState<ApplicationConfig>(DEFAULT_APP_CONFIG);
    const [, setModels] = useState(config.models);
    const [isLoadingConfig, setIsLoadingConfig] = useState<boolean>(true);
    const [isUnauthorized, setIsUnauthorized] = useState<boolean>(false);
    const [unauthorizedRedirectUrl, setUnauthorizedRedirectUrl] = useState<string | undefined>(undefined);

    const [termsOfUseAcceptedOn, setTermsOfUseAcceptedOn] = useState(() => localStorage.getItem(STORAGE_KEYS.TERMS_OF_USE_READ));
    // Compared on every render, so the terms are asked again once the date changes while the app stays open.
    const termsOfUseRead = termsOfUseAcceptedOn === formatDate(new Date());
    const [languagePreference, setLanguagePreference] = useState<string>(() => localStorage.getItem(STORAGE_KEYS.SETTINGS_LANGUAGE) || DEFAULTLANG);
    const [llmPreference] = useState<string>(() => localStorage.getItem(STORAGE_KEYS.SETTINGS_LLM) || config.models?.[0]?.id || DEFAULTLLM);

    const fontScalingPreference = Number(localStorage.getItem(STORAGE_KEYS.SETTINGS_FONT_SCALING)) || 1;
    const [fontscaling] = useState<number>(fontScalingPreference);

    const { themePreference, setThemePreference, isLight } = useThemePreference();

    const appTokens = useMemo(() => getAppTokens(isLight), [isLight]);
    const theme = useMemo(() => createScaledTypographyTheme(createMucgptTheme(isLight), fontscaling), [isLight, fontscaling]);
    const appCssVars = useMemo(() => createAppCssVars(appTokens), [appTokens]);

    useEffect(() => {
        const root = document.documentElement;
        for (const [key, value] of Object.entries(appCssVars)) {
            root.style.setProperty(key, value);
        }
    }, [appCssVars]);

    useEffect(() => {
        if (configApiCalledRef.current) return;
        configApiCalledRef.current = true;

        configApi()
            .then(result => {
                const models = result.models ?? [];
                setConfig({ ...DEFAULT_APP_CONFIG, ...result, models });
                setModels(models);
                if (models.length === 0) {
                    console.error("Keine Modelle vorhanden");
                }
                setAvailableLLMs(models);
                const preferredModel = models.find(model => model.id === llmPreference) || models[0];
                if (preferredModel) {
                    setLLM(preferredModel);
                }
                setIsLoadingConfig(false);
            })
            .catch(error => {
                if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
                    setIsUnauthorized(true);
                    setUnauthorizedRedirectUrl(error.redirectUrl);
                    setIsLoadingConfig(false);
                    return;
                }
                console.error(t("common.errors.config_not_loaded"), error);
                const errorMessage = error instanceof Error ? error.message : t("common.errors.failed_to_load_config");
                showError(t("common.errors.configuration_error"), errorMessage);
                setIsLoadingConfig(false);
            });
        i18n.changeLanguage(languagePreference);
    }, [i18n, languagePreference, llmPreference, setAvailableLLMs, setLLM, showError, t]);

    const onAcceptTermsOfUse = useCallback(() => {
        const today = formatDate(new Date());
        localStorage.setItem(STORAGE_KEYS.TERMS_OF_USE_READ, today);
        setTermsOfUseAcceptedOn(today);
        if (localStorage.getItem(STORAGE_KEYS.VERSION_UPDATE_SEEN) !== config.frontend_version) {
            localStorage.setItem(STORAGE_KEYS.VERSION_UPDATE_SEEN, config.frontend_version);
            navigate("version");
        }
    }, [config.frontend_version, navigate]);

    const onLanguageSelectionChanged = useCallback(
        (nextLanguage: string) => {
            const lang = nextLanguage || DEFAULTLANG;
            i18n.changeLanguage(lang);
            setLanguage(lang);
            setLanguagePreference(lang);
            localStorage.setItem(STORAGE_KEYS.SETTINGS_LANGUAGE, lang);
        },
        [i18n, setLanguage]
    );

    return (
        <FluentProvider theme={theme}>
            <AppThemeContext.Provider value={{ isLight }}>
                <ConfigContext.Provider value={config}>
                    <UserContextProvider>
                        {isLoadingConfig ? (
                            <div className={styles.loadingContainer}>
                                <EdelweissSpinner size="large" label={t("common.loading", "Lade Konfiguration...")} />
                            </div>
                        ) : isUnauthorized ? (
                            <Unauthorized redirectUrl={unauthorizedRedirectUrl} />
                        ) : (
                            <TranscriptionProvider transcriptionEnabled={config.transcription_enabled} transcriptionModelId={config.transcription_model}>
                                <ToolsProvider>
                                    <AnnouncementsProvider>
                                        <UnifiedHistoryProvider>
                                            <TermsOfUseContext.Provider value={termsOfUseRead}>
                                                <AppShell
                                                    config={config}
                                                    isLight={isLight}
                                                    languagePreference={languagePreference}
                                                    onLanguageSelectionChanged={onLanguageSelectionChanged}
                                                    themePreference={themePreference}
                                                    onThemePreferenceChange={setThemePreference}
                                                    onAcceptTermsOfUse={onAcceptTermsOfUse}
                                                    termsOfUseRead={termsOfUseRead}
                                                />
                                            </TermsOfUseContext.Provider>
                                        </UnifiedHistoryProvider>
                                    </AnnouncementsProvider>
                                </ToolsProvider>
                            </TranscriptionProvider>
                        )}
                        <GlobalToastHandler />
                        <ExternalLinkDialog />
                    </UserContextProvider>
                </ConfigContext.Provider>
            </AppThemeContext.Provider>
        </FluentProvider>
    );
};

export default Layout;
