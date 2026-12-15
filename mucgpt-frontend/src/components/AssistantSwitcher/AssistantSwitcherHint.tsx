import { Body1, Popover, PopoverSurface, Subtitle2, makeStyles, useId, type PopoverProps } from "@fluentui/react-components";
import { Bot20Regular, Chat20Regular, Checkmark20Regular, Dismiss20Regular } from "@fluentui/react-icons";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { TermsOfUseContext } from "../../context/TermsOfUseContext";
import { canStartChat, useAssistantPickerData } from "../../hooks/useAssistantPickerData";
import { STORAGE_KEYS } from "../../pages/layout/LayoutHelper";
import { Button } from "../../ui/Button";
import styles from "./AssistantSwitcher.module.css";

const PREVIEW_ASSISTANTS = 2;

const useStyles = makeStyles({
    // Wide enough that the explanation does not wrap into a tall column.
    surface: {
        width: "360px",
        maxWidth: "calc(100vw - 32px)",
        boxSizing: "border-box"
    },
    title: {
        margin: 0
    }
});

/** Dismisses the hint for good in this browser. */
export const dismissAssistantSwitcherHint = () => {
    // A failed write only means the hint may show once more; it must not block sending or opening the switcher.
    try {
        localStorage.setItem(STORAGE_KEYS.ASSISTANT_SWITCHER_HINT_SEEN, "true");
    } catch {
        // ignore storage errors
    }
};

/** Whether the hint was dismissed in this browser, plus the function that dismisses it for good. */
export const useAssistantSwitcherHintDismissal = () => {
    const [dismissed, setDismissed] = useState(() => localStorage.getItem(STORAGE_KEYS.ASSISTANT_SWITCHER_HINT_SEEN) === "true");
    const dismiss = useCallback(() => {
        dismissAssistantSwitcherHint();
        setDismissed(true);
    }, []);
    return { dismissed, dismiss };
};

interface Props {
    /** The switcher's trigger, which the hint points at. */
    target: HTMLElement | null;
    onVisibleChange: (visible: boolean) => void;
    onDismiss: () => void;
    /** Opens the switcher, which dismisses the hint as well. */
    onOpenSwitcher: () => void;
}

/** Introduces the assistant switcher once: a preview of its choices and a short explanation, anchored to its trigger. */
export const AssistantSwitcherHint = ({ target, onVisibleChange, onDismiss, onOpenSwitcher }: Props) => {
    const { t } = useTranslation();
    const classes = useStyles();
    const { status, recent, own, subscribed } = useAssistantPickerData();
    // The first assistants as the switcher lists them, so the preview only shows what the user can actually pick there.
    const previewAssistants = useMemo(() => {
        const recentAssistants = recent.filter(canStartChat);
        const recentIds = new Set(recentAssistants.map(assistant => assistant.id));
        return [...recentAssistants, ...[...own, ...subscribed].filter(assistant => !recentIds.has(assistant.id))].slice(0, PREVIEW_ASSISTANTS);
    }, [own, recent, subscribed]);
    const termsOfUseAccepted = useContext(TermsOfUseContext);
    const surfaceRef = useRef<HTMLDivElement>(null);
    const titleId = useId("assistant-switcher-hint-title");
    const textId = useId("assistant-switcher-hint-text");
    const [hiddenForNow, setHiddenForNow] = useState(false);
    // Waits for the preview's assistants, so the hint appears complete instead of growing after it opened,
    // and for the terms dialog, which it would otherwise cover.
    const visible = termsOfUseAccepted && status !== "loading" && target !== null && !hiddenForNow;

    useEffect(() => {
        onVisibleChange(visible);
    }, [onVisibleChange, visible]);

    // Without focus in the hint its own Escape handling never fires; dialogs and menus that handle Escape themselves prevent the default.
    useEffect(() => {
        if (!visible) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape" && !event.defaultPrevented) onDismiss();
        };
        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [onDismiss, visible]);

    // The hint unmounts on dismissal, so focus inside it would fall back to the page start.
    const dismissFromHint = () => {
        const hadFocus = surfaceRef.current?.contains(document.activeElement) ?? false;
        onDismiss();
        if (hadFocus) target?.focus();
    };

    // On short screens the hint covers part of the composer, so a click elsewhere hides it for this visit;
    // it only counts as read through its own buttons, Escape, the switcher or the first message.
    const handleOpenChange: PopoverProps["onOpenChange"] = (event, data) => {
        if (data.open) return;
        if (event.type === "keydown") dismissFromHint();
        else setHiddenForNow(true);
    };

    return (
        <Popover
            open={visible}
            onOpenChange={handleOpenChange}
            withArrow
            // The user keeps working where they are: the hint neither traps nor takes the focus when it appears.
            unstable_disableAutoFocus
            positioning={{ target, position: "below", align: "center", offset: 8, overflowBoundaryPadding: 16 }}
        >
            <PopoverSurface ref={surfaceRef} className={classes.surface} role="dialog" aria-labelledby={titleId} aria-describedby={textId}>
                <div className={styles.hint}>
                    <div className={styles.hintHeader}>
                        <Subtitle2 as="h2" id={titleId} className={classes.title}>
                            {t("chat_header.hint.title")}
                        </Subtitle2>
                        <Button
                            appearance="subtle"
                            size="small"
                            aria-label={t("chat_header.hint.close")}
                            icon={<Dismiss20Regular />}
                            onClick={dismissFromHint}
                        />
                    </div>
                    <div className={styles.preview} aria-hidden>
                        <div className={styles.option} data-selected>
                            <span className={styles.optionIcon}>
                                <Chat20Regular />
                            </span>
                            <span className={styles.optionTitle}>{t("chat_header.free_chat")}</span>
                            <span className={styles.optionCheckmark}>
                                <Checkmark20Regular />
                            </span>
                        </div>
                        {previewAssistants.map(assistant => (
                            <div key={assistant.id} className={styles.option}>
                                <span className={styles.optionIcon}>
                                    <Bot20Regular />
                                </span>
                                <span className={styles.optionTitle}>{assistant.title}</span>
                                <span className={styles.optionCheckmark} />
                            </div>
                        ))}
                    </div>
                    <Body1 id={textId}>{t("chat_header.hint.text")}</Body1>
                    <div className={styles.hintActions}>
                        <Button appearance="secondary" onClick={dismissFromHint}>
                            {t("chat_header.hint.got_it")}
                        </Button>
                        <Button appearance="primary" onClick={onOpenSwitcher}>
                            {t("chat_header.hint.open_switcher")}
                        </Button>
                    </div>
                </div>
            </PopoverSurface>
        </Popover>
    );
};
