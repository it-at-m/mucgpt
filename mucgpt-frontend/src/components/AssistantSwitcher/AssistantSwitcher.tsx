import {
    AriaLiveAnnouncer,
    DrawerBody,
    DrawerHeader,
    DrawerHeaderTitle,
    OverlayDrawer,
    Popover,
    PopoverSurface,
    PopoverTrigger,
    Skeleton,
    SkeletonItem,
    Tooltip,
    makeStyles,
    mergeClasses,
    useAnnounce,
    tokens,
    useId,
    type PopoverProps
} from "@fluentui/react-components";
import {
    ArrowRight20Regular,
    Bot20Regular,
    Chat20Regular,
    Checkmark20Regular,
    ChevronDown16Regular,
    CompassNorthwest20Regular,
    Dismiss24Regular
} from "@fluentui/react-icons";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { MOBILE_LAYOUT_MEDIA_QUERY } from "../../constants";
import { formatKeyboardShortcut, getAriaKeyShortcuts, KEYBOARD_SHORTCUTS, useKeyboardShortcut } from "../../hooks/useKeyboardShortcut";
import { useAssistantPickerData, type PickerAssistant, type PickerAssistantSource } from "../../hooks/useAssistantPickerData";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { Button } from "../../ui/Button";
import { SearchBox, type SearchBoxProps } from "../../ui/SearchBox";
import styles from "./AssistantSwitcher.module.css";
import { AssistantSwitcherHint, useAssistantSwitcherHintDismissal } from "./AssistantSwitcherHint";

export type AssistantSwitcherSelection = { kind: "free" } | { kind: "assistant"; id: string; title: string };

interface Props {
    selection: AssistantSwitcherSelection;
    /** In a chat with messages every pick starts a new chat and the old one stays in the history; the one-time hint is for empty chats only. */
    hasMessages?: boolean;
    /** False when no new chat can start with the current selection, e.g. a deleted assistant or one without access. */
    canStartWithSelection?: boolean;
}

interface SwitcherOption {
    key: string;
    kind: "free" | "assistant" | "discover";
    title: string;
    linkTo: string;
}

interface SwitcherSection {
    id: string;
    label?: string;
    options: SwitcherOption[];
}

const MAX_RECENT = 3;
const FREE_CHAT_KEY = "free";
const DISCOVER_KEY = "discover";
// Varied widths so the placeholder reads as a list of names rather than a block.
const SKELETON_TITLE_WIDTHS = ["72%", "54%", "64%", "46%"];
const STARTABLE_SOURCES = new Set<PickerAssistantSource>(["local", "owned", "subscribed"]);

// The trigger sits in the page heading and must keep the heading's type instead of the button's.
const useStyles = makeStyles({
    // Replaces the surface's own padding, which a CSS module class cannot reliably override, so the footer border spans the full width.
    surface: {
        padding: 0
    },
    sheetBody: {
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        padding: 0
    },
    trigger: {
        color: tokens.colorNeutralForeground1,
        fontSize: "inherit",
        fontWeight: "inherit",
        lineHeight: "inherit",
        maxWidth: "100%",
        minWidth: 0,
        // The icon slot has its own inset, so the smaller end padding looks the same as the start padding.
        paddingLeft: tokens.spacingHorizontalS,
        paddingRight: tokens.spacingHorizontalXXS
    },
    // The top margin centers the chevron on the capital letters instead of the line box.
    triggerIcon: {
        marginTop: tokens.spacingVerticalXXS,
        marginLeft: tokens.spacingHorizontalXXS
    },
    // Ties the hint to the control it explains; inset, because the heading clips everything outside the trigger.
    hinted: {
        backgroundColor: tokens.colorBrandBackground2,
        boxShadow: `inset 0 0 0 ${tokens.strokeWidthThick} ${tokens.colorBrandStroke1}`
    }
});

const toOption = (assistant: PickerAssistant): SwitcherOption => ({
    key: assistant.id,
    kind: "assistant",
    title: assistant.title,
    linkTo: assistant.linkTo
});

const OPTION_ICONS = {
    free: <Chat20Regular />,
    assistant: <Bot20Regular />,
    discover: <CompassNorthwest20Regular />
} as const;

