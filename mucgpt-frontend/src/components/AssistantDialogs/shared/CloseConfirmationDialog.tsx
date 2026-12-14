import { Dialog, DialogSurface, DialogTitle, DialogBody, DialogContent, DialogActions, Button } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import { useCallback, useRef, useEffect } from "react";
import styles from "./CloseConfirmationDialog.module.css";

interface CloseConfirmationDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onConfirmClose: () => void;
    /** Called when the dialog is dismissed without confirming (cancel button, Escape or backdrop). */
    onCancel?: () => void;
    /** Override the dialog title. Defaults to the "close dialog" i18n string. */
    title?: string;
    /** Override the dialog body text. Defaults to the "close dialog" i18n string. */
    message?: string;
    /** Override the confirm button label. Defaults to `common.close`. */
    confirmLabel?: string;
    /** Override the cancel button label. Defaults to `common.cancel`. */
    cancelLabel?: string;
    /** Button focused when the dialog opens. Use "cancel" when confirming discards work. */
    initialFocus?: "confirm" | "cancel";
    /** Disable the confirm button (e.g. while an action is in flight). */
    confirmDisabled?: boolean;
    /** Render the confirm action with destructive styling. */
    confirmIntent?: "default" | "danger";
    /** Optional third action rendered between cancel and confirm. */
    secondaryAction?: {
        label: string;
        onClick: () => void;
    };
}

export const CloseConfirmationDialog = ({
    open,
    onOpenChange,
    onConfirmClose,
    onCancel,
    title,
    message,
    confirmLabel,
    cancelLabel,
    initialFocus = "confirm",
    confirmDisabled,
    confirmIntent = "default",
    secondaryAction
}: CloseConfirmationDialogProps) => {
    const { t } = useTranslation();

    const handleCancel = useCallback(() => {
        onCancel?.();
        onOpenChange(false);
    }, [onCancel, onOpenChange]);

    const handleSecondaryAction = useCallback(() => {
        onOpenChange(false);
        secondaryAction?.onClick();
    }, [onOpenChange, secondaryAction]);

    const handleConfirm = useCallback(() => {
        if (confirmDisabled) {
            return;
        }

        onOpenChange(false);
        onConfirmClose();
    }, [confirmDisabled, onOpenChange, onConfirmClose]);

    const confirmButtonRef = useRef<HTMLButtonElement>(null);
    const cancelButtonRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (open) {
            // Kleines Timeout stellt sicher, dass das Dialog-Rendering abgeschlossen ist
            const timer = setTimeout(() => {
                (initialFocus === "cancel" ? cancelButtonRef : confirmButtonRef).current?.focus();
            }, 50);
            return () => clearTimeout(timer);
        }
    }, [open, initialFocus]);

    return (
        <Dialog
            open={open}
            onOpenChange={(_event, data) => {
                if (!data.open) onCancel?.();
                onOpenChange(data.open);
            }}
            inertTrapFocus
        >
            <DialogSurface>
                <DialogBody>
                    <DialogTitle>{title ?? t("components.assistant_editor.discard_title")}</DialogTitle>
                    <DialogContent>{message ?? t("components.assistant_editor.discard_message")}</DialogContent>
                    <DialogActions>
                        <Button ref={cancelButtonRef} appearance="secondary" onClick={handleCancel}>
                            {cancelLabel ?? t("common.cancel")}
                        </Button>
                        {secondaryAction && (
                            <Button appearance="secondary" onClick={handleSecondaryAction}>
                                {secondaryAction.label}
                            </Button>
                        )}
                        <Button
                            ref={confirmButtonRef}
                            appearance="primary"
                            onClick={handleConfirm}
                            disabled={confirmDisabled}
                            className={confirmIntent === "danger" ? styles.dangerConfirmButton : undefined}
                        >
                            {confirmLabel ?? t("common.close")}
                        </Button>
                    </DialogActions>
                </DialogBody>
            </DialogSurface>
        </Dialog>
    );
};
