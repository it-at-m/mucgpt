import { MarkmapNode, walkTree } from "@markmap/core";
import { parse } from "@markmap/parse";
import { Markmap } from "@markmap/view";
import { useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, useEffect } from "react";
import styles from "./BrainstormFragment.module.css";
import { useTranslation } from "react-i18next";
import { Button, Dialog, DialogSurface, Tooltip, MessageBar, makeStyles, useRestoreFocusTarget } from "@fluentui/react-components";
import { ArrowDownload20Regular, ContentView20Regular, ScaleFill20Regular, ArrowExpand20Regular, Dismiss24Regular } from "@fluentui/react-icons";
import { AppThemeContext } from "../../../ui/theme/AppThemeContext";
import { stripMarkdownLinks } from "../../MarkdownRenderer/markdownLinkPolicy";
import { toFreeplaneXml } from "./freeplaneExport";
import { keepListNumbers } from "./markmapListNumbers";
import { neutralizeImagesAndLinks } from "./markmapNeutralizer";
import { BaseFragmentProps } from "../types";

// Constants
const DEBOUNCE_DELAY = 500; // Increased for better performance
const MARKMAP_FIT_PADDING = 20; // Increased for better spacing
const DOWNLOAD_FILENAME = "Idee.mm";
const MIME_TYPE_FREEMIND = "application/x-freemind;charset=utf-8";
const MIN_CONTENT_LENGTH = 10;

const useDialogStyles = makeStyles({
    surface: {
        width: "100vw",
        maxWidth: "100vw",
        height: "100dvh",
        maxHeight: "100dvh",
        borderRadius: 0
    }
});

interface Props extends BaseFragmentProps {
    markdown?: string;
    showLineNumbers?: boolean;
}

export const BrainstormFragment = ({ content, markdown, showLineNumbers = true }: Props) => {
    // Use markdown prop if provided, otherwise use content
    const markdownContent = markdown || content;
    const { t } = useTranslation();
    const dialogStyles = useDialogStyles();
    const restoreFocusTarget = useRestoreFocusTarget();
    const [svgElement, setSvgElement] = useState<SVGSVGElement | null>(null);
    const markmapInstance = useRef<Markmap | null>(null);
    const lastFolds = useRef<{ root: MarkmapNode; ids: ReadonlySet<string> } | null>(null);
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
        if (!svgElement || !mindmapRoot) return;

        const resizeObserver = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => markmapInstance.current?.fit());

        try {
            const markmap = Markmap.create(svgElement, mindmapRoot, {
                wrapWidth: 300,
                foldLevel: 3,
                siblingGap: 10,
                levelGap: 80,
                fitPadding: MARKMAP_FIT_PADDING,
                colorScheme: isLight ? "light" : "dark"
            });
            markmap.on("fold", () => markmap.fit());
            // Entering fullscreen mounts a new SVG: keep what the user folded.
            if (lastFolds.current?.root === mindmapRoot) markmap.setFoldedIds(lastFolds.current.ids, { animate: false });
            markmapInstance.current = markmap;
            resizeObserver?.observe(svgElement);
        } catch (err) {
            setError(t("components.mindmap.errors.transformationError"));
            console.error("Mindmap creation error:", err);
        }

        return () => {
            resizeObserver?.disconnect();
            const markmap = markmapInstance.current;
            if (!markmap) return;
            lastFolds.current = { root: mindmapRoot, ids: markmap.foldedIds };
            markmap.destroy();
            markmapInstance.current = null;
        };
    }, [svgElement, mindmapRoot, isLight, t]);

    // toggle source view
    const toggleSourceView = useCallback(() => {
        setIsSourceView(!isSourceView);
    }, [isSourceView]);

    const rescale = useCallback(() => {
        markmapInstance.current?.fit();
    }, []);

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
                    aria-label={isSourceView ? t("components.mindmap.mindmap") : t("components.mindmap.source")}
                    icon={<ContentView20Regular />}
                    onClick={() => toggleSourceView()}
                />
            </Tooltip>

            {!isSourceView && (
                <Tooltip content={t("components.mindmap.reset")} relationship="description" positioning="above">
                    <Button appearance="subtle" aria-label={t("components.mindmap.reset")} icon={<ScaleFill20Regular />} onClick={() => rescale()} />
                </Tooltip>
            )}

            {!isSourceView && (
                <Tooltip content={t("components.mindmap.fullscreen")} relationship="description" positioning="above">
                    <Button
                        appearance="subtle"
                        aria-label={t("components.mindmap.fullscreen")}
                        icon={<ArrowExpand20Regular />}
                        onClick={() => setIsFullscreen(true)}
                        {...restoreFocusTarget}
                    />
                </Tooltip>
            )}

            {!isSourceView && (
                <Tooltip content={t("components.mindmap.download")} relationship="description" positioning="above">
                    <Button
                        appearance="subtle"
                        aria-label={t("components.mindmap.download")}
                        icon={<ArrowDownload20Regular />}
                        onClick={() => download()}
                        disabled={!mindmapRoot}
                    />
                </Tooltip>
            )}
        </>
    );

    const mindmap = <svg id="markmap" className={styles.svgMark} ref={setSvgElement} role="img" aria-label={t("components.mindmap.mindmap")} />;

    // Fragment content based on view mode with loading and error states
    const fragmentContent = (
        <>
            {error && (
                <MessageBar intent="error" className={styles.errorMessage}>
                    {error}
                </MessageBar>
            )}

            {!isSourceView ? (
                <div className={styles.svgContainer}>{isFullscreen ? <div className={styles.svgMark} /> : mindmap}</div>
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
        <div className={styles.container}>
            <div className={styles.actions}>{fragmentActions}</div>
            {fragmentContent}
            <Dialog open={isFullscreen} onOpenChange={(_event, data) => setIsFullscreen(data.open)} surfaceMotion={null}>
                <DialogSurface className={dialogStyles.surface} aria-label={t("components.mindmap.mindmap")}>
                    <div className={styles.fullscreen}>
                        <Button
                            appearance="subtle"
                            className={styles.fullscreenExit}
                            icon={<Dismiss24Regular />}
                            aria-label={t("components.mindmap.exitFullscreen")}
                            onClick={() => setIsFullscreen(false)}
                            size="large"
                        />
                        {mindmap}
                    </div>
                </DialogSurface>
            </Dialog>
        </div>
    );
};
