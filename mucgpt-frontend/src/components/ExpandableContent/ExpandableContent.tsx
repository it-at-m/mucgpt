import { useEffect, useId, useRef, useState, type FocusEvent, type ReactNode } from "react";
import { Link, mergeClasses } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import styles from "./ExpandableContent.module.css";

interface ExpandableContentProps {
    className?: string;
    collapsedClassName: string;
    children: ReactNode;
}

export const ExpandableContent = ({ className, collapsedClassName, children }: ExpandableContentProps) => {
    const { t } = useTranslation();
    const [isExpanded, setIsExpanded] = useState<boolean>(false);
    const [canExpand, setCanExpand] = useState<boolean>(false);
    const contentRef = useRef<HTMLDivElement>(null);
    const contentId = useId();

    useEffect(() => {
        const element = contentRef.current;
        if (!element || isExpanded) return;

        const updateCanExpand = () => setCanExpand(element.scrollHeight > element.clientHeight);
        updateCanExpand();

        if (typeof ResizeObserver === "undefined") return;
        const resizeObserver = new ResizeObserver(updateCanExpand);
        resizeObserver.observe(element);
        return () => resizeObserver.disconnect();
    }, [isExpanded]);

    // Keyboard users could otherwise tab to a link in the hidden part.
    const expandOnKeyboardFocus = (event: FocusEvent<HTMLElement>) => {
        if (canExpand && event.target.matches(":focus-visible")) setIsExpanded(true);
    };

    return (
        <div className={mergeClasses(styles.expandable, className)}>
            <div
                ref={contentRef}
                id={contentId}
                className={mergeClasses(styles.expandableContent, !isExpanded && collapsedClassName)}
                onFocus={expandOnKeyboardFocus}
            >
                {children}
            </div>
            {canExpand && (
                <Link as="button" aria-expanded={isExpanded} aria-controls={contentId} onClick={() => setIsExpanded(expanded => !expanded)}>
                    {isExpanded ? t("components.community_assistants.show_less") : t("components.community_assistants.show_more")}
                </Link>
            )}
        </div>
    );
};
