import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    Dialog,
    DialogActions,
    DialogBody,
    DialogContent,
    DialogSurface,
    DialogTitle,
    Field,
    Input,
    Menu,
    MenuList,
    MenuPopover,
    MenuTrigger,
    Skeleton,
    SkeletonItem,
    Tab,
    TabList,
    Text,
    Tooltip
} from "@fluentui/react-components";
import {
    Delete20Regular,
    Edit20Regular,
    MoreHorizontal20Regular,
    Pin16Regular,
    Pin20Regular,
    PinOff20Regular,
    Globe20Regular,
    Bot20Regular
} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { useUnifiedHistory } from "./UnifiedHistoryContext";
import { UnifiedHistoryEntry, UnifiedHistoryStorage } from "./unifiedHistoryStorage";
import { ConfirmationDialog } from "../ConfirmationDialog/ConfirmationDialog";
import { MenuItem } from "../../ui/MenuItem";
import { useGlobalToastContext } from "../GlobalToastHandler/GlobalToastContext";
import styles from "./UnifiedSidebarHistory.module.css";
import { Button } from "../../ui/Button";

const HISTORY_TAB_STORAGE_KEY = "UNIFIED_HISTORY_ASSISTANT_TAB";
const DELETE_DIALOG_TITLE_MAX_LENGTH = 80;

type HistoryTab = "all" | "assistant";

const storage = new UnifiedHistoryStorage();

const getEntryKey = (entry: UnifiedHistoryEntry) => `${entry.kind}-${entry.id}`;

interface UnifiedSidebarHistoryProps {
    requestClose?: () => void;
}

const HistoryListSkeleton = ({ label }: { label: string }) => (
    <Skeleton aria-label={label} className={styles.loadingList}>
        {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className={styles.loadingRow}>
                <SkeletonItem shape="rectangle" className={index === 1 || index === 4 ? styles.loadingNameShort : styles.loadingName} />
            </div>
        ))}
    </Skeleton>
);

