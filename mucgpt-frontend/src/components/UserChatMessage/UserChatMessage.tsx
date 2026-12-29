import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Button, makeStyles, tokens } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import styles from "./UserChatMessage.module.css";
import { MarkdownRenderer } from "../MarkdownRenderer/MarkdownRenderer";
// import { RollBackMessage } from "./RollbackMessage";

const useToggleStyles = makeStyles({
    button: {
        fontSize: tokens.fontSizeBase300,
        fontWeight: tokens.fontWeightRegular,
        color: tokens.colorNeutralForeground2
    }
});

const COLLAPSE_THRESHOLD_LINES = 7.5;
const FALLBACK_LINE_HEIGHT_PX = 22;

const getLineHeightPx = (element: HTMLElement): number => {
    const style = window.getComputedStyle(element);
    const parsedLineHeight = Number.parseFloat(style.lineHeight);
    if (!Number.isNaN(parsedLineHeight) && parsedLineHeight > 0) {
        return parsedLineHeight;
    }
    const parsedFontSize = Number.parseFloat(style.fontSize);
    if (!Number.isNaN(parsedFontSize) && parsedFontSize > 0) {
        return parsedFontSize * 1.375;
    }
    return FALLBACK_LINE_HEIGHT_PX;
};

interface Props {
    message: string;
    onRollbackMessage?: () => void;
}

export const UserChatMessage = ({ message }: Props) => {
    const { t } = useTranslation();
    const toggleStyles = useToggleStyles();
    const contentId = useId();
    const contentRef = useRef<HTMLDivElement>(null);
    const [isCollapsible, setIsCollapsible] = useState(false);
    const [isExpanded, setIsExpanded] = useState(false);

    useEffect(() => {
        setIsExpanded(false);
    }, [message]);

    useLayoutEffect(() => {
        const element = contentRef.current;
        if (!element) return;

        const measure = () => {
            const lineHeightPx = getLineHeightPx(element);
            const nextCollapsible = element.scrollHeight > lineHeightPx * COLLAPSE_THRESHOLD_LINES;
            setIsCollapsible(prev => (prev === nextCollapsible ? prev : nextCollapsible));
        };

        measure();

        if (typeof ResizeObserver === "undefined") {
            return;
        }

        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, [message]);

    const isCollapsed = isCollapsible && !isExpanded;

    return (
        <div className={styles.messageWrapper}>
            <div className={styles.message}>
                <div
                    id={contentId}
                    ref={contentRef}
                    className={`${styles.answerText} ${isCollapsed ? styles.collapsed : ""}`}
                    onFocus={isCollapsed ? () => setIsExpanded(true) : undefined}
                >
                    <MarkdownRenderer>{message}</MarkdownRenderer>
                </div>
                {isCollapsible && (
                    <div className={styles.toggleContainer}>
                        <Button
                            type="button"
                            appearance="subtle"
                            size="small"
                            className={toggleStyles.button}
                            aria-expanded={isExpanded}
                            aria-controls={contentId}
                            onClick={() => setIsExpanded(prev => !prev)}
                        >
                            {isExpanded ? t("components.user_message.show_less") : t("components.user_message.show_more")}
                        </Button>
                    </div>
                )}
            </div>
            {/* Temporarily disabled until backend checkpoints support message rollback.
            {onRollbackMessage && (
                <div className={styles.messageActions}>
                    <RollBackMessage onRollback={onRollbackMessage} />
                </div>
            )} */}
        </div>
    );
};
