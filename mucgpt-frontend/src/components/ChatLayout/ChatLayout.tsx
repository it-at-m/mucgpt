import { ReactNode, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Button } from "@fluentui/react-components";
import { ArrowDown24Regular } from "@fluentui/react-icons";

import styles from "./ChatLayout.module.css";
import { SafeMarkdown } from "../MarkdownRenderer/SafeMarkdown";
import { ChatDisclaimer } from "../ChatDisclaimer";

interface Props {
    /** Shown below the composer of an empty chat, e.g. starter prompts or assistant suggestions. */
    suggestions?: ReactNode;
    answers: ReactNode;
    input: ReactNode;
    showStarterPrompts: boolean;
    /** The chat title, or a control such as the assistant switcher while the chat is empty. */
    header: ReactNode;
    /** The assistant switcher of a chat with messages: in front of the title like a breadcrumb, in place of it in a narrow header. */
    headerSwitcher?: ReactNode;
    /** The chat has no title yet: only the switcher is visible, `header` stays as the heading for screen readers. */
    headerTitlePending?: boolean;
    welcomeMessage?: string;
    header_as_markdown: boolean;
    messages_description: string;
    onHeaderClick?: () => void;
    /** Optional node rendered directly next to the header title (e.g. the assistant info-link button). */
    headerExtra?: ReactNode;
    infoDrawerOpen?: boolean;
    actions?: ReactNode;
    showDisclaimer?: boolean;
}