export const UnifiedSidebarHistory = ({ requestClose }: UnifiedSidebarHistoryProps) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { pageContext, refreshVersion, refreshHistory } = useUnifiedHistory();
    const { showError, showSuccess } = useGlobalToastContext();
    const [entries, setEntries] = useState<UnifiedHistoryEntry[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [hasLoaded, setHasLoaded] = useState(false);
    const hasLoadedRef = useRef(false);
    const historyLabelRef = useRef<HTMLElement>(null);
    const lastFocusedOptionsRef = useRef<HTMLButtonElement>(null);
    const chatButtonsRef = useRef(new Map<string, HTMLButtonElement>());
    const focusAfterDeleteRef = useRef<HTMLElement | null>(null);
    const deletedKeysRef = useRef(new Set<string>());
    const [entryToDelete, setEntryToDelete] = useState<UnifiedHistoryEntry | null>(null);
    const [openMenuEntryKey, setOpenMenuEntryKey] = useState<string | null>(null);
    const [renameDialogOpen, setRenameDialogOpen] = useState(false);
    const [renameCandidate, setRenameCandidate] = useState("");
    const [renameTargetId, setRenameTargetId] = useState<string | null>(null);
    const [tab, setTab] = useState<HistoryTab>(() => {
        const stored = localStorage.getItem(HISTORY_TAB_STORAGE_KEY);
        return stored === "assistant" ? "assistant" : "all";
    });

    const isAssistantContext = pageContext?.kind === "assistant";
    const activeChatId = pageContext?.activeChatId;

    const getEntryTitle = useCallback((entry?: UnifiedHistoryEntry | null) => entry?.name || t("components.history.unnamed_chat"), [t]);

    const getDialogTitle = useCallback(
        (entry?: UnifiedHistoryEntry | null) => {
            const title = getEntryTitle(entry);
            if (title.length <= DELETE_DIALOG_TITLE_MAX_LENGTH) {
                return title;
            }

            return `${title.slice(0, DELETE_DIALOG_TITLE_MAX_LENGTH - 1)}…`;
        },
        [getEntryTitle]
    );

    const loadHistory = useCallback(async () => {
        if (!hasLoadedRef.current) {
            setIsLoading(true);
        }
        try {
            setEntries(await storage.getAllHistoryEntries());
        } finally {
            setIsLoading(false);
            hasLoadedRef.current = true;
            setHasLoaded(true);
        }
    }, []);

    useEffect(() => {
        void loadHistory();
    }, [loadHistory, refreshVersion]);

    const assistantEntries = useMemo(
        () => (isAssistantContext ? entries.filter(entry => entry.kind === "assistant" && entry.assistantId === pageContext.assistantId) : []),
        [entries, isAssistantContext, pageContext]
    );

    const effectiveTab = isAssistantContext ? tab : "all";
    const visibleEntries = effectiveTab === "assistant" ? assistantEntries : entries;

    const handleTabChange = (_event: unknown, data: { value: unknown }) => {
        const nextTab = data.value === "assistant" ? "assistant" : "all";
        setTab(nextTab);
        localStorage.setItem(HISTORY_TAB_STORAGE_KEY, nextTab);
    };

    const navigateToEntry = async (entry: UnifiedHistoryEntry) => {
        if (entry.kind === "chat") {
            navigate(`/chat?chatId=${encodeURIComponent(entry.id)}`);
            requestClose?.();
            return;
        }

        if (!entry.assistantId) {
            return;
        }

        const assistantPath = await storage.getAssistantPath(entry.assistantId);
        navigate(`${assistantPath}?chatId=${encodeURIComponent(entry.id)}`);
        requestClose?.();
    };

    const deleteEntry = async (entry: UnifiedHistoryEntry) => {
        const deletedTitle = getEntryTitle(entry);
        const isDeletingActiveChat = activeChatId === entry.id;
        const entryKey = getEntryKey(entry);
        const deletedIndex = visibleEntries.findIndex(item => getEntryKey(item) === entryKey);
        const neighbourKeys = [...visibleEntries.slice(deletedIndex + 1), ...visibleEntries.slice(0, deletedIndex).reverse()].map(getEntryKey);
        deletedKeysRef.current.add(entryKey);
        try {
            await storage.deleteEntry(entry);
            // The deleted row takes its options button with it, so keep the user's place in the list instead.
            // Resolved only now, because other deletions may have removed the neighbour in the meantime.
            const neighbourKey = neighbourKeys.find(key => !deletedKeysRef.current.has(key) && chatButtonsRef.current.has(key));
            focusAfterDeleteRef.current = (neighbourKey && chatButtonsRef.current.get(neighbourKey)) || historyLabelRef.current;
            setEntries(current => current.filter(item => item.kind !== entry.kind || item.id !== entry.id));
            refreshHistory();
            setEntryToDelete(null);
            showSuccess(t("components.history.delete_success_title"), t("components.history.delete_success_message", { name: deletedTitle }));

            if (isDeletingActiveChat) {
                pageContext?.resetActiveChat?.(entry.id);
                await navigate("/");
                requestClose?.();
            }
        } catch (error) {
            deletedKeysRef.current.delete(entryKey);
            console.error("Failed to delete history entry", error);
            showError(t("components.history.delete_failed_title"), t("components.history.delete_failed_message", { name: deletedTitle }));
        }
    };

    const closeRenameDialog = useCallback(() => {
        setRenameDialogOpen(false);
        setRenameCandidate("");
        setRenameTargetId(null);
    }, []);

    const renameEntry = (entry: UnifiedHistoryEntry) => {
        setRenameTargetId(entry.id);
        setRenameCandidate(entry.name ?? "");
        setRenameDialogOpen(true);
    };

    const confirmRenameEntry = async () => {
        const trimmedName = renameCandidate.trim();
        if (!trimmedName) {
            return;
        }

        const entry = entries.find(historyEntry => historyEntry.id === renameTargetId);
        if (!entry) {
            closeRenameDialog();
            return;
        }

        try {
            await storage.renameEntry(entry, trimmedName);
            refreshHistory();
            closeRenameDialog();
        } catch (error) {
            console.error("Failed to rename history entry", error);
            showError(t("components.history.rename_failed_title"), t("components.history.rename_failed_message"));
        }
    };

    const changeFavourite = async (entry: UnifiedHistoryEntry, favorite: boolean) => {
        try {
            await storage.changeFavourite(entry, favorite);
            refreshHistory();
        } catch (error) {
            console.error("Failed to update history entry favourite state", error);
            showError(t("components.history.favorite_failed_title"), t("components.history.favorite_failed_message"));
        }
    };

    const isInitialLoading = isLoading && !hasLoaded;

    return (
        <div className={styles.root} aria-busy={isInitialLoading}>
            <Text as="span" size={200} weight="semibold" ref={historyLabelRef} tabIndex={-1} className={styles.historyLabel}>
                {t("components.history.recents_label")}
            </Text>
            {isAssistantContext && (
                <TabList selectedValue={tab} onTabSelect={handleTabChange} className={styles.tabs} size="small">
                    <Tab value="all" icon={<Globe20Regular />}>
                        {t("components.history.all_chats")}
                    </Tab>
                    <Tooltip
                        content={
                            pageContext?.kind === "assistant" && pageContext.assistantTitle?.trim()
                                ? pageContext.assistantTitle
                                : t("components.history.current_assistant")
                        }
                        relationship="description"
                    >
                        <Tab value="assistant" icon={<Bot20Regular />} className={styles.assistantTab}>
                            <span className={styles.assistantTabLabel}>
                                {pageContext?.kind === "assistant" && pageContext.assistantTitle?.trim()
                                    ? pageContext.assistantTitle
                                    : t("components.history.current_assistant")}
                            </span>
                        </Tab>
                    </Tooltip>
                </TabList>
            )}

            {isInitialLoading ? (
                <HistoryListSkeleton label={t("components.history.loading")} />
            ) : visibleEntries.length === 0 ? (
                <div className={styles.emptyState}>{t(effectiveTab === "assistant" ? "components.history.empty_assistant" : "components.history.empty")}</div>
            ) : (
                <div className={styles.list} role="list" aria-label={t("components.history.history")}>
                    {visibleEntries.map(entry => {
                        const isActive = activeChatId === entry.id;
                        const title = entry.name || t("components.history.unnamed_chat");
                        const entryKey = getEntryKey(entry);
                        const isMenuOpen = openMenuEntryKey === entryKey;

                        return (
                            <div key={entryKey} className={`${styles.row} ${isMenuOpen ? styles.rowMenuOpen : ""}`} role="listitem">
                                <Tooltip content={title} relationship="description" positioning={{ position: "after", offset: 40 }} showDelay={400}>
                                    <Button
                                        ref={element => {
                                            if (!element) return;
                                            chatButtonsRef.current.set(entryKey, element);
                                            return () => {
                                                chatButtonsRef.current.delete(entryKey);
                                            };
                                        }}
                                        appearance="subtle"
                                        className={styles.chatButton}
                                        onClick={() => void navigateToEntry(entry)}
                                        aria-current={isActive ? "page" : undefined}
                                    >
                                        <span className={styles.chatButtonContent}>
                                            <span className={styles.chatName}>{title}</span>
                                        </span>
                                    </Button>
                                </Tooltip>

                                {entry.favorite && <Pin16Regular className={styles.pinnedIcon} aria-hidden="true" />}

                                <div className={styles.optionsSlot}>
                                    <Menu onOpenChange={(_event, data) => setOpenMenuEntryKey(data.open ? entryKey : null)}>
                                        <MenuTrigger disableButtonEnhancement>
                                            <Button
                                                icon={<MoreHorizontal20Regular />}
                                                appearance="subtle"
                                                size="small"
                                                aria-label={t("components.history.options")}
                                                onFocus={event => {
                                                    lastFocusedOptionsRef.current = event.currentTarget;
                                                }}
                                                onClick={event => {
                                                    lastFocusedOptionsRef.current = event.currentTarget;
                                                }}
                                            />
                                        </MenuTrigger>
                                        <MenuPopover className={styles.menuPopover}>
                                            <MenuList className={styles.menuList}>
                                                <MenuItem
                                                    icon={entry.favorite ? <PinOff20Regular /> : <Pin20Regular />}
                                                    onClick={() => void changeFavourite(entry, !entry.favorite)}
                                                >
                                                    {entry.favorite ? t("components.history.unpin_chat") : t("components.history.pin_chat")}
                                                </MenuItem>
                                                <MenuItem icon={<Edit20Regular />} onClick={() => renameEntry(entry)}>
                                                    {t("components.history.rename")}
                                                </MenuItem>
                                                <MenuItem tone="danger" icon={<Delete20Regular />} onClick={() => setEntryToDelete(entry)}>
                                                    {t("components.history.delete")}
                                                </MenuItem>
                                            </MenuList>
                                        </MenuPopover>
                                    </Menu>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
            <ConfirmationDialog
                open={entryToDelete !== null}
                onOpenChange={open => {
                    if (!open) {
                        setEntryToDelete(null);
                    }
                }}
                onConfirm={() => (entryToDelete ? deleteEntry(entryToDelete) : undefined)}
                title={t("components.history.delete_confirm_title")}
                message={t("components.history.delete_confirm_message", {
                    name: getDialogTitle(entryToDelete)
                })}
                confirmLabel={t("components.history.delete")}
                tone="danger"
                returnFocusRef={lastFocusedOptionsRef}
                fallbackFocusRef={focusAfterDeleteRef}
            />
            <Dialog open={renameDialogOpen} onOpenChange={(_event, data) => (data.open ? setRenameDialogOpen(true) : closeRenameDialog())} inertTrapFocus>
                <DialogSurface aria-label={t("components.history.rename")}>
                    <DialogBody>
                        <DialogTitle>{t("components.history.rename")}</DialogTitle>
                        <DialogContent>
                            <form
                                id="rename-history-entry-form"
                                onSubmit={event => {
                                    event.preventDefault();
                                    void confirmRenameEntry();
                                }}
                            >
                                <Field label={t("components.history.newchat")}>
                                    <Input
                                        autoFocus
                                        value={renameCandidate}
                                        onChange={(_event, data) => setRenameCandidate(data.value)}
                                        aria-label={t("components.history.newchat")}
                                    />
                                </Field>
                            </form>
                        </DialogContent>
                        <DialogActions>
                            <Button appearance="secondary" onClick={closeRenameDialog}>
                                {t("common.cancel")}
                            </Button>
                            <Button appearance="primary" type="submit" form="rename-history-entry-form" disabled={!renameCandidate.trim()}>
                                {t("components.history.rename")}
                            </Button>
                        </DialogActions>
                    </DialogBody>
                </DialogSurface>
            </Dialog>
        </div>
    );
};