/** Lets the user choose free chat or an assistant for a new chat; an empty chat shows it as its title, a chat with messages in front of the title. */
export const AssistantSwitcher = ({ selection, hasMessages = false, canStartWithSelection = true }: Props) => {
    const { t } = useTranslation();
    const classes = useStyles();
    const navigate = useNavigate();
    const [open, setOpen] = useState(false);
    const isMobile = useMediaQuery(MOBILE_LAYOUT_MEDIA_QUERY);
    const label = selection.kind === "free" ? t("chat_header.free_chat") : selection.title;
    const selectedKey = selection.kind === "free" ? FREE_CHAT_KEY : selection.id;
    const [triggerElement, setTriggerElement] = useState<HTMLButtonElement | null>(null);
    const [hintVisible, setHintVisible] = useState(false);
    const { dismissed: hintDismissed, dismiss: dismissHint } = useAssistantSwitcherHintDismissal();
    const showHint = selection.kind === "free" && !hasMessages && !hintDismissed;
    const restartsSelection = hasMessages && canStartWithSelection;
    const description = t(hasMessages ? "chat_header.new_chat_description" : "chat_header.switch_description");
    const hintHighlighted = showHint && hintVisible;

    // A record marks a shortcut opening even when there was no focusable origin; null means no restoration is needed.
    const shortcutFocusOrigin = useRef<{ element: HTMLElement | null } | null>(null);

    const openSwitcher = useCallback(() => {
        shortcutFocusOrigin.current = null;
        if (showHint) dismissHint();
        setOpen(true);
    }, [dismissHint, showHint]);

    useEffect(() => {
        if (open) return;
        const origin = shortcutFocusOrigin.current;
        shortcutFocusOrigin.current = null;
        if (origin) (origin.element?.isConnected ? origin.element : triggerElement)?.focus();
    }, [open, triggerElement]);

    // Shortcuts are unavailable on mobile layouts.
    useKeyboardShortcut(
        KEYBOARD_SHORTCUTS.assistantSwitcher,
        () => {
            const origin = document.activeElement;
            openSwitcher();
            shortcutFocusOrigin.current = { element: origin instanceof HTMLElement && origin !== document.body ? origin : null };
        },
        !isMobile
    );

    const handleOpenChange: PopoverProps["onOpenChange"] = (event, data) => {
        if (data.open) {
            openSwitcher();
            return;
        }
        // A click outside puts the focus where the user clicked.
        if (event.type !== "keydown") shortcutFocusOrigin.current = null;
        setOpen(false);
    };

    const goTo = (path: string) => {
        setOpen(false);
        navigate(path);
    };

    const pick = (option: SwitcherOption) => {
        if (option.kind === "discover") {
            goTo(option.linkTo);
            return;
        }
        if (option.key === selectedKey && !restartsSelection) {
            setOpen(false);
            return;
        }
        goTo(`${option.linkTo}?new=${Date.now()}`);
    };

    const trigger = (
        <Tooltip
            content={isMobile ? description : `${description} (${formatKeyboardShortcut(KEYBOARD_SHORTCUTS.assistantSwitcher, t)})`}
            relationship="description"
            positioning="below"
        >
            <Button
                ref={setTriggerElement}
                appearance="subtle"
                className={mergeClasses(classes.trigger, hintHighlighted && classes.hinted)}
                icon={{ children: <ChevronDown16Regular />, className: classes.triggerIcon }}
                iconPosition="after"
                aria-haspopup="dialog"
                aria-keyshortcuts={isMobile ? undefined : getAriaKeyShortcuts(KEYBOARD_SHORTCUTS.assistantSwitcher)}
                // The popover trigger sets both itself; the sheet has no trigger wrapper.
                {...(isMobile && { "aria-expanded": open, onClick: openSwitcher })}
            >
                <span className={styles.triggerLabel}>{label}</span>
            </Button>
        </Tooltip>
    );

    const hint = showHint && (
        <AssistantSwitcherHint target={triggerElement} onVisibleChange={setHintVisible} onDismiss={dismissHint} onOpenSwitcher={openSwitcher} />
    );

    // On phones the picker is a bottom sheet within thumb reach; its close button takes the initial focus, so the keyboard does not cover the list.
    if (isMobile) {
        return (
            <>
                {trigger}
                <OverlayDrawer
                    open={open}
                    position="bottom"
                    className={styles.sheet}
                    onOpenChange={(_, data) => setOpen(data.open)}
                    aria-label={t("chat_header.picker_label")}
                >
                    <DrawerHeader className={styles.sheetHeader}>
                        <DrawerHeaderTitle
                            action={<Button appearance="subtle" aria-label={t("common.close")} icon={<Dismiss24Regular />} onClick={() => setOpen(false)} />}
                        >
                            {t("chat_header.picker_label")}
                        </DrawerHeaderTitle>
                    </DrawerHeader>
                    <DrawerBody className={classes.sheetBody}>
                        <AriaLiveAnnouncer>
                            <SwitcherPanel selectedKey={selectedKey} restartsSelection={restartsSelection} onPick={pick} variant="sheet" />
                        </AriaLiveAnnouncer>
                    </DrawerBody>
                </OverlayDrawer>
                {hint}
            </>
        );
    }

    return (
        <>
            <Popover open={open} onOpenChange={handleOpenChange} trapFocus positioning={{ position: "below", align: "center", offset: 4 }}>
                <PopoverTrigger>{trigger}</PopoverTrigger>
                <PopoverSurface className={mergeClasses(classes.surface, styles.surface)} aria-label={t("chat_header.picker_label")}>
                    <AriaLiveAnnouncer>
                        <SwitcherPanel selectedKey={selectedKey} restartsSelection={restartsSelection} onPick={pick} variant="popover" />
                    </AriaLiveAnnouncer>
                </PopoverSurface>
            </Popover>
            {hint}
        </>
    );
};