export const ChatLayout = ({
    suggestions,
    answers,
    input,
    showStarterPrompts,
    header,
    headerSwitcher,
    headerTitlePending = false,
    welcomeMessage,
    header_as_markdown,
    messages_description,
    onHeaderClick,
    headerExtra,
    infoDrawerOpen,
    actions,
    showDisclaimer = true
}: Props) => {
    const chatInputRef = useRef<HTMLDivElement | null>(null);
    const chatMessagesRef = useRef<HTMLUListElement | null>(null);
    const [chatInputHeight, setChatInputHeight] = useState(0);
    const [showScrollToBottom, setShowScrollToBottom] = useState(false);
    const [renderScrollToBottom, setRenderScrollToBottom] = useState(false);
    const [scrolledFromTop, setScrolledFromTop] = useState(false);
    const [scrolledFromBottom, setScrolledFromBottom] = useState(false);
    useEffect(() => {
        const element = chatInputRef.current;
        if (!element || typeof window === "undefined") {
            setChatInputHeight(0);
            return;
        }

        const updateInputHeight = () => {
            const nextHeight = Math.ceil(element.getBoundingClientRect().height);
            setChatInputHeight(previousHeight => (previousHeight === nextHeight ? previousHeight : nextHeight));
        };

        updateInputHeight();
        window.addEventListener("resize", updateInputHeight);

        if (typeof ResizeObserver === "undefined") {
            return () => window.removeEventListener("resize", updateInputHeight);
        }

        const observer = new ResizeObserver(updateInputHeight);
        observer.observe(element);

        return () => {
            window.removeEventListener("resize", updateInputHeight);
            observer.disconnect();
        };
    }, [showStarterPrompts]);

    const updateScrollToBottomVisibility = useCallback(() => {
        const element = chatMessagesRef.current;
        if (!element || showStarterPrompts) {
            setShowScrollToBottom(false);
            setScrolledFromTop(false);
            setScrolledFromBottom(false);
            return;
        }

        const distanceFromBottom = element.scrollHeight - element.scrollTop - element.clientHeight;
        const hasScrollableContent = element.scrollHeight > element.clientHeight + 1;
        setShowScrollToBottom(hasScrollableContent && distanceFromBottom > 32);
        setScrolledFromTop(hasScrollableContent && element.scrollTop > 4);
        setScrolledFromBottom(hasScrollableContent && distanceFromBottom > 4);
    }, [showStarterPrompts]);

    useEffect(() => {
        const element = chatMessagesRef.current;
        if (!element || showStarterPrompts || typeof window === "undefined") {
            setShowScrollToBottom(false);
            return;
        }

        updateScrollToBottomVisibility();
        const updateOnNextFrame = () => requestAnimationFrame(updateScrollToBottomVisibility);

        element.addEventListener("scroll", updateScrollToBottomVisibility, { passive: true });
        window.addEventListener("resize", updateOnNextFrame);

        const resizeObserver = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(updateOnNextFrame);
        resizeObserver?.observe(element);

        const mutationObserver = typeof MutationObserver === "undefined" ? undefined : new MutationObserver(updateOnNextFrame);
        mutationObserver?.observe(element, { childList: true, subtree: true, characterData: true });

        return () => {
            element.removeEventListener("scroll", updateScrollToBottomVisibility);
            window.removeEventListener("resize", updateOnNextFrame);
            resizeObserver?.disconnect();
            mutationObserver?.disconnect();
        };
    }, [answers, chatInputHeight, showStarterPrompts, updateScrollToBottomVisibility]);
    useEffect(() => {
        if (showScrollToBottom) {
            setRenderScrollToBottom(true);
            return;
        }

        if (!renderScrollToBottom || typeof window === "undefined" || typeof window.matchMedia !== "function") {
            return;
        }

        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            setRenderScrollToBottom(false);
        }
    }, [renderScrollToBottom, showScrollToBottom]);

    const handleScrollToBottomAnimationEnd = useCallback(() => {
        if (!showScrollToBottom) {
            setRenderScrollToBottom(false);
        }
    }, [showScrollToBottom]);

    const scrollToBottom = useCallback(() => {
        const element = chatMessagesRef.current;
        if (!element) {
            return;
        }

        element.scrollTo({
            top: element.scrollHeight,
            behavior: "smooth"
        });
        requestAnimationFrame(updateScrollToBottomVisibility);
    }, [updateScrollToBottomVisibility]);

    const containerStyle = { "--chatInputHeight": `${chatInputHeight}px` } as CSSProperties;

    return (
        <div className={styles.container} data-info-open={infoDrawerOpen ?? false} style={containerStyle}>
            <header className={styles.headerBar}>
                <div className={styles.leftGroup} data-title-pending={headerTitlePending}>
                    {headerSwitcher && (
                        <>
                            <span className={styles.headerSwitcher}>{headerSwitcher}</span>
                            {headerExtra && <span className={styles.headerExtra}>{headerExtra}</span>}
                            {!headerTitlePending && (
                                <span className={styles.headerSeparator} aria-hidden>
                                    /
                                </span>
                            )}
                        </>
                    )}
                    <h1 className={styles.headerTitle}>
                        {onHeaderClick ? (
                            <Button appearance="transparent" className={styles.headerTitleButton} onClick={onHeaderClick}>
                                {header}
                            </Button>
                        ) : (
                            header
                        )}
                    </h1>
                    {!headerSwitcher && headerExtra && <span className={styles.headerExtra}>{headerExtra}</span>}
                </div>

                <div className={styles.controlsContainer}>{actions}</div>
            </header>

            <div className={styles.chatRoot}>
                <div className={styles.chatContainer}>
                    {showStarterPrompts ? (
                        <div className={styles.chatEmptyState} tabIndex={0}>
                            <div className={styles.chatEmptyStateWelcome}>
                                {welcomeMessage &&
                                    (header_as_markdown ? (
                                        <div className={styles.chatEmptyStateSubtitleMarkdown}>
                                            <div className={styles.answerText}>
                                                <SafeMarkdown>{welcomeMessage}</SafeMarkdown>
                                            </div>
                                        </div>
                                    ) : (
                                        <h2 className={styles.chatEmptyStateSubtitle}>{welcomeMessage}</h2>
                                    ))}
                            </div>
                            <div className={styles.chatEmptyStateInput}>{input}</div>
                            <div className={styles.chatEmptyStateSuggestions}>{suggestions}</div>
                        </div>
                    ) : (
                        <ul
                            className={styles.allChatMessages}
                            aria-description={messages_description}
                            ref={chatMessagesRef}
                            data-fade-top={scrolledFromTop}
                            data-fade-bottom={scrolledFromBottom}
                        >
                            {answers}
                        </ul>
                    )}
                    {renderScrollToBottom && (
                        <div
                            className={styles.scrollToBottomWrapper}
                            data-state={showScrollToBottom ? "entered" : "exiting"}
                            aria-hidden={!showScrollToBottom}
                            onAnimationEnd={handleScrollToBottomAnimationEnd}
                        >
                            <Button
                                appearance="secondary"
                                shape="circular"
                                size="medium"
                                className={styles.scrollToBottomButton}
                                icon={<ArrowDown24Regular />}
                                onClick={scrollToBottom}
                                tabIndex={showScrollToBottom ? undefined : -1}
                                aria-label="Zum Ende des Chats springen"
                            />
                        </div>
                    )}
                    <div className={styles.bottomBar} ref={chatInputRef}>
                        {!showStarterPrompts && <div className={styles.chatInput}>{input}</div>}
                        {showDisclaimer && <ChatDisclaimer className={styles.disclaimer} />}
                    </div>
                </div>
            </div>
        </div>
    );
};
