import styles from "./Home.module.css";

import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button, Tab, TabList } from "@fluentui/react-components";
import type { SelectTabData, SelectTabEvent } from "@fluentui/react-components";
import { CompassNorthwest24Regular } from "@fluentui/react-icons";
import { useCallback, useContext, useEffect, useMemo, useState } from "react";

import { Model } from "../../api/models";
import { UserContext } from "../layout/UserContextProvider";
import { QuestionInput } from "../../components/QuestionInput/QuestionInput";
import { LLMContext } from "../../components/LLMSelector/LLMContextProvider";
import { getAllCommunityAssistantsApi } from "../../api/assistant-client";
import { DiscoveryCard } from "../../components/DiscoveryCard";
import { OwnerMetadataLink, getPrimaryOwnerDetails } from "../../components/OwnerMetadataLink/OwnerMetadataLink";
import { useToolsContext } from "../../components/ToolsProvider";
import { ConfigContext } from "../../context/ConfigContext";
import { getSelectedDocumentIds, type ChatDocument } from "../../components/ChatDocuments/documentSelection";
import { STORAGE_KEYS } from "../layout/LayoutHelper";
import { getAssistantBadges, getAssistantInfoLink, isAssistantPrivate } from "../../utils/assistantCardDisplay";
import { useAssistantPickerData, type PickerAssistant } from "../../hooks/useAssistantPickerData";

type HomeAssistant = Omit<PickerAssistant, "source" | "lastUsed">;

type HomeMode = "recommended" | "recent";

const MAX_CARDS = 5;
const MIN_RECENT_FOR_DEFAULT = 1;

function parseStoredStringArray(value: unknown): string[] {
    if (!Array.isArray(value)) {
        return [];
    }

    return value.every(item => typeof item === "string") ? value : [];
}