interface PanelProps {
    selectedKey: string;
    restartsSelection: boolean;
    onPick: (option: SwitcherOption) => void;
    variant: "popover" | "sheet";
}

const SwitcherPanel = ({ selectedKey, restartsSelection, onPick, variant }: PanelProps) => {
    const { t } = useTranslation();
    const { announce } = useAnnounce();
    const { status, busy, recent, own, subscribed } = useAssistantPickerData();
    const [query, setQuery] = useState("");
    const [activeKey, setActiveKey] = useState<string | null>(null);
    const [isKeyboardActive, setIsKeyboardActive] = useState(false);
    const searchRef = useRef<HTMLInputElement>(null);
    const listId = useId("assistant-switcher-list");
    const normalizedQuery = query.trim().toLocaleLowerCase();

    const freeChatOption: SwitcherOption = useMemo(() => ({ key: FREE_CHAT_KEY, kind: "free", title: t("chat_header.free_chat"), linkTo: "/chat" }), [t]);
    const discoverOption: SwitcherOption = useMemo(
        () => ({ key: DISCOVER_KEY, kind: "discover", title: t("chat_header.discover_all"), linkTo: "/discovery" }),
        [t]
    );

    const sections = useMemo<SwitcherSection[]>(() => {
        if (normalizedQuery) {
            const matches = [...own, ...subscribed].filter(assistant => assistant.title.toLocaleLowerCase().includes(normalizedQuery));
            return [{ id: "results", options: matches.map(toOption) }];
        }

        const recentAssistants = recent.filter(assistant => STARTABLE_SOURCES.has(assistant.source)).slice(0, MAX_RECENT);
        const recentIds = new Set(recentAssistants.map(assistant => assistant.id));
        const withoutRecent = (assistants: PickerAssistant[]) => assistants.filter(assistant => !recentIds.has(assistant.id)).map(toOption);

        return [
            { id: "recent", label: t("chat_header.recent"), options: recentAssistants.map(toOption) },
            { id: "own", label: t("chat_header.own"), options: withoutRecent(own) },
            { id: "subscribed", label: t("chat_header.subscribed"), options: withoutRecent(subscribed) }
        ].filter(section => section.options.length > 0);
    }, [normalizedQuery, own, recent, subscribed, t]);

    const options = useMemo(
        () => [freeChatOption, ...sections.flatMap(section => section.options), discoverOption],
        [discoverOption, freeChatOption, sections]
    );

    // Without a choice of the user, searching highlights the best match and browsing the current selection, so Enter takes the likely target.
    const defaultActiveKey = normalizedQuery
        ? (sections[0]?.options[0]?.key ?? FREE_CHAT_KEY)
        : options.some(option => option.key === selectedKey)
          ? selectedKey
          : FREE_CHAT_KEY;
    const effectiveActiveKey = activeKey !== null && options.some(option => option.key === activeKey) ? activeKey : defaultActiveKey;
    const getOptionId = (key: string) => `${listId}-option-${key}`;

    useEffect(() => {
        if (variant === "popover") searchRef.current?.focus();
    }, [variant]);

    const resultCount = sections.reduce((count, section) => count + section.options.length, 0);
    // Screen readers only hear the active option while typing, so the result count is announced separately.
    useEffect(() => {
        if (!normalizedQuery || status !== "ready") return;
        const message = resultCount === 0 ? t("chat_header.no_results") : t("chat_header.results_count", { count: resultCount });
        announce(message, { batchId: listId });
    }, [announce, listId, normalizedQuery, resultCount, status, t]);

    useEffect(() => {
        if (!isKeyboardActive) return;
        document.getElementById(getOptionId(effectiveActiveKey))?.scrollIntoView?.({ block: "nearest" });
    }, [effectiveActiveKey, isKeyboardActive]);

    const handleQueryChange: SearchBoxProps["onChange"] = (_, data) => {
        setQuery(data.value);
        setIsKeyboardActive(true);
        setActiveKey(null);
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        const currentIndex = options.findIndex(option => option.key === effectiveActiveKey);
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const nextIndex = event.key === "ArrowDown" ? Math.min(currentIndex + 1, options.length - 1) : Math.max(currentIndex - 1, 0);
            setActiveKey(options[nextIndex].key);
            setIsKeyboardActive(true);
        } else if (event.key === "Enter") {
            event.preventDefault();
            onPick(options[currentIndex]);
        }
    };

    const renderOption = (option: SwitcherOption) => {
        const isSelected = option.key === selectedKey;
        const isActive = option.key === effectiveActiveKey;
        return (
            <div
                key={option.key}
                id={getOptionId(option.key)}
                role="option"
                aria-selected={isSelected}
                className={styles.option}
                data-active={isActive}
                data-keyboard-active={isActive && isKeyboardActive}
                // Keeps focus in the search field, which owns the keyboard interaction.
                onMouseDown={event => event.preventDefault()}
                onMouseMove={() => {
                    setActiveKey(option.key);
                    setIsKeyboardActive(false);
                }}
                onClick={() => onPick(option)}
            >
                <span className={styles.optionIcon} aria-hidden>
                    {OPTION_ICONS[option.kind]}
                </span>
                <span className={styles.optionTitle}>{option.title}</span>
                {/* The space separates the note from the title in the option's accessible name; the flex row does not render it. */}
                {isSelected && restartsSelection && (
                    <>
                        {" "}
                        <span className={styles.optionNote}>{t("chat_header.restart_selection")}</span>
                    </>
                )}
                <span className={option.kind === "discover" ? styles.optionIcon : styles.optionCheckmark} aria-hidden>
                    {option.kind === "discover" ? <ArrowRight20Regular /> : isSelected && <Checkmark20Regular />}
                </span>
            </div>
        );
    };

    return (
        <div className={styles.panel} data-variant={variant}>
            <SearchBox
                ref={searchRef}
                className={styles.search}
                appearance="subtle"
                value={query}
                onChange={handleQueryChange}
                onKeyDown={handleKeyDown}
                placeholder={t("chat_header.search_placeholder")}
                aria-label={t("chat_header.search_placeholder")}
                role="combobox"
                aria-expanded
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={getOptionId(effectiveActiveKey)}
            />
            <div id={listId} role="listbox" className={styles.list} aria-label={t("chat_header.picker_label")}>
                <div className={styles.scrollArea}>
                    {renderOption(freeChatOption)}
                    {sections.map(section =>
                        section.label ? (
                            <div key={section.id} role="group" aria-labelledby={`${listId}-${section.id}`}>
                                <div id={`${listId}-${section.id}`} role="presentation" className={styles.groupHeader}>
                                    {section.label}
                                </div>
                                {section.options.map(renderOption)}
                            </div>
                        ) : (
                            section.options.map(renderOption)
                        )
                    )}
                    {/* Notes are disabled options because a listbox may only contain options, and only options are announced while browsing it. */}
                    {status === "loading" && (
                        <div role="option" aria-disabled aria-selected={false} aria-label={t("chat_header.loading")}>
                            <Skeleton aria-hidden>
                                {SKELETON_TITLE_WIDTHS.map(width => (
                                    <div key={width} className={styles.skeletonRow}>
                                        <SkeletonItem shape="square" size={20} />
                                        <SkeletonItem shape="rectangle" size={16} style={{ width }} />
                                    </div>
                                ))}
                            </Skeleton>
                        </div>
                    )}
                    {status === "error" && (
                        <div role="option" aria-disabled aria-selected={false} className={styles.note}>
                            {busy ? t("common.errors.assistants_busy") : t("chat_header.load_error")}
                        </div>
                    )}
                    {Boolean(normalizedQuery) && status === "ready" && resultCount === 0 && (
                        <div role="option" aria-disabled aria-selected={false} className={styles.note}>
                            {t("chat_header.no_results")}
                        </div>
                    )}
                </div>
                {/* Outside the scroll area, so discovery stays in view however long the list gets. */}
                <div className={styles.footer}>{renderOption(discoverOption)}</div>
            </div>
        </div>
    );
};
