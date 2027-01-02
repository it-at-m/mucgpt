import type { Editor } from "@tiptap/core";
import type { ReactNode } from "react";
import { useState } from "react";
import { Button, makeStyles, mergeClasses, Menu, MenuItem, MenuList, MenuPopover, MenuTrigger, tokens, Tooltip } from "@fluentui/react-components";
import {
    ArrowDownload24Regular,
    ArrowRedo24Regular,
    ArrowUndo24Regular,
    Dismiss24Regular,
    Grid24Regular,
    History24Regular,
    Save24Regular,
    TableDeleteColumn24Regular,
    TableDeleteRow24Regular,
    TableDismiss24Regular,
    TableStackAbove24Regular,
    TableStackBelow24Regular,
    TableStackLeft24Regular,
    TableStackRight24Regular,
    TextBold24Regular,
    TextBulletListLtr24Regular,
    TextItalic24Regular,
    TextNumberListLtr24Regular,
    TextUnderline24Regular
} from "@fluentui/react-icons";
import { useEditorState } from "@tiptap/react";
import { useTranslation } from "react-i18next";

import { exportCanvasApi, type ExportTarget } from "../../api/core-client";
import { useGlobalToastContext } from "../GlobalToastHandler/GlobalToastContext";
import { EdelweissSpinner } from "../EdelweissSpinner";
import type { CanvasController } from "../../hooks/useCanvasController";
import { useCanvasLimits } from "./canvasLimits";
import { inlineApprovedImages, markdownForExport } from "./canvasImageExport";
import { useConfigContext } from "../../context/ConfigContext";
import { isPlaceholderChatTitle } from "../../utils/chatTitle";
import { sanitizeFilenamePart } from "../../utils/filename";
import styles from "./CanvasToolbar.module.css";

interface Props {
    editor: Editor | null;
    controller: CanvasController;
    onOpenVersions: () => void;
    disabled: boolean;
    /** Chat title used as the export file base name; falls back to "Canvas" when absent. */
    chatTitle?: string;
    /** Optional name prefix (e.g. assistant name) joined with the title part. */
    titlePrefix?: string;
}

const tooltipPositioning = "above";

const EXPORT_FILE_EXTENSIONS: Record<ExportTarget, string> = {
    pdf: "pdf",
    docx: "docx",
    xlsx: "xlsx"
};

// Griffel-styled overrides for Fluent Button rest-state atoms: Fluent injects
// its rules at runtime with equal specificity, and Griffel registers this
// file's atoms after Fluent's, so the later rule wins the cascade. Plain CSS
// module classes are injected earlier and lose that tie.
const useHeadingStyles = makeStyles({
    headingButton: {
        minWidth: "0px",
        paddingLeft: tokens.spacingHorizontalXS,
        paddingRight: tokens.spacingHorizontalXS
    }
});

// Pressed surface of the state buttons, paired with aria-pressed so state
// never relies on color alone.
const useActiveStyles = makeStyles({
    active: {
        backgroundColor: tokens.colorNeutralBackground3,
        ":hover": {
            backgroundColor: tokens.colorNeutralBackground3Hover
        }
    }
});

// The failure-reason <ul> inside a toast message: default list margins would
// spread the bullet list away from its intro sentence.
const useFailureListStyles = makeStyles({
    list: {
        marginTop: 0,
        marginBottom: 0,
        paddingLeft: tokens.spacingHorizontalL
    }
});

