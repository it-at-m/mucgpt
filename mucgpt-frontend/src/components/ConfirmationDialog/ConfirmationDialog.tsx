import { Dialog, DialogSurface, DialogTitle, DialogBody, DialogContent, DialogActions } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import { useCallback, useEffect, useRef, useId, type RefObject } from "react";

import { Button } from "../../ui/Button";
import backdropStyles from "../../ui/dialogBackdrop.module.css";
import styles from "./ConfirmationDialog.module.css";

interface ConfirmationDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onConfirm: () => void | Promise<void>;
    /** Called when the dialog is dismissed without confirming (cancel button or Escape). */
    onCancel?: () => void;
    title: string;
    message: string;
    confirmLabel: string;
    /** Defaults to `common.cancel`. */
    cancelLabel?: string;
    /** "danger" marks an irreversible action: destructive styling and alert semantics. */
    tone?: "default" | "danger";
    /** Disable the confirm button (e.g. while an action is in flight). */
    confirmDisabled?: boolean;
    /** Supply the trigger when it can lose focus before the dialog mounts. */
    returnFocusRef?: RefObject<HTMLElement | null>;
    /** Focus this element if the trigger is gone. Defaults to the main content. */
    fallbackFocusRef?: RefObject<HTMLElement | null>;
    /** Optional third action rendered between cancel and confirm. */
    secondaryAction?: {
        label: string;
        onClick: () => void | Promise<void>;
        /** "danger" styles the action as destructive; alert semantics still follow `tone`. */
        tone?: "default" | "danger";
    };
}

interface DialogFocus {
    surface: HTMLElement;
    trigger: HTMLElement | null;
}

export const ConfirmationDialog = ({
    open,
    onOpenChange,
    onConfirm,
    onCancel,
    title,
    message,
    confirmLabel,
    cancelLabel,
    tone = "default",
    confirmDisabled,
    returnFocusRef,
    fallbackFocusRef,
    secondaryAction
}: ConfirmationDialogProps) => {
    const { t } = useTranslation();
    const descriptionId = useId();
    const dialogFocus = useRef<DialogFocus | null>(null);
    const surfacesWithPendingAction = useRef(new WeakSet<HTMLElement>());
    const isDanger = tone === "danger";
    const confirmButtonRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        // Fluent focuses the first focusable element in its own effect; ours runs after it as the parent.
        if (open) confirmButtonRef.current?.focus();
    }, [open]);

    const restoreFocus = useCallback(
        ({ surface, trigger }: DialogFocus) => {
            const doc = surface.ownerDocument;
            // The portal and Fluent's focus trap must be gone before focusing the page again.
            doc.defaultView?.requestAnimationFrame(() => {
                if (surface.isConnected || doc.activeElement !== doc.body) return;

                const targets = [trigger, fallbackFocusRef?.current, doc.querySelector<HTMLElement>("main")];
                for (const target of targets) {
                    if (!target?.isConnected || target.closest("[inert], [hidden]")) continue;
                    target.focus({ preventScroll: target === trigger });
                    if (doc.activeElement === target) break;
                }
            });
        },
        [fallbackFocusRef]
    );

    const setSurface = useCallback(
        (surface: HTMLDivElement | null) => {
            if (surface) {
                const doc = surface.ownerDocument;
                const active = doc.activeElement;
                dialogFocus.current = {
                    surface,
                    trigger: returnFocusRef?.current ?? (active instanceof HTMLElement && active !== doc.body && !surface.contains(active) ? active : null)
                };
            } else if (dialogFocus.current) {
                // A running action decides where focus goes, so it restores focus once it settles.
                if (!surfacesWithPendingAction.current.has(dialogFocus.current.surface)) restoreFocus(dialogFocus.current);
                dialogFocus.current = null;
            }
        },
        [restoreFocus, returnFocusRef]
    );

    const closeAndRun = useCallback(
        async (action: () => void | Promise<void>) => {
            const focus = dialogFocus.current;
            if (focus) surfacesWithPendingAction.current.add(focus.surface);
            onOpenChange(false);
            try {
                await action();
            } finally {
                if (focus) surfacesWithPendingAction.current.delete(focus.surface);
                // Otherwise the surface is still animating out and restores focus when it detaches.
                if (focus && !focus.surface.isConnected) restoreFocus(focus);
            }
        },
        [onOpenChange, restoreFocus]
    );

    const handleCancel = useCallback(() => {
        onCancel?.();
        onOpenChange(false);
    }, [onCancel, onOpenChange]);

    return (
        <Dialog
            open={open}
            modalType={isDanger ? "alert" : "modal"}
            onOpenChange={(_event, data) => {
                if (!data.open) onCancel?.();
                onOpenChange(data.open);
            }}
        >
            <DialogSurface ref={setSurface} aria-describedby={descriptionId} backdrop={{ className: backdropStyles.blurred }}>
                <DialogBody>
                    <DialogTitle className={styles.title}>{title}</DialogTitle>
                    <DialogContent id={descriptionId}>{message}</DialogContent>
                    <DialogActions fluid>
                        <Button appearance="secondary" onClick={handleCancel}>
                            {cancelLabel ?? t("common.cancel")}
                        </Button>
                        {secondaryAction && (
                            <Button
                                appearance="secondary"
                                tone={secondaryAction.tone === "danger" ? "danger" : undefined}
                                onClick={() => {
                                    if (open) void closeAndRun(secondaryAction.onClick);
                                }}
                            >
                                {secondaryAction.label}
                            </Button>
                        )}
                        <Button
                            ref={confirmButtonRef}
                            appearance="primary"
                            tone={isDanger ? "danger" : undefined}
                            disabled={confirmDisabled}
                            onClick={() => {
                                // The surface stays interactive during its exit animation; a dismissed dialog must not confirm.
                                if (open && !confirmDisabled) void closeAndRun(onConfirm);
                            }}
                        >
                            {confirmLabel}
                        </Button>
                    </DialogActions>
                </DialogBody>
            </DialogSurface>
        </Dialog>
    );
};