const Home = () => {
    const { t } = useTranslation();
    const location = useLocation();
    const navigate = useNavigate();
    const { status: assistantStatus, recent } = useAssistantPickerData({ includeOrphans: true });
    const recentAssistants = useMemo(() => recent.slice(0, MAX_CARDS), [recent]);
    const [recommendedAssistants, setRecommendedAssistants] = useState<HomeAssistant[]>([]);
    const [recommendedStatus, setRecommendedStatus] = useState<"loading" | "ready" | "error">("loading");
    const [question, setQuestion] = useState<string>("");
    const [documents, setDocuments] = useState<ChatDocument[]>([]);
    const [username, setUserName] = useState<string>("");
    const [selectedTools, setSelectedTools] = useState<string[]>(() => {
        try {
            const stored = localStorage.getItem(STORAGE_KEYS.SELECTED_TOOLS);
            return stored ? parseStoredStringArray(JSON.parse(stored)) : [];
        } catch {
            return [];
        }
    });
    const [mode, setMode] = useState<HomeMode>("recommended");
    const { tools } = useToolsContext();

    const { user } = useContext(UserContext);
    const config = useContext(ConfigContext);
    const { LLM, setLLM, availableLLMs } = useContext(LLMContext);

    useEffect(() => {
        if (user) {
            setUserName(user.given_name || user.name || "User");
        } else {
            setUserName("");
        }
    }, [user]);

    useEffect(() => {
        const search = location.search || window.location.search;
        if (!search) {
            return;
        }

        const params = new URLSearchParams(search);
        const query = params.get("q");

        // Only overwrite the local draft when q is explicitly provided in the URL.
        if (query !== null) {
            setQuestion(query);
        }
    }, [location.search]);

    useEffect(() => {
        try {
            localStorage.setItem(STORAGE_KEYS.SELECTED_TOOLS, JSON.stringify(selectedTools));
        } catch {
            // ignore storage errors
        }
    }, [selectedTools]);

    useEffect(() => {
        if (!tools?.tools) return;

        const availableToolIds = new Set(tools.tools.map(tool => tool.id));
        setSelectedTools(prev => prev.filter(toolId => availableToolIds.has(toolId)));
    }, [tools]);

    useEffect(() => {
        let mounted = true;
        getAllCommunityAssistantsApi({
            limit: MAX_CARDS,
            sort_by: "subscriptions",
            sort_order: "desc",
            priority_admin_tags: ["featured"]
        })
            .catch(() => getAllCommunityAssistantsApi().then(allCommunity => allCommunity.slice(0, MAX_CARDS)))
            .then(recommendedCommunity => {
                if (!mounted) {
                    return;
                }
                setRecommendedAssistants(
                    recommendedCommunity.map(a => ({
                        id: a.id,
                        title: a.latest_version.name,
                        description: a.latest_version.description || "",
                        linkTo: `/communityassistant/${a.id}`,
                        metadataOwner: getPrimaryOwnerDetails(a),
                        metadataFallbackLabel: t("components.community_assistants.filter_all", "Community"),
                        rawData: a,
                        subscriberCount: a.subscriptions_count || 0
                    }))
                );
                setRecommendedStatus("ready");
            })
            .catch(error => {
                console.error("Failed to load home page data", error);
                if (mounted) {
                    setRecommendedStatus("error");
                }
            });

        return () => {
            mounted = false;
        };
    }, []);

    useEffect(() => {
        if (assistantStatus !== "ready") {
            return;
        }
        const persisted = localStorage.getItem(STORAGE_KEYS.HOME_ASSISTANT_MODE);
        if (recentAssistants.length >= MIN_RECENT_FOR_DEFAULT && (persisted === "recommended" || persisted === "recent")) {
            setMode(persisted);
        } else {
            setMode("recommended");
        }
    }, [assistantStatus, recentAssistants.length]);

    const handleModeChange = (newMode: HomeMode) => {
        setMode(newMode);
        localStorage.setItem(STORAGE_KEYS.HOME_ASSISTANT_MODE, newMode);
    };

    const handleModeTabSelect = (_event: SelectTabEvent, data: SelectTabData) => {
        if (data.value === "recommended" || data.value === "recent") {
            handleModeChange(data.value);
        }
    };

    const onLLMSelectionChange = useCallback(
        (nextLLM: string) => {
            const found = availableLLMs.find((m: Model) => m.id === nextLLM);
            if (found) {
                setLLM(found);
                try {
                    localStorage.setItem(STORAGE_KEYS.SETTINGS_LLM, nextLLM);
                } catch {
                    // ignore storage errors
                }
            }
        },
        [availableLLMs, setLLM]
    );

    const onSendQuestion = (nextQuestion: string) => {
        const params = new URLSearchParams();
        params.set("q", nextQuestion);
        const documentIds = getSelectedDocumentIds(documents);
        if (documentIds.length > 0) params.set("documents", documentIds.join(","));
        if (selectedTools.length > 0) {
            params.set("tools", selectedTools.join(","));
        }

        navigate(`/chat?${params.toString()}`);
    };

    const displayedCards = useMemo(() => {
        return mode === "recent" ? recentAssistants : recommendedAssistants;
    }, [mode, recentAssistants, recommendedAssistants]);

    const loading = assistantStatus === "loading" || recommendedStatus === "loading";
    const loadError = assistantStatus === "error" || recommendedStatus === "error";
    const hasAnyContent = !loadError && (recommendedAssistants.length > 0 || recentAssistants.length > 0);
    const hasRecentAssistants = recentAssistants.length > 0;
    const sectionHeading = t("home.assistants");
    const sectionLabel = mode === "recent" ? t("home.last_used") : t("home.recommended");

    const footerLinkHref = useMemo(() => {
        const candidate = config?.footer_link_url?.trim();
        if (!candidate) return "https://ki.muenchen.de";
        if (/^https?:\/\//i.test(candidate) || candidate.startsWith("/")) return candidate;
        return "https://ki.muenchen.de";
    }, [config?.footer_link_url]);

    return (
        <div className={styles.pageContainer}>
            <section className={styles.chatstartercontainer} aria-labelledby="chat-header">
                <h1 id="chat-header" className={styles.heading}>
                    {t("home.chat_header", { user: username, defaultValue: "Hallo {{user}}, was hast du heute vor?" })}{" "}
                </h1>
                <div className={styles.chatstarter}>
                    <QuestionInput
                        onSend={onSendQuestion}
                        disabled={false}
                        draftCacheKey="home-chat-starter"
                        setQuestion={q => setQuestion(q)}
                        selectedTools={selectedTools}
                        setSelectedTools={setSelectedTools}
                        tools={tools}
                        question={question}
                        documents={documents}
                        setDocuments={setDocuments}
                        llmOptions={availableLLMs}
                        selectedLLM={LLM.id}
                        onLLMSelectionChange={onLLMSelectionChange}
                    />
                </div>
            </section>

            <section
                className={styles.contentSection}
                aria-labelledby={hasAnyContent ? "assistants-heading" : undefined}
                aria-label={!hasAnyContent ? sectionLabel : undefined}
            >
                {!loading && hasAnyContent && (
                    <>
                        <div className={styles.sectionHeaderRow}>
                            <div className={styles.sectionHeader} id="assistants-heading">
                                {sectionHeading}
                            </div>
                            <TabList className={styles.modeTabs} selectedValue={mode} onTabSelect={handleModeTabSelect}>
                                <Tab value="recommended">{t("home.recommended")}</Tab>
                                {hasRecentAssistants && <Tab value="recent">{t("home.last_used")}</Tab>}
                            </TabList>
                        </div>
                        <div className={styles.assistantGrid} role="list" aria-label={sectionLabel}>
                            {displayedCards.map(assistant => (
                                <DiscoveryCard
                                    key={assistant.id}
                                    id={assistant.id}
                                    title={assistant.title}
                                    description={assistant.description}
                                    infoLinkHref={assistant.infoLink ?? getAssistantInfoLink(assistant)}
                                    badges={getAssistantBadges(assistant, t)}
                                    metadataStartNode={<OwnerMetadataLink owner={assistant.metadataOwner} fallbackLabel={assistant.metadataFallbackLabel} />}
                                    subscriberCount={assistant.subscriberCount}
                                    isPrivate={isAssistantPrivate(assistant)}
                                    privateLabel={t("components.community_assistants.private_label", "Privat")}
                                    linkTo={assistant.linkTo}
                                    role="listitem"
                                />
                            ))}
                            <DiscoveryCard
                                id="discover-all"
                                title={t("home.discover_all")}
                                description={t("home.discover_all_description")}
                                linkTo="/discovery"
                                badges={[{ label: t("home.explore_badge"), tone: "brand" }]}
                                role="listitem"
                            />
                        </div>
                    </>
                )}

                {!loading && loadError && (
                    <div className={styles.fallbackContainer}>
                        <div className={styles.fallbackText}>
                            {t("home.load_error", {
                                defaultValue: "Die Startseite konnte nicht geladen werden. Bitte versuchen Sie es erneut."
                            })}
                        </div>
                    </div>
                )}

                {!loading && !loadError && !hasAnyContent && (
                    <div className={styles.fallbackContainer}>
                        <div className={styles.fallbackText}>{t("home.no_assistants_available")}</div>
                        <Button
                            className={styles.fallbackButton}
                            appearance="primary"
                            icon={<CompassNorthwest24Regular aria-hidden />}
                            onClick={() => navigate("/discovery")}
                        >
                            {t("home.discover_assistants", { defaultValue: "Assistenten entdecken" })}
                        </Button>
                    </div>
                )}
            </section>

            <footer className={styles.inlineFooter} role="contentinfo" aria-label={t("common.footer_info", "Fu\u00dfzeileninformationen")}>
                <div className={styles.footerContent}>
                    <div className={styles.footerMetaRow}>
                        <div className={styles.footerCenterBlock}>
                            <div className={styles.footerCompanyBlock}>
                                <span>{t("common.footer_credit", "Made with ❤️ & ☕ by")}</span>{" "}
                                <a href={footerLinkHref} target="_blank" rel="noreferrer noopener" className={styles.footerCompanyLink}>
                                    {config?.footer_label || "DAICE"}
                                </a>
                            </div>
                        </div>
                    </div>
                </div>
            </footer>
        </div>
    );
};

export default Home;
