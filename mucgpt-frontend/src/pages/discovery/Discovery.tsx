import { type ReactElement, type TransitionEvent, useCallback, useContext, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Title2, Text, Button, Spinner, Tab, TabList, makeStyles, mergeClasses } from "@fluentui/react-components";
import type { SearchBoxChangeEvent, InputOnChangeData, SelectionEvents, OptionOnSelectData, SelectTabData, SelectTabEvent } from "@fluentui/react-components";
import { Add24Regular, ArrowResetRegular, DocumentArrowUpRegular, LibraryRegular, PeopleCommunityRegular, SearchRegular } from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";

import styles from "./Discovery.module.css";
import { getCommunityAssistantApi, unsubscribeFromAssistantApi } from "../../api/assistant-client";
import { Assistant, AssistantResponse, CommunityAssistantSnapshot } from "../../api/models";
import { AssistantStorageService } from "../../service/assistantstorage";
import { CommunityAssistantStorageService } from "../../service/communityassistantstorage";
import { ASSISTANT_STORE, COMMUNITY_ASSISTANT_STORE } from "../../constants";
import { useGlobalToastContext } from "../../components/GlobalToastHandler/GlobalToastContext";
import { DiscoveryCard, DiscoveryCardSkeleton } from "../../components/DiscoveryCard";
import { OwnerMetadataLink, getPrimaryOwnerDetails } from "../../components/OwnerMetadataLink/OwnerMetadataLink";
import { AssistantDetailsSidebar, AssistantCardData } from "../../components/AssistantDetailsSidebar/AssistantDetailsSidebar";
import { ConfirmationDialog } from "../../components/ConfirmationDialog/ConfirmationDialog";
import { PendingCreateDraftConfirmDialog } from "../../components/AssistantDialogs/shared/PendingCreateDraftConfirmDialog";
import { useUnifiedHistory } from "../../components/UnifiedHistory";
import { useDiscoveryAssistantLists } from "./hooks/useDiscoveryAssistantLists";
import { useMigrateLocalAssistant } from "../../hooks/useMigrateLocalAssistant";
import { useOrphanedAssistantChats } from "../../hooks/useOrphanedAssistantChats";
import { LocalAssistantStrategy, OwnedCommunityAssistantStrategy } from "../assistant/AssistantStrategy";
import { downloadAssistantExport, mapAssistantToExportData, mapVersionToExportData } from "../../utils/assistant-export";
import { isCompleteCommunityAssistantSnapshot, mapCommunitySnapshotToAssistant } from "../../utils/community-assistant-snapshots";
import { isAssistantResponse, resolveAssistantData } from "../../utils/resolveAssistantData";
import { getAssistantBadges, getAssistantInfoLink, isAssistantPrivate } from "../../utils/assistantCardDisplay";
import { ApiError } from "../../api/fetch-utils";
import { AssistantImportError, hasValidAssistantImportFilename, parseAssistantImport } from "../../utils/assistant-import";
import { ConfigContext } from "../../context/ConfigContext";
import { Callout } from "../../ui/Callout";
import { ErrorDetails } from "../../ui/ErrorDetails";
import { Dropdown } from "../../ui/Dropdown";
import { Option } from "../../ui/Option";
import { SearchBox } from "../../ui/SearchBox";
import {
    CreateAssistantDraftValues,
    hasCreateAssistantDraft,
    saveCreateAssistantDraft
} from "../../components/AssistantDialogs/shared/hooks/useCreateAssistantState";
import { resetMockScenarios } from "../../mocks/data/browser-scenario-seed";

const communityAssistantStorageService = new CommunityAssistantStorageService(COMMUNITY_ASSISTANT_STORE);
const assistantStorageService = new AssistantStorageService(ASSISTANT_STORE);

const isMockMode = import.meta.env.MODE === "development";

type EmptyStateAction = {
    label: string;
    onClick: () => void;
    appearance?: "primary" | "secondary" | "outline" | "subtle" | "transparent";
    icon?: ReactElement;
};

type SectionEmptyStateProps = {
    icon: ReactElement;
    title: string;
    description: string;
    actions?: EmptyStateAction[];
};

const useStyles = makeStyles({
    sortDropdown: {
        "@media (max-width: 550px)": {
            minWidth: 0
        }
    },
    sortDropdownDrawerOpen: {
        "@media (max-width: 1100px)": {
            minWidth: 0
        }
    }
});

