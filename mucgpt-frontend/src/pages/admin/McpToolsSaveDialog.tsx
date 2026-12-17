import {
    Body1Strong,
    Dialog,
    DialogActions,
    DialogBody,
    DialogContent,
    DialogSurface,
    DialogTitle,
    MessageBar,
    MessageBarBody
} from "@fluentui/react-components";
import { useTranslation } from "react-i18next";

import { Button } from "../../ui/Button";
import styles from "./McpTools.module.css";

interface McpToolsSaveDialogProps {
    open: boolean;
    added: string[];
    removed: string[];
    sourceId: string;
    /** The server has no saved list yet, so saving starts blocking tools added to it later. */
    isFirstSave: boolean;
    onClose: () => void;
    onConfirm: () => void;
}

/** Lists the pending allowlist changes of one MCP server before they take effect for all users. */
export const McpToolsSaveDialog = ({ open, added, removed, sourceId, isFirstSave, onClose, onConfirm }: McpToolsSaveDialogProps) => {
    const { t } = useTranslation();

    const nameList = (label: string, names: string[]) =>
        names.length > 0 && (
            <section>
                <Body1Strong as="h3">{label}</Body1Strong>
                <ul className={styles.dialogList} aria-label={label}>
                    {names.map(name => (
                        <li key={name}>{name}</li>
                    ))}
                </ul>
            </section>
        );

    return (
        <Dialog open={open} onOpenChange={(_event, data) => !data.open && onClose()}>
            <DialogSurface>
                <DialogBody>
                    <DialogTitle>{t("admin.mcp_tools.confirm_title")}</DialogTitle>
                    <DialogContent className={styles.dialogContent}>
                        <Body1Strong>{t("admin.mcp_tools.source_id", { id: sourceId })}</Body1Strong>
                        {nameList(t("admin.mcp_tools.newly_allowed"), added)}
                        {nameList(t("admin.mcp_tools.no_longer_allowed"), removed)}
                        {isFirstSave && (
                            <MessageBar intent="warning" layout="multiline">
                                <MessageBarBody>{t("admin.mcp_tools.no_policy")}</MessageBarBody>
                            </MessageBar>
                        )}
                    </DialogContent>
                    <DialogActions>
                        <Button appearance="secondary" onClick={onClose}>
                            {t("common.cancel")}
                        </Button>
                        <Button appearance="primary" onClick={onConfirm}>
                            {t("components.assistant_editor.save")}
                        </Button>
                    </DialogActions>
                </DialogBody>
            </DialogSurface>
        </Dialog>
    );
};
