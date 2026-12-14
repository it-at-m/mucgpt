import { useEffect, useState } from "react";
import {
    Body2,
    Dialog,
    DialogActions,
    DialogBody,
    DialogContent,
    DialogSurface,
    DialogTitle,
    Field,
    MessageBar,
    MessageBarBody,
    Textarea
} from "@fluentui/react-components";
import { useTranslation } from "react-i18next";

import type { AssistantState } from "../../api/models";
import { Button } from "../../ui/Button";
import styles from "./AdminAssistantStateDialog.module.css";

export type AdminAssistantStateTarget = Extract<AssistantState, "active" | "inactive">;

export interface AdminAssistantStateDialogProps {
    open: boolean;
    /** Assistant whose lifecycle state changes; changing it resets the entered reason. */
    assistantId: string;
    assistantName: string;
    targetState: AdminAssistantStateTarget;
    isSaving?: boolean;
    /** Request error rendered inside the dialog so the entered reason is kept. */
    error?: string | null;
    onClose: () => void;
    onConfirm: (reason: string) => void;
}

/**
 * Collects the mandatory decision note for an administrative lifecycle change.
 *
 * A status change appends an immutable assistant version, so the note is part of the
 * admin-only audit trail and must not be submitted blank.
 */
export const AdminAssistantStateDialog = ({
    open,
    assistantId,
    assistantName,
    targetState,
    isSaving = false,
    error,
    onClose,
    onConfirm
}: AdminAssistantStateDialogProps) => {
    const { t } = useTranslation();
    const [reason, setReason] = useState("");
    const [showValidation, setShowValidation] = useState(false);

    useEffect(() => {
        setReason("");
        setShowValidation(false);
    }, [assistantId, targetState, open]);

    const isDeactivation = targetState === "inactive";
    const trimmedReason = reason.trim();
    const isReasonMissing = trimmedReason.length === 0;

    const submit = () => {
        if (isReasonMissing) {
            setShowValidation(true);
            return;
        }
        onConfirm(trimmedReason);
    };

    return (
        <Dialog open={open} onOpenChange={(_event, data) => !data.open && onClose()}>
            <DialogSurface className={styles.surface}>
                <DialogBody>
                    <DialogTitle>{isDeactivation ? t("admin.assistants.deactivate_title") : t("admin.assistants.reactivate_title")}</DialogTitle>
                    <DialogContent className={styles.content}>
                        <Body2>
                            {isDeactivation
                                ? t("admin.assistants.deactivate_message", { name: assistantName })
                                : t("admin.assistants.reactivate_message", { name: assistantName })}
                        </Body2>
                        <Field
                            label={t("admin.assistants.state_reason_label")}
                            hint={t("admin.assistants.state_reason_hint")}
                            validationMessage={showValidation && isReasonMissing ? t("admin.assistants.state_reason_required") : undefined}
                            required
                        >
                            <Textarea
                                value={reason}
                                required
                                maxLength={2000}
                                onChange={(_event, data) => {
                                    setReason(data.value);
                                    if (data.value.trim()) setShowValidation(false);
                                }}
                            />
                        </Field>
                        {error && (
                            <MessageBar intent="error">
                                <MessageBarBody>{error}</MessageBarBody>
                            </MessageBar>
                        )}
                    </DialogContent>
                    <DialogActions>
                        <Button appearance="secondary" onClick={onClose} disabled={isSaving}>
                            {t("common.cancel")}
                        </Button>
                        <Button
                            appearance={isDeactivation ? "secondary" : "primary"}
                            tone={isDeactivation ? "danger" : undefined}
                            onClick={submit}
                            disabled={isSaving}
                        >
                            {isSaving ? t("common.loading") : isDeactivation ? t("admin.assistants.deactivate") : t("admin.assistants.reactivate")}
                        </Button>
                    </DialogActions>
                </DialogBody>
            </DialogSurface>
        </Dialog>
    );
};
