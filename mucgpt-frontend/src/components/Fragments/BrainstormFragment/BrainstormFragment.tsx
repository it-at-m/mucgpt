import { walkTree } from "@markmap/core";
import { parse } from "@markmap/parse";
import { Markmap } from "@markmap/view";
import { useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, useEffect } from "react";
import styles from "./BrainstormFragment.module.css";
import { useTranslation } from "react-i18next";
import { Button, Tooltip, MessageBar } from "@fluentui/react-components";
import { ArrowDownload24Regular, ContentView24Regular, ScaleFill24Regular, ArrowExpand24Regular } from "@fluentui/react-icons";
import { AppThemeContext } from "../../../ui/theme/AppThemeContext";
import { stripMarkdownLinks } from "../../MarkdownRenderer/markdownLinkPolicy";
import { toFreeplaneXml } from "./freeplaneExport";
import { keepListNumbers } from "./markmapListNumbers";
import { neutralizeImagesAndLinks } from "./markmapNeutralizer";
import { BaseFragment } from "../BaseFragment/BaseFragment";
import { BaseFragmentProps } from "../types";

// Constants
const DEBOUNCE_DELAY = 500; // Increased for better performance
const MARKMAP_FIT_PADDING = 20; // Increased for better spacing
const RESCALE_DELAY = 100; // Slightly increased for smoother transitions
const DOWNLOAD_FILENAME = "Idee.mm";
const MIME_TYPE_FREEMIND = "application/x-freemind;charset=utf-8";
const MIN_CONTENT_LENGTH = 10;

interface Props extends BaseFragmentProps {
    markdown?: string;
    showLineNumbers?: boolean;
}