const Discovery = () => {
    const classes = useStyles();
    const { t } = useTranslation();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const appConfig = useContext(ConfigContext);
    const { showError, showSuccess, showInfo } = useGlobalToastContext();
    const { refreshHistory: refreshUnifiedHistory } = useUnifiedHistory();
    const isComplianceCheckEnabled = appConfig.ai_act_compliance_check_enabled;

    const [isDrawerOpen, setIsDrawerOpen] = useState(false);
    const sortDropdownClassName = mergeClasses(styles.sortDropdown, classes.sortDropdown, isDrawerOpen && classes.sortDropdownDrawerOpen);
    const [selectedAssistant, setSelectedAssistant] = useState<AssistantCardData | null>(null);
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [showUnsubscribeConfirm, setShowUnsubscribeConfirm] = useState(false);
    const [pendingImportDraft, setPendingImportDraft] = useState<CreateAssistantDraftValues | null>(null);
    const [showResetMockConfirm, setShowResetMockConfirm] = useState(false);
    const confirmationTriggerRef = useRef<HTMLButtonElement>(null);
    const importButtonRef = useRef<HTMLButtonElement>(null);
    const resetButtonRef = useRef<HTMLButtonElement>(null);
    const searchRef = useRef<HTMLInputElement>(null);
    const cardActionsRef = useRef(new Map<string, HTMLButtonElement>());
    const focusAfterRemovalRef = useRef<HTMLElement | null>(null);
    const detailsSlotRef = useRef<HTMLDivElement>(null);
    const assistantToOpenId = searchParams.get("openAssistant");
    const [reloadNonce, setReloadNonce] = useState(0);
    const {
        isLoading,
        isRefreshing,
        loadError,
        loadBusy,
        searchText,
        setSearchText,
        communitySortMethod,
        setCommunitySortMethod,
        myAssistantsSortMethod,
        setMyAssistantsSortMethod,
        myAssistantFilter,
        setMyAssistantFilter,
        setShowAllMyAssistants,
        ownedAssistantIds,
        hasLoadedSuccessfully,
        isSearching,
        filteredMyAssistants,
        displayedMyAssistants,
        hasHiddenMyAssistants,
        communityAssistants,
        knownAssistantIds,
        removeYoursAssistant,
        removeSubscribedAssistant,
        removeAssistantFromLists
    } = useDiscoveryAssistantLists({ assistantStorageService, communityAssistantStorageService, reloadNonce });
    const orphans = useOrphanedAssistantChats({
        assistantStorageService,
        excludeIds: knownAssistantIds,
        enabled: hasLoadedSuccessfully,
        communityAssistantStorageService
    });

    const {
        showMigrateConfirm: showLocalMigrateConfirm,
        setShowMigrateConfirm: setShowLocalMigrateConfirm,
        performMigration
    } = useMigrateLocalAssistant(assistantStorageService);

    useEffect(() => {
        if (!assistantToOpenId) return;

        setSearchText("");
        setMyAssistantFilter("owned");
        setShowAllMyAssistants(true);
    }, [assistantToOpenId, setMyAssistantFilter, setSearchText, setShowAllMyAssistants]);

    const latestRequestRef = useRef(0);

    const resetMockData = async () => {
        await resetMockScenarios();
        window.location.reload();
    };

    const closeDrawer = useCallback(() => {
        latestRequestRef.current++;
        setIsDrawerOpen(false);
    }, []);

    const closeDrawerAfterConfirmation = (focusTarget: HTMLElement | null = searchRef.current) => {
        if (detailsSlotRef.current?.contains(document.activeElement)) {
            focusTarget?.focus();
        }
        closeDrawer();
    };

    // The removed card cannot take focus back, so keep the user's place in the grid instead.
    const removeAssistantCard = (assistantId: string, remove: (assistantId: string) => void) => {
        const index = filteredMyAssistants.findIndex(assistant => assistant.id === assistantId);
        const neighbourId = index < 0 ? undefined : (filteredMyAssistants[index + 1] ?? filteredMyAssistants[index - 1])?.id;
        // Render synchronously so a card that moves into the preview can already receive focus.
        flushSync(() => remove(assistantId));
        focusAfterRemovalRef.current = (neighbourId && cardActionsRef.current.get(neighbourId)) || searchRef.current;
        return focusAfterRemovalRef.current;
    };

    // The selection is kept until the slot has finished collapsing so the drawer
    // content stays visible during the close animation.
    const handleDetailsSidebarSlotTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
        if (event.target !== event.currentTarget || event.propertyName !== "flex-basis" || isDrawerOpen) return;
        setSelectedAssistant(null);
    };

    const exportAssistant = useCallback(async () => {
        if (!selectedAssistant) return;

        try {
            if (selectedAssistant.isLocalAssistant) {
                const localAssistant = selectedAssistant.rawData as Assistant | undefined;
                if (!localAssistant) {
                    throw new Error(t("components.import_assistant.import_invalid_format"));
                }

                downloadAssistantExport(mapAssistantToExportData(localAssistant), localAssistant.title);
                showSuccess(t("components.assistantsettingsdrawer.export"), `${localAssistant.title}.json`);
                return;
            }

            try {
                const assistantData = await getCommunityAssistantApi(selectedAssistant.id);
                const lv = assistantData?.latest_version;

                if (!lv) {
                    throw new Error(t("components.import_assistant.import_invalid_format"));
                }

                downloadAssistantExport(mapVersionToExportData(lv), lv.name);
                showSuccess(t("components.assistantsettingsdrawer.export"), `${lv.name}.json`);
                return;
            } catch (error) {
                if (!(error instanceof ApiError) || error.status !== 404) {
                    throw error;
                }
            }

            const snapshotData = selectedAssistant.rawData;
            if (isCompleteCommunityAssistantSnapshot(snapshotData)) {
                const snapshotAssistant: Assistant = mapCommunitySnapshotToAssistant(snapshotData);
                downloadAssistantExport(mapAssistantToExportData(snapshotAssistant), snapshotAssistant.title);
                showSuccess(t("components.assistantsettingsdrawer.export"), `${snapshotAssistant.title}.json`);
                return;
            }

            const assistantData = await resolveAssistantData(
                selectedAssistant.id,
                communityAssistantStorageService,
                selectedAssistant.rawData as AssistantResponse | CommunityAssistantSnapshot
            );
            if ("latest_version" in assistantData && assistantData.latest_version) {
                const lv = assistantData.latest_version;
                downloadAssistantExport(mapVersionToExportData(lv), lv.name);
                showSuccess(t("components.assistantsettingsdrawer.export"), `${lv.name}.json`);
                return;
            }

            if (isCompleteCommunityAssistantSnapshot(assistantData)) {
                const snapshotAssistant: Assistant = mapCommunitySnapshotToAssistant(assistantData);
                downloadAssistantExport(mapAssistantToExportData(snapshotAssistant), snapshotAssistant.title);
                showSuccess(t("components.assistantsettingsdrawer.export"), `${snapshotAssistant.title}.json`);
                return;
            }

            throw new Error(t("components.import_assistant.import_invalid_format"));
        } catch (error) {
            console.error("Failed to export assistant", error);
            const errorMessage = error instanceof Error ? error.message : "Export failed";
            showError(t("components.assistantsettingsdrawer.export"), errorMessage);
        }
    }, [selectedAssistant, showError, showSuccess, t]);

    const openImportedDraft = useCallback(
        (draft: CreateAssistantDraftValues) => {
            if (!saveCreateAssistantDraft(draft)) {
                showError(t("components.import_assistant.import_error"), t("components.import_assistant.import_failed"));
                return;
            }
            return navigate(isComplianceCheckEnabled ? "/assistant/create#compliance-review" : "/assistant/create");
        },
        [navigate, isComplianceCheckEnabled, showError, t]
    );

    const importAssistant = useCallback(() => {
        const fileInput = document.createElement("input");
        fileInput.type = "file";
        fileInput.accept = ".json";

        fileInput.onchange = async (e: Event) => {
            const file = (e.target as HTMLInputElement).files?.[0];
            if (!file) return;

            try {
                if (!hasValidAssistantImportFilename(file.name)) {
                    throw new AssistantImportError("unsupported_filename");
                }
                const content = await file.text();
                const importedData = parseAssistantImport(file.name, content);

                const draft: CreateAssistantDraftValues = {
                    title: importedData.title,
                    description: importedData.description,
                    infoLink: importedData.infoLink ?? "",
                    systemPrompt: importedData.systemMessage,
                    creativity: importedData.creativity,
                    defaultModel: importedData.defaultModel,
                    tools: importedData.tools,
                    followUpActions: importedData.followUpActions,
                    starterPrompts: importedData.starterPrompts,
                    hierarchicalAccess: importedData.hierarchicalAccess,
                    isVisible: importedData.isVisible
                };

                if (hasCreateAssistantDraft()) {
                    setPendingImportDraft(draft);
                } else {
                    await openImportedDraft(draft);
                }
            } catch (error) {
                console.error("Failed to import assistant", error);
                const errorMessage =
                    error instanceof AssistantImportError ? t(`components.import_assistant.${error.code}`) : t("components.import_assistant.import_failed");
                showError(t("components.import_assistant.import_error"), errorMessage);
            }
        };

        fileInput.click();
    }, [t, showError, openImportedDraft]);

    const handleSearch = (_event: SearchBoxChangeEvent | null, data: InputOnChangeData) => {
        setSearchText(data.value || "");
    };

    const handleCommunitySortChange = (_event: SelectionEvents, data: OptionOnSelectData) => {
        if (data.optionValue === "subscriptions" || data.optionValue === "updated" || data.optionValue === "title") {
            setCommunitySortMethod(data.optionValue);
        }
    };

    const selectedCommunitySortLabel =
        communitySortMethod === "subscriptions"
            ? t("components.community_assistants.sort_popular", "Beliebteste")
            : communitySortMethod === "updated"
              ? t("components.community_assistants.sort_updated", "Zuletzt aktualisiert")
              : t("components.community_assistants.sort_title", "Name");

    const handleMyAssistantsSortChange = (_event: SelectionEvents, data: OptionOnSelectData) => {
        if (data.optionValue === "subscriptions" || data.optionValue === "updated" || data.optionValue === "title" || data.optionValue === "lastUsed") {
            setMyAssistantsSortMethod(data.optionValue as "subscriptions" | "updated" | "title" | "lastUsed");
        }
    };

    const handleMyAssistantFilterChange = (_event: SelectTabEvent, data: SelectTabData) => {
        if (data.value === "all" || data.value === "owned" || data.value === "subscribed") {
            setMyAssistantFilter(data.value);
        }
    };

    const selectedMyAssistantsSortLabel =
        myAssistantsSortMethod === "lastUsed"
            ? t("components.community_assistants.sort_last_used", "Zuletzt benutzt")
            : myAssistantsSortMethod === "subscriptions"
              ? t("components.community_assistants.sort_popular", "Beliebteste")
              : myAssistantsSortMethod === "updated"
                ? t("components.community_assistants.sort_updated", "Zuletzt aktualisiert")
                : t("components.community_assistants.sort_title", "Name");

    const getMetadataFallbackLabel = (assistant: AssistantCardData): string =>
        assistant.isOwnedAssistant ? t("components.community_assistants.metadata_you", "Du") : t("components.community_assistants.filter_all", "Community");

    const handleAssistantClick = async (assistant: AssistantCardData) => {
        if (selectedAssistant?.id === assistant.id) {
            closeDrawer();
        } else {
            const requestId = ++latestRequestRef.current;
            try {
                if (assistant.isLocalAssistant) {
                    setSelectedAssistant(assistant);
                    setIsDrawerOpen(true);
                    return;
                }

                const resolvedData = await resolveAssistantData(
                    assistant.id,
                    communityAssistantStorageService,
                    assistant.rawData as AssistantResponse | CommunityAssistantSnapshot
                );
                if (requestId !== latestRequestRef.current) return;
                const resolvedTitle = isAssistantResponse(resolvedData) ? resolvedData.latest_version.name : resolvedData.title;
                const resolvedDescription = isAssistantResponse(resolvedData) ? resolvedData.latest_version.description || "" : resolvedData.description || "";
                const resolvedTags = isAssistantResponse(resolvedData) ? resolvedData.latest_version.tags || [] : resolvedData.tags || [];
                const fallbackOwner = getPrimaryOwnerDetails(assistant.rawData);
                const resolvedDataWithOwner =
                    !getPrimaryOwnerDetails(resolvedData) && fallbackOwner ? { ...resolvedData, owners_detailed: [fallbackOwner] } : resolvedData;
                setSelectedAssistant({
                    ...assistant,
                    title: resolvedTitle,
                    description: resolvedDescription,
                    tags: resolvedTags,
                    rawData: resolvedDataWithOwner
                });
                setIsDrawerOpen(true);
            } catch (error) {
                if (requestId !== latestRequestRef.current) return;
                console.error("Failed to load assistant details:", error);
                const errorMessage = error instanceof Error ? error.message : t("components.assistant_chat.load_assistant_failed_message");
                showError(t("components.assistant_chat.load_assistant_failed"), errorMessage);
            }
        }
    };

    useEffect(() => {
        if (!assistantToOpenId || isLoading) return;

        const assistant = filteredMyAssistants.find(item => item.id === assistantToOpenId);
        if (!assistant) return;

        void handleAssistantClick(assistant);
        const nextSearchParams = new URLSearchParams(searchParams);
        nextSearchParams.delete("openAssistant");
        setSearchParams(nextSearchParams, { replace: true });
    }, [assistantToOpenId, filteredMyAssistants, handleAssistantClick, isLoading, searchParams, setSearchParams]);

    const getAssistantChatPath = (assistant: AssistantCardData) => {
        if (assistant.isLocalAssistant) {
            return `/assistant/${assistant.id}`;
        }
        return `/${assistant.isDeletedSnapshot ? "deleted/communityassistant" : "communityassistant"}/${assistant.id}`;
    };

    const startConversation = () => {
        if (selectedAssistant) {
            navigate(getAssistantChatPath(selectedAssistant));
        }
    };

    const openChatHistory = async () => {
        if (!selectedAssistant) return;
        const newestChat = await assistantStorageService.getNewestChatForAssistant(selectedAssistant.id);
        if (!newestChat?.id) {
            showInfo(t("components.community_assistants.deleted_state_no_history"));
            return;
        }
        navigate(`${getAssistantChatPath(selectedAssistant)}?chatId=${encodeURIComponent(newestChat.id)}`);
    };

    const editAssistant = () => {
        if (selectedAssistant) {
            if (selectedAssistant.isLocalAssistant) {
                navigate(`/assistant/${selectedAssistant.id}/edit#visibility-settings`);
                return;
            }
            navigate(`/owned/communityassistant/${selectedAssistant.id}/edit`);
        }
    };

    const deleteAssistant = (trigger: HTMLButtonElement | null) => {
        if (selectedAssistant) {
            confirmationTriggerRef.current = trigger;
            setShowDeleteConfirm(true);
        }
    };

    const unsubscribeAssistant = (trigger: HTMLButtonElement | null) => {
        if (selectedAssistant) {
            confirmationTriggerRef.current = trigger;
            setShowUnsubscribeConfirm(true);
        }
    };

    const performLocalMigration = async () => {
        if (!selectedAssistant?.isLocalAssistant) return;
        await performMigration(selectedAssistant.rawData as Assistant, selectedAssistant.id, selectedAssistant.title, () => {
            removeYoursAssistant(selectedAssistant.id);
            closeDrawerAfterConfirmation();
        });
    };

    const performDelete = async (keepChats: boolean) => {
        if (!selectedAssistant) return;
        try {
            if (selectedAssistant.isDeletedSnapshot) {
                await assistantStorageService.deleteChatsForAssistant(selectedAssistant.id);
                await communityAssistantStorageService.deleteConfigForAssistant(selectedAssistant.id);
            } else if (selectedAssistant.isLocalAssistant) {
                await new LocalAssistantStrategy().deleteAssistant(selectedAssistant.id, assistantStorageService, keepChats);
            } else {
                await new OwnedCommunityAssistantStrategy().deleteAssistant(selectedAssistant.id, assistantStorageService, keepChats);
            }
            showSuccess(
                t(selectedAssistant.isDeletedSnapshot ? "components.history.delete_chats_success_title" : "components.assistant_chat.delete_assistant_success"),
                t(
                    selectedAssistant.isDeletedSnapshot
                        ? "components.history.delete_chats_success_message"
                        : "components.assistant_chat.delete_assistant_success_message",
                    selectedAssistant.isDeletedSnapshot ? undefined : { title: selectedAssistant.title }
                )
            );
            const focusTarget = removeAssistantCard(selectedAssistant.id, removeAssistantFromLists);
            refreshUnifiedHistory();
            closeDrawerAfterConfirmation(focusTarget);
        } catch (err) {
            showError(
                t("components.assistant_chat.delete_assistant_failed"),
                err instanceof Error ? err.message : t("components.assistant_chat.delete_assistant_failed_message")
            );
        }
    };

    const performUnsubscribe = async (deleteChats: boolean) => {
        if (!selectedAssistant) return;

        try {
            await unsubscribeFromAssistantApi(selectedAssistant.id);
        } catch (err) {
            console.error("Failed to unsubscribe from assistant:", err);
            showError(t("components.community_assistants.unsubscribe_failed_title"), t("components.community_assistants.unsubscribe_failed_message"));
            return;
        }

        const focusTarget = removeAssistantCard(selectedAssistant.id, removeSubscribedAssistant);
        if (!deleteChats) {
            showSuccess(
                t("components.community_assistants.unsubscribe_success_title"),
                t("components.community_assistants.unsubscribe_success_message", { title: selectedAssistant.title })
            );
        } else {
            try {
                await assistantStorageService.deleteChatsForAssistant(selectedAssistant.id);
                await communityAssistantStorageService.deleteConfigForAssistant(selectedAssistant.id);
                showSuccess(
                    t("components.community_assistants.unsubscribe_success_title"),
                    t("components.community_assistants.unsubscribe_delete_chats_success_message", { title: selectedAssistant.title })
                );
            } catch (err) {
                console.error("Failed to delete chats after unsubscribing:", err);
                showError(
                    t("components.community_assistants.unsubscribe_delete_chats_failed_title"),
                    t("components.community_assistants.unsubscribe_delete_chats_failed_message")
                );
            }
        }
        refreshUnifiedHistory();
        closeDrawerAfterConfirmation(focusTarget);
    };

    const renderAssistantCard = (assistant: AssistantCardData) => (
        <DiscoveryCard
            key={assistant.id}
            id={assistant.id}
            title={assistant.title}
            description={assistant.description}
            infoLinkHref={getAssistantInfoLink(assistant)}
            badges={getAssistantBadges(assistant, t)}
            metadataStartNode={<OwnerMetadataLink owner={getPrimaryOwnerDetails(assistant.rawData)} fallbackLabel={getMetadataFallbackLabel(assistant)} />}
            subscriberCount={assistant.subscriptions}
            isPrivate={isAssistantPrivate(assistant)}
            privateLabel={t("components.community_assistants.private_label", "Privat")}
            onActivate={() => handleAssistantClick(assistant)}
            actionRef={element => {
                if (!element) return;
                cardActionsRef.current.set(assistant.id, element);
                return () => {
                    cardActionsRef.current.delete(assistant.id);
                };
            }}
            isSelected={selectedAssistant?.id === assistant.id}
            ariaControls="assistant-details-drawer"
            activateHintLabel={t("components.community_assistants.show_details", "Details anzeigen")}
            role="listitem"
        />
    );

    const renderAssistantGrid = (assistants: AssistantCardData[], ariaLabel: string) => (
        <div className={styles.assistantsGrid} role="list" aria-label={ariaLabel}>
            {assistants.map(renderAssistantCard)}
        </div>
    );

    const renderSectionEmptyState = ({ icon, title, description, actions }: SectionEmptyStateProps) => (
        <div className={styles.sectionEmptyState} aria-live="polite">
            <div className={styles.emptyIcon} aria-hidden="true">
                {icon}
            </div>
            <div className={styles.emptyCopy}>
                <Text as="p" size={400} weight="semibold" className={styles.emptyTitle}>
                    {title}
                </Text>
                <Text as="p" size={300} className={styles.emptyDescription}>
                    {description}
                </Text>
                {actions && actions.length > 0 && (
                    <div className={styles.emptyActions}>
                        {actions.map(action => (
                            <Button key={action.label} appearance={action.appearance ?? "secondary"} icon={action.icon} onClick={action.onClick}>
                                {action.label}
                            </Button>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );

    const renderSearchEmptyState = () =>
        renderSectionEmptyState({
            icon: <SearchRegular />,
            title: t("components.community_assistants.empty_search_title"),
            description: t("components.community_assistants.empty_search_description"),
            actions: [
                {
                    label: t("components.community_assistants.empty_search_reset"),
                    appearance: "subtle",
                    icon: <SearchRegular />,
                    onClick: () => setSearchText("")
                }
            ]
        });

    const renderMyAssistantsEmptyState = () =>
        renderSectionEmptyState({
            icon: <LibraryRegular />,
            title: t("components.community_assistants.empty_my_title"),
            description: t("components.community_assistants.empty_my_description"),
            actions: [
                {
                    label: t("components.add_assistant_button.add_assistant"),
                    appearance: "primary",
                    icon: <Add24Regular />,
                    onClick: () => navigate("/assistant/create")
                }
            ]
        });

    const renderCommunityEmptyState = () =>
        renderSectionEmptyState({
            icon: <PeopleCommunityRegular />,
            title: t("components.community_assistants.empty_community_title"),
            description: t("components.community_assistants.empty_community_description"),
            actions: [
                {
                    label: t("components.community_assistants.empty_create_own"),
                    icon: <Add24Regular />,
                    onClick: () => navigate("/assistant/create")
                }
            ]
        });

    const renderSkeletonGrid = (keyPrefix: string) => (
        <div className={styles.assistantsGrid}>
            {Array.from({ length: 4 }).map((_, index) => (
                <DiscoveryCardSkeleton key={`${keyPrefix}-skeleton-${index}`} />
            ))}
        </div>
    );

    return (
        <div className={styles.pageWrapper}>
            <div className={styles.flexContainer} data-drawer-open={isDrawerOpen}>
                <div className={styles.mainContent}>
                    <div className={styles.contentWrapper}>
                        <div className={styles.headerSection}>
                            <div className={styles.titleBlock}>
                                <Title2 className={styles.header}>{t("discovery.title", "Assistenten")}</Title2>
                                <div className={styles.subtitleRow}>
                                    <Text size={400} className={styles.subtitle}>
                                        {t("discovery.subtitle", "Finde und verwalte Assistenten für deine wiederkehrenden Aufgaben.")}
                                    </Text>
                                    <div className={styles.headerActions}>
                                        {isMockMode && (
                                            <Button
                                                ref={resetButtonRef}
                                                appearance="transparent"
                                                icon={<ArrowResetRegular />}
                                                onClick={() => setShowResetMockConfirm(true)}
                                            >
                                                {t("discovery.reset_mock_data")}
                                            </Button>
                                        )}
                                        <Button
                                            ref={importButtonRef}
                                            appearance="transparent"
                                            icon={<DocumentArrowUpRegular />}
                                            onClick={importAssistant}
                                            aria-label={t("components.import_assistant.import")}
                                        >
                                            {t("components.import_assistant.import")}
                                        </Button>
                                        <Button
                                            appearance="primary"
                                            aria-label={t("components.add_assistant_button.add_assistant")}
                                            icon={<Add24Regular />}
                                            onClick={() => navigate("/assistant/create")}
                                        >
                                            {t("components.add_assistant_button.add_assistant")}
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <SearchBox
                            ref={searchRef}
                            appearance="subtle"
                            placeholder={t("components.community_assistants.search", "Search assistants by title or description.")}
                            value={searchText}
                            onChange={handleSearch}
                            className={styles.searchBox}
                            aria-label={t("components.community_assistants.search", "Search assistants by title or description.")}
                        />

                        {loadError ? (
                            <Callout
                                intent="error"
                                title={loadBusy ? t("common.errors.assistants_busy") : t("chat_header.load_error")}
                                primaryAction={
                                    <Button
                                        appearance="secondary"
                                        disabled={isRefreshing}
                                        icon={isRefreshing ? <Spinner size="tiny" /> : undefined}
                                        onClick={() => setReloadNonce(n => n + 1)}
                                    >
                                        {t("components.answererror.retry")}
                                    </Button>
                                }
                            >
                                <ErrorDetails details={loadError instanceof Error ? loadError.message : String(loadError)} />
                            </Callout>
                        ) : isLoading ? (
                            <div className={styles.librarySections} aria-busy="true">
                                <section className={styles.assistantSection}>
                                    <h2 className={styles.sectionTitle}>{t("components.community_assistants.my_assistants", "Meine Assistenten")}</h2>
                                    {renderSkeletonGrid("my")}
                                </section>
                                <section className={styles.assistantSection}>
                                    <h2 className={styles.sectionTitle}>{t("components.community_assistants.discover_community", "Community entdecken")}</h2>
                                    {renderSkeletonGrid("community")}
                                </section>
                            </div>
                        ) : (
                            <div className={styles.librarySections}>
                                <section className={styles.assistantSection} aria-labelledby="my-assistants-heading">
                                    <div className={styles.sectionHeaderRow}>
                                        <h2 id="my-assistants-heading" className={styles.sectionTitle}>
                                            {t("components.community_assistants.my_assistants", "Meine Assistenten")}
                                        </h2>
                                        <div className={styles.sectionHeaderControls}>
                                            <TabList
                                                className={styles.myFilterGroup}
                                                size="small"
                                                selectedValue={myAssistantFilter}
                                                onTabSelect={handleMyAssistantFilterChange}
                                                aria-label={t("components.community_assistants.my_assistants", "Meine Assistenten")}
                                            >
                                                <Tab value="all">{t("components.community_assistants.filter_my_all", "Alle")}</Tab>
                                                <Tab value="owned">{t("components.community_assistants.filter_created_short", "Erstellt")}</Tab>
                                                <Tab value="subscribed">{t("components.community_assistants.filter_subscribed", "Abonniert")}</Tab>
                                            </TabList>
                                            <Dropdown
                                                id="my-assistant-sort"
                                                value={selectedMyAssistantsSortLabel}
                                                selectedOptions={[myAssistantsSortMethod]}
                                                appearance="subtle"
                                                className={sortDropdownClassName}
                                                button={{ children: <span className={styles.sortDropdownValue}>{selectedMyAssistantsSortLabel}</span> }}
                                                onOptionSelect={handleMyAssistantsSortChange}
                                                aria-label={t("components.community_assistants.sort_by", "Sortieren nach")}
                                            >
                                                <Option value="lastUsed" text={t("components.community_assistants.sort_last_used", "Zuletzt benutzt")}>
                                                    {t("components.community_assistants.sort_last_used", "Zuletzt benutzt")}
                                                </Option>
                                                <Option value="subscriptions" text={t("components.community_assistants.sort_popular", "Beliebteste")}>
                                                    {t("components.community_assistants.sort_popular", "Beliebteste")}
                                                </Option>
                                                <Option value="updated" text={t("components.community_assistants.sort_updated", "Zuletzt aktualisiert")}>
                                                    {t("components.community_assistants.sort_updated", "Zuletzt aktualisiert")}
                                                </Option>
                                                <Option value="title" text={t("components.community_assistants.sort_title", "Name")}>
                                                    {t("components.community_assistants.sort_title", "Name")}
                                                </Option>
                                            </Dropdown>
                                        </div>
                                    </div>

                                    {filteredMyAssistants.length === 0 ? (
                                        isSearching ? (
                                            renderSearchEmptyState()
                                        ) : (
                                            renderMyAssistantsEmptyState()
                                        )
                                    ) : (
                                        <>
                                            {renderAssistantGrid(displayedMyAssistants, t("components.community_assistants.my_assistants"))}
                                            {hasHiddenMyAssistants && (
                                                <div className={styles.showMoreRow}>
                                                    <Button appearance="secondary" onClick={() => setShowAllMyAssistants(true)}>
                                                        {t(
                                                            "components.community_assistants.show_more_personal_assistants",
                                                            "Mehr persönliche Assistenten anzeigen"
                                                        )}
                                                    </Button>
                                                </div>
                                            )}
                                        </>
                                    )}

                                    {!isSearching && myAssistantFilter === "all" && orphans.length > 0 && (
                                        <div className={styles.assistantSection}>
                                            <h2 className={styles.sectionTitle}>{t("components.community_assistants.orphaned_chats_heading")}</h2>
                                            <div
                                                className={styles.assistantsGrid}
                                                role="list"
                                                aria-label={t("components.community_assistants.orphaned_chats_heading")}
                                            >
                                                {orphans.map(orphan => (
                                                    <DiscoveryCard
                                                        key={orphan.id}
                                                        id={orphan.id}
                                                        title={orphan.title ?? t("components.community_assistants.orphaned_deleted_title")}
                                                        infoLinkHref={orphan.info_link}
                                                        description={
                                                            orphan.kind === "deleted" || !orphan.description
                                                                ? t(
                                                                      orphan.kind === "deleted"
                                                                          ? "components.community_assistants.orphaned_deleted_description"
                                                                          : orphan.kind === "revoked"
                                                                            ? "components.community_assistants.orphaned_revoked_description"
                                                                            : "components.community_assistants.orphaned_unsubscribed_description"
                                                                  )
                                                                : orphan.description
                                                        }
                                                        badges={
                                                            orphan.kind === "deleted"
                                                                ? [
                                                                      {
                                                                          label: t("components.community_assistants.deleted_badge"),
                                                                          tone: "danger"
                                                                      }
                                                                  ]
                                                                : orphan.kind === "revoked"
                                                                  ? [
                                                                        {
                                                                            label: t("components.community_assistants.revoked_badge"),
                                                                            tone: "warning"
                                                                        }
                                                                    ]
                                                                  : undefined
                                                        }
                                                        subscriberCount={0}
                                                        linkTo={`/${orphan.kind === "deleted" ? "deleted/communityassistant" : "communityassistant"}/${orphan.id}`}
                                                        role="listitem"
                                                    />
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </section>

                                <section className={styles.assistantSection} aria-labelledby="community-assistants-heading">
                                    <div className={styles.sectionHeaderRow}>
                                        <h2 id="community-assistants-heading" className={styles.sectionTitle}>
                                            {t("components.community_assistants.discover_community", "Community entdecken")}
                                        </h2>
                                        <Dropdown
                                            id="community-assistant-sort"
                                            value={selectedCommunitySortLabel}
                                            selectedOptions={[communitySortMethod]}
                                            appearance="subtle"
                                            className={sortDropdownClassName}
                                            button={{ children: <span className={styles.sortDropdownValue}>{selectedCommunitySortLabel}</span> }}
                                            onOptionSelect={handleCommunitySortChange}
                                            aria-label={t("components.community_assistants.sort_by", "Sortieren nach")}
                                        >
                                            <Option value="subscriptions" text={t("components.community_assistants.sort_popular", "Beliebteste")}>
                                                {t("components.community_assistants.sort_popular", "Beliebteste")}
                                            </Option>
                                            <Option value="updated" text={t("components.community_assistants.sort_updated", "Zuletzt aktualisiert")}>
                                                {t("components.community_assistants.sort_updated", "Zuletzt aktualisiert")}
                                            </Option>
                                            <Option value="title" text={t("components.community_assistants.sort_title", "Name")}>
                                                {t("components.community_assistants.sort_title", "Name")}
                                            </Option>
                                        </Dropdown>
                                    </div>

                                    {communityAssistants.length === 0
                                        ? isSearching
                                            ? renderSearchEmptyState()
                                            : renderCommunityEmptyState()
                                        : renderAssistantGrid(communityAssistants, t("components.community_assistants.discover_community"))}
                                </section>
                            </div>
                        )}
                    </div>
                </div>

                <div
                    ref={detailsSlotRef}
                    className={styles.detailsSidebarSlot}
                    data-open={isDrawerOpen}
                    inert={!isDrawerOpen}
                    onTransitionEnd={handleDetailsSidebarSlotTransitionEnd}
                >
                    <AssistantDetailsSidebar
                        isOpen={isDrawerOpen}
                        onClose={closeDrawer}
                        assistant={selectedAssistant}
                        ownedAssistantIds={ownedAssistantIds}
                        onStartChat={startConversation}
                        onOpenChatHistory={openChatHistory}
                        onEdit={editAssistant}
                        onExport={exportAssistant}
                        onDelete={deleteAssistant}
                        onUnsubscribe={unsubscribeAssistant}
                        onMigrateLocal={
                            selectedAssistant?.isLocalAssistant
                                ? trigger => {
                                      confirmationTriggerRef.current = trigger;
                                      setShowLocalMigrateConfirm(true);
                                  }
                                : undefined
                        }
                    />
                </div>
            </div>

            <ConfirmationDialog
                open={showLocalMigrateConfirm}
                onOpenChange={setShowLocalMigrateConfirm}
                onConfirm={performLocalMigration}
                returnFocusRef={confirmationTriggerRef}
                fallbackFocusRef={searchRef}
                title={t("components.community_assistants.local_migration_confirm_title", { title: selectedAssistant?.title ?? "" })}
                message={t("components.community_assistants.local_migration_confirm_message")}
                confirmLabel={t("components.community_assistants.local_migration_confirm_action")}
            />
            <ConfirmationDialog
                open={showDeleteConfirm}
                onOpenChange={setShowDeleteConfirm}
                onConfirm={() => performDelete(true)}
                returnFocusRef={confirmationTriggerRef}
                fallbackFocusRef={focusAfterRemovalRef}
                title={
                    selectedAssistant?.isDeletedSnapshot
                        ? t("components.community_assistants.leftover_chats_cleanup_confirm_title")
                        : t("components.community_assistants.assistant_delete_confirm_title", { title: selectedAssistant?.title ?? "" })
                }
                message={t(
                    selectedAssistant?.isDeletedSnapshot
                        ? "components.community_assistants.leftover_chats_cleanup_confirm_message"
                        : "components.community_assistants.assistant_delete_chats_choice_message"
                )}
                confirmLabel={t(
                    selectedAssistant?.isDeletedSnapshot
                        ? "components.community_assistants.leftover_chats_cleanup_confirm_action"
                        : "components.community_assistants.delete_assistant_action"
                )}
                tone="danger"
                secondaryAction={
                    selectedAssistant?.isDeletedSnapshot
                        ? undefined
                        : {
                              label: t("components.community_assistants.delete_assistant_and_chats_action"),
                              onClick: () => performDelete(false),
                              tone: "danger"
                          }
                }
            />
            <ConfirmationDialog
                open={showUnsubscribeConfirm}
                onOpenChange={setShowUnsubscribeConfirm}
                onConfirm={() => performUnsubscribe(false)}
                returnFocusRef={confirmationTriggerRef}
                fallbackFocusRef={focusAfterRemovalRef}
                title={t("components.community_assistants.unsubscribe_confirm_title", { title: selectedAssistant?.title ?? "" })}
                message={t("components.community_assistants.unsubscribe_confirm_message")}
                confirmLabel={t("components.community_assistants.unsubscribe")}
                secondaryAction={{
                    label: t("components.community_assistants.unsubscribe_and_delete_chats_action"),
                    onClick: () => performUnsubscribe(true),
                    tone: "danger"
                }}
            />
            <PendingCreateDraftConfirmDialog
                open={pendingImportDraft !== null}
                returnFocusRef={importButtonRef}
                fallbackFocusRef={searchRef}
                onOpenChange={open => {
                    if (!open) setPendingImportDraft(null);
                }}
                onOverwrite={() => (pendingImportDraft ? openImportedDraft(pendingImportDraft) : undefined)}
                onOpenExistingDraft={() => navigate("/assistant/create")}
            />
            {isMockMode && (
                <ConfirmationDialog
                    open={showResetMockConfirm}
                    onOpenChange={setShowResetMockConfirm}
                    onConfirm={resetMockData}
                    returnFocusRef={resetButtonRef}
                    fallbackFocusRef={searchRef}
                    title={t("discovery.reset_mock_data_confirm_title")}
                    message={t("discovery.reset_mock_data_confirm_message")}
                    confirmLabel={t("discovery.reset_mock_data")}
                    tone="danger"
                />
            )}
        </div>
    );
};

export default Discovery;