export const CanvasToolbar = ({ editor, controller, onOpenVersions, disabled, chatTitle, titlePrefix }: Props) => {
    const { t } = useTranslation();
    const { allowed_link_domains: allowedDomains } = useConfigContext();
    const limits = useCanvasLimits();
    const { showError, showSuccess, showWarning } = useGlobalToastContext();
    const headingStyles = useHeadingStyles();
    const activeStyles = useActiveStyles();
    const failureListStyles = useFailureListStyles();
    const activeClass = activeStyles.active;
    const [isExporting, setIsExporting] = useState<ExportTarget | null>(null);

    const exportBaseName = () => {
        const titlePart = (!chatTitle || isPlaceholderChatTitle(chatTitle, t) ? "" : sanitizeFilenamePart(chatTitle)) || "Canvas";
        const prefix = sanitizeFilenamePart(titlePrefix ?? "");
        return prefix ? `${prefix} - ${titlePart}` : titlePart;
    };

    const state = useEditorState({
        editor,
        selector: ctx =>
            ctx.editor && {
                canUndo: ctx.editor.can().undo(),
                canRedo: ctx.editor.can().redo(),
                bold: ctx.editor.isActive("bold"),
                italic: ctx.editor.isActive("italic"),
                underline: ctx.editor.isActive("underline"),
                bulletList: ctx.editor.isActive("bulletList"),
                orderedList: ctx.editor.isActive("orderedList"),
                inTable: ctx.editor.isActive("table"),
                // heading state must ride the selector: caret moves between
                // headings and paragraphs change none of the values above and
                // useEditorState's deep-equal would skip the rerender.
                // headingLevel drives all three heading buttons; levels >= 3
                // belong to the H3 button (see CanvasEditor.module.css).
                headingLevel: ctx.editor.isActive("heading") ? (ctx.editor.getAttributes("heading").level ?? null) : null
            }
    });

    const run = (build: (chain: ReturnType<Editor["chain"]>) => ReturnType<Editor["chain"]>) => () => {
        if (editor) build(editor.chain().focus()).run();
    };

    const downloadMarkdown = () => {
        const blob = new Blob([markdownForExport(controller.getMarkdown(), allowedDomains)], {
            type: "text/markdown;charset=utf-8"
        });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        const fileName = `${exportBaseName()}.md`;
        anchor.download = fileName;
        anchor.click();
        URL.revokeObjectURL(url);
        showSuccess(t("canvas.toolbar.export_started", { filename: fileName }));
    };

    // backend conversion via /v1/export; the converters consume the HTML serialization
    const downloadExport = async (target: ExportTarget) => {
        if (!editor) return;
        setIsExporting(target);
        try {
            const { html, rejectedImages, failedImages, oversizedImages } = await inlineApprovedImages(
                editor.getHTML(),
                target,
                allowedDomains,
                limits.exportImageMaxBytes
            );
            const { blob, imageFailures } = await exportCanvasApi(html, target);
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement("a");
            anchor.href = url;
            const fileName = `${exportBaseName()}.${EXPORT_FILE_EXTENSIONS[target]}`;
            anchor.download = fileName;
            anchor.click();
            URL.revokeObjectURL(url);
            // Backend counts plus frontend-only failures; the sets are
            // disjoint because frontend-degraded images degrade before
            // submission and stay invisible to the backend.
            const failureCounts: Array<[string, number]> = [
                ["forbidden", imageFailures.forbidden + [...new Set(rejectedImages)].length],
                ["unsupported", imageFailures.unsupported],
                ["too_large", imageFailures.tooLarge + [...new Set(oversizedImages)].length],
                ["error", imageFailures.error],
                ["load_failed", [...new Set(failedImages)].length]
            ];
            const counted = failureCounts.filter(([, count]) => count > 0);
            if (counted.length > 0) {
                const message: ReactNode = (
                    <>
                        <div>{t("canvas.toolbar.export_images_failed_intro")}</div>
                        <ul className={failureListStyles.list}>
                            {counted.map(([reason, count]) => (
                                <li key={reason}>{t(`canvas.toolbar.export_images_failure_${reason}`, { count })}</li>
                            ))}
                        </ul>
                    </>
                );
                showWarning(t("canvas.toolbar.export_images_failed_title", { filename: fileName }), message);
            } else {
                showSuccess(t("canvas.toolbar.export_started", { filename: fileName }));
            }
        } catch (error) {
            console.error(`Canvas export to ${target} failed:`, error);
            showError(t("canvas.toolbar.export_failed"), t("canvas.toolbar.export_failed_message", { target: target.toUpperCase() }));
        } finally {
            setIsExporting(null);
        }
    };

    const canUndo = !disabled && (state?.canUndo ?? false);
    const canRedo = !disabled && (state?.canRedo ?? false);
    const headingLevel = state?.headingLevel ?? null;
    const deepHeading = (headingLevel ?? 0) >= 3;

    return (
        <div className={styles.toolbar} role="toolbar" aria-label={t("canvas.toolbar.label")}>
            <Tooltip content={t("canvas.toolbar.undo")} relationship="label" positioning={tooltipPositioning}>
                <Button
                    appearance="subtle"
                    size="small"
                    icon={<ArrowUndo24Regular />}
                    disabled={!canUndo}
                    onClick={run(chain => chain.undo())}
                    aria-label={t("canvas.toolbar.undo")}
                />
            </Tooltip>
            <Tooltip content={t("canvas.toolbar.redo")} relationship="label" positioning={tooltipPositioning}>
                <Button
                    appearance="subtle"
                    size="small"
                    icon={<ArrowRedo24Regular />}
                    disabled={!canRedo}
                    onClick={run(chain => chain.redo())}
                    aria-label={t("canvas.toolbar.redo")}
                />
            </Tooltip>

            <div className={styles.divider} />

            <Tooltip content={t("canvas.toolbar.bold")} relationship="label" positioning={tooltipPositioning}>
                <Button
                    appearance="subtle"
                    size="small"
                    icon={<TextBold24Regular />}
                    disabled={disabled}
                    className={state?.bold && !disabled ? activeClass : undefined}
                    onClick={run(chain => chain.toggleBold())}
                    aria-label={t("canvas.toolbar.bold")}
                    aria-pressed={state?.bold}
                />
            </Tooltip>
            <Tooltip content={t("canvas.toolbar.italic")} relationship="label" positioning={tooltipPositioning}>
                <Button
                    appearance="subtle"
                    size="small"
                    icon={<TextItalic24Regular />}
                    disabled={disabled}
                    className={state?.italic && !disabled ? activeClass : undefined}
                    onClick={run(chain => chain.toggleItalic())}
                    aria-label={t("canvas.toolbar.italic")}
                    aria-pressed={state?.italic}
                />
            </Tooltip>
            <Tooltip content={t("canvas.toolbar.underline")} relationship="label" positioning={tooltipPositioning}>
                <Button
                    appearance="subtle"
                    size="small"
                    icon={<TextUnderline24Regular />}
                    disabled={disabled}
                    className={state?.underline && !disabled ? activeClass : undefined}
                    onClick={run(chain => chain.toggleUnderline())}
                    aria-label={t("canvas.toolbar.underline")}
                    aria-pressed={state?.underline}
                />
            </Tooltip>

            <div className={styles.divider} />

            {(["1", "2", "3"] as const).map(level => {
                const active = level === "1" ? headingLevel === 1 : level === "2" ? headingLevel === 2 : deepHeading;
                return (
                    <Button
                        key={level}
                        appearance="subtle"
                        size="small"
                        disabled={disabled}
                        className={mergeClasses(headingStyles.headingButton, active && !disabled && activeClass)}
                        onClick={run(chain =>
                            level === "3" && deepHeading ? chain.setParagraph() : chain.toggleHeading({ level: Number(level) as 1 | 2 | 3 })
                        )}
                        aria-label={t(`canvas.toolbar.heading_${level}`)}
                        aria-pressed={active}
                    >
                        H{level}
                    </Button>
                );
            })}

            <div className={styles.divider} />

            <Tooltip content={t("canvas.toolbar.bullet_list")} relationship="label" positioning={tooltipPositioning}>
                <Button
                    appearance="subtle"
                    size="small"
                    icon={<TextBulletListLtr24Regular />}
                    disabled={disabled}
                    className={state?.bulletList && !disabled ? activeClass : undefined}
                    onClick={run(chain => chain.toggleBulletList())}
                    aria-label={t("canvas.toolbar.bullet_list")}
                    aria-pressed={state?.bulletList}
                />
            </Tooltip>
            <Tooltip content={t("canvas.toolbar.ordered_list")} relationship="label" positioning={tooltipPositioning}>
                <Button
                    appearance="subtle"
                    size="small"
                    icon={<TextNumberListLtr24Regular />}
                    disabled={disabled}
                    className={state?.orderedList && !disabled ? activeClass : undefined}
                    onClick={run(chain => chain.toggleOrderedList())}
                    aria-label={t("canvas.toolbar.ordered_list")}
                    aria-pressed={state?.orderedList}
                />
            </Tooltip>
            <Tooltip content={t("canvas.toolbar.insert_table")} relationship="label" positioning={tooltipPositioning}>
                <Button
                    appearance="subtle"
                    size="small"
                    icon={<Grid24Regular />}
                    disabled={disabled}
                    onClick={run(chain => chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }))}
                    aria-label={t("canvas.toolbar.insert_table")}
                />
            </Tooltip>

            {state?.inTable && (
                <>
                    <div className={styles.divider} />
                    <Tooltip content={t("canvas.toolbar.table_add_row_above")} relationship="label" positioning={tooltipPositioning}>
                        <Button
                            appearance="subtle"
                            size="small"
                            icon={<TableStackAbove24Regular />}
                            disabled={disabled}
                            onClick={run(chain => chain.addRowBefore())}
                            aria-label={t("canvas.toolbar.table_add_row_above")}
                        />
                    </Tooltip>
                    <Tooltip content={t("canvas.toolbar.table_add_row_below")} relationship="label" positioning={tooltipPositioning}>
                        <Button
                            appearance="subtle"
                            size="small"
                            icon={<TableStackBelow24Regular />}
                            disabled={disabled}
                            onClick={run(chain => chain.addRowAfter())}
                            aria-label={t("canvas.toolbar.table_add_row_below")}
                        />
                    </Tooltip>
                    <Tooltip content={t("canvas.toolbar.table_add_column_before")} relationship="label" positioning={tooltipPositioning}>
                        <Button
                            appearance="subtle"
                            size="small"
                            icon={<TableStackLeft24Regular />}
                            disabled={disabled}
                            onClick={run(chain => chain.addColumnBefore())}
                            aria-label={t("canvas.toolbar.table_add_column_before")}
                        />
                    </Tooltip>
                    <Tooltip content={t("canvas.toolbar.table_add_column_after")} relationship="label" positioning={tooltipPositioning}>
                        <Button
                            appearance="subtle"
                            size="small"
                            icon={<TableStackRight24Regular />}
                            disabled={disabled}
                            onClick={run(chain => chain.addColumnAfter())}
                            aria-label={t("canvas.toolbar.table_add_column_after")}
                        />
                    </Tooltip>
                    <Tooltip content={t("canvas.toolbar.table_delete_row")} relationship="label" positioning={tooltipPositioning}>
                        <Button
                            appearance="subtle"
                            size="small"
                            icon={<TableDeleteRow24Regular />}
                            disabled={disabled}
                            onClick={run(chain => chain.deleteRow())}
                            aria-label={t("canvas.toolbar.table_delete_row")}
                        />
                    </Tooltip>
                    <Tooltip content={t("canvas.toolbar.table_delete_column")} relationship="label" positioning={tooltipPositioning}>
                        <Button
                            appearance="subtle"
                            size="small"
                            icon={<TableDeleteColumn24Regular />}
                            disabled={disabled}
                            onClick={run(chain => chain.deleteColumn())}
                            aria-label={t("canvas.toolbar.table_delete_column")}
                        />
                    </Tooltip>
                    <Tooltip content={t("canvas.toolbar.table_delete_table")} relationship="label" positioning={tooltipPositioning}>
                        <Button
                            appearance="subtle"
                            size="small"
                            icon={<TableDismiss24Regular />}
                            disabled={disabled}
                            onClick={run(chain => chain.deleteTable())}
                            aria-label={t("canvas.toolbar.table_delete_table")}
                        />
                    </Tooltip>
                </>
            )}

            <div className={styles.divider} />

            <Tooltip content={t("canvas.toolbar.save_version")} relationship="label" positioning={tooltipPositioning}>
                <Button
                    appearance="subtle"
                    size="small"
                    icon={<Save24Regular />}
                    disabled={disabled}
                    onClick={() => controller.snapshot("manual")}
                    aria-label={t("canvas.toolbar.save_version")}
                />
            </Tooltip>
            <Button appearance="subtle" size="small" icon={<History24Regular />} onClick={onOpenVersions} aria-label={t("canvas.versions.title")}>
                {t("canvas.versions.title")}
            </Button>

            <Menu>
                <MenuTrigger disableButtonEnhancement>
                    <Button
                        appearance="subtle"
                        size="small"
                        icon={isExporting !== null ? <EdelweissSpinner size="tiny" /> : <ArrowDownload24Regular />}
                        aria-label={t("canvas.toolbar.export")}
                    >
                        {t("canvas.toolbar.export")}
                    </Button>
                </MenuTrigger>
                <MenuPopover>
                    <MenuList>
                        <MenuItem icon={<ArrowDownload24Regular />} onClick={downloadMarkdown}>
                            {t("canvas.toolbar.export_md")}
                        </MenuItem>
                        <MenuItem icon={<ArrowDownload24Regular />} disabled={isExporting !== null} onClick={() => void downloadExport("pdf")}>
                            {t("canvas.toolbar.export_pdf")}
                        </MenuItem>
                        <MenuItem icon={<ArrowDownload24Regular />} disabled={isExporting !== null} onClick={() => void downloadExport("docx")}>
                            {t("canvas.toolbar.export_word")}
                        </MenuItem>
                        <MenuItem icon={<ArrowDownload24Regular />} disabled={isExporting !== null} onClick={() => void downloadExport("xlsx")}>
                            {t("canvas.toolbar.export_excel")}
                        </MenuItem>
                    </MenuList>
                </MenuPopover>
            </Menu>

            <div className={styles.spacer} />

            <Tooltip content={t("canvas.toolbar.close")} relationship="label" positioning={tooltipPositioning}>
                <Button
                    appearance="subtle"
                    size="small"
                    icon={<Dismiss24Regular />}
                    onClick={() => controller.setIsOpen(false)}
                    aria-label={t("canvas.toolbar.close")}
                />
            </Tooltip>
        </div>
    );
};