export const BrainstormFragment = ({ content, markdown, showLineNumbers = true }: Props) => {
    // Use markdown prop if provided, otherwise use content
    const markdownContent = markdown || content;
    const { t } = useTranslation();
    const svgEl = useRef<SVGSVGElement>(null);
    const markmapInstance = useRef<Markmap | null>(null);
    const [isSourceView, setIsSourceView] = useState(false);
    const [debouncedMarkdown, setDebouncedMarkdown] = useState(markdownContent);
    const [error, setError] = useState<string | null>(null);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const { isLight } = useContext(AppThemeContext);

    // Debounce markdown changes - to prevent frequent updates
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedMarkdown(markdownContent);
        }, DEBOUNCE_DELAY);

        return () => clearTimeout(timer);
    }, [markdownContent]);

    // Transform markdown data - memoized for performance
    const mindmapRoot = useMemo(() => {
        if (!debouncedMarkdown || debouncedMarkdown.length < MIN_CONTENT_LENGTH) {
            setError(t("components.mindmap.errors.insufficientContent"));
            return null;
        }

        try {
            setError(null);
            // Mindmap nodes must not contain clickable links (issue #228):
            // strip link/image markdown so the SVG holds plain text only.
            const { root } = parse(stripMarkdownLinks(debouncedMarkdown), { plugins: [neutralizeImagesAndLinks, keepListNumbers] });
            // markmap attaches everything but headings and list items as notes behind a
            // mouse-only marker; the source view shows that content instead.
            walkTree(root, node => {
                node.notes = [];
            });
            return root;
        } catch (err) {
            setError(t("components.mindmap.errors.transformationError"));
            console.error("Mindmap transformation error:", err);
            return null;
        }
    }, [debouncedMarkdown, t]);

    useLayoutEffect(() => {
        if (isSourceView || !svgEl.current || !mindmapRoot) return;

        try {
            const markmap = Markmap.create(svgEl.current, mindmapRoot, {
                wrapWidth: 300,
                foldLevel: 3,
                siblingGap: 10,
                levelGap: 80,
                fitPadding: MARKMAP_FIT_PADDING,
                colorScheme: isLight ? "light" : "dark"
            });
            markmap.on("fold", () => markmap.fit());
            markmapInstance.current = markmap;
        } catch (err) {
            setError(t("components.mindmap.errors.transformationError"));
            console.error("Mindmap creation error:", err);
        }

        return () => {
            markmapInstance.current?.destroy();
            markmapInstance.current = null;
        };
    }, [mindmapRoot, isSourceView, isLight, t]);

    // toggle source view
    const toggleSourceView = useCallback(() => {
        setIsSourceView(!isSourceView);
    }, [isSourceView]);

    const rescale = useCallback(() => {
        markmapInstance.current?.fit();
    }, []);

    // Toggle fullscreen mode
    const toggleFullscreen = useCallback(() => {
        setIsFullscreen(!isFullscreen);
        // Rescale after fullscreen change
        setTimeout(() => {
            rescale();
        }, RESCALE_DELAY);
    }, [isFullscreen, rescale]);

    // download mindmap
    const download = useCallback(() => {
        if (mindmapRoot) {
            // Create Freeplane XML blob
            const svgBlob = new Blob([toFreeplaneXml(mindmapRoot)], {
                type: MIME_TYPE_FREEMIND
            });

            // Create download link
            const url = URL.createObjectURL(svgBlob);
            const link = document.createElement("a");
            link.href = url;
            link.download = DOWNLOAD_FILENAME;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);

            // Clean up URL
            URL.revokeObjectURL(url);
        }
    }, [mindmapRoot]);

    // Create fragment action buttons with enhanced functionality
    const fragmentActions = (
        <>
            <Tooltip content={isSourceView ? t("components.mindmap.mindmap") : t("components.mindmap.source")} relationship="description" positioning="above">
                <Button
                    appearance="subtle"
                    aria-label={isSourceView ? t("components.mindmap.source") : t("components.mindmap.mindmap")}
                    icon={<ContentView24Regular />}
                    onClick={() => toggleSourceView()}
                    size="large"
                />
            </Tooltip>

            {!isSourceView && (
                <Tooltip content={t("components.mindmap.reset")} relationship="description" positioning="above">
                    <Button
                        appearance="subtle"
                        aria-label={t("components.mindmap.reset")}
                        icon={<ScaleFill24Regular />}
                        onClick={() => rescale()}
                        size="large"
                    />
                </Tooltip>
            )}

            {!isSourceView && (
                <Tooltip
                    content={isFullscreen ? t("components.mindmap.exitFullscreen") : t("components.mindmap.fullscreen")}
                    relationship="description"
                    positioning="above"
                >
                    <Button
                        appearance="subtle"
                        aria-label={isFullscreen ? t("components.mindmap.exitFullscreen") : t("components.mindmap.fullscreen")}
                        icon={<ArrowExpand24Regular />}
                        onClick={() => toggleFullscreen()}
                        size="large"
                    />
                </Tooltip>
            )}

            {!isSourceView && (
                <Tooltip content={t("components.mindmap.download")} relationship="description" positioning="above">
                    <Button
                        appearance="subtle"
                        aria-label={t("components.mindmap.download")}
                        icon={<ArrowDownload24Regular />}
                        onClick={() => download()}
                        size="large"
                        disabled={!mindmapRoot}
                    />
                </Tooltip>
            )}
        </>
    );

    // Fragment content based on view mode with loading and error states
    const fragmentContent = (
        <>
            {error && (
                <MessageBar intent="error" className={styles.errorMessage}>
                    {error}
                </MessageBar>
            )}

            {!isSourceView ? (
                <div className={`${styles.svgContainer} ${isFullscreen ? styles.fullscreen : ""}`}>
                    <svg id="markmap" className={styles.svgMark} ref={svgEl} role="img" aria-label={t("components.mindmap.mindmap")} />
                    {isFullscreen && (
                        <Button
                            appearance="subtle"
                            className={styles.fullscreenExit}
                            onClick={toggleFullscreen}
                            aria-label={t("components.mindmap.exitFullscreen")}
                        >
                            ×
                        </Button>
                    )}
                </div>
            ) : (
                <div className={`${styles.answerText} ${showLineNumbers ? styles.withLineNumbers : ""}`}>
                    {showLineNumbers ? (
                        <pre>
                            {debouncedMarkdown.split("\n").map((line, index) => (
                                <div key={index} className={styles.sourceLine}>
                                    <span className={styles.lineNumber}>{index + 1}</span>
                                    <span className={styles.lineContent}>{line}</span>
                                </div>
                            ))}
                        </pre>
                    ) : (
                        debouncedMarkdown
                    )}
                </div>
            )}
        </>
    );

    return (
        <BaseFragment
            title="Brainstorming"
            content={debouncedMarkdown}
            actions={fragmentActions}
            className={isFullscreen ? styles.fullscreenFragment : undefined}
        >
            {fragmentContent}
        </BaseFragment>
    );
};
