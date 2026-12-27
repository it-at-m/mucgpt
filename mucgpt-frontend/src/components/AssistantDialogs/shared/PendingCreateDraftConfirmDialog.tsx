import { useTranslation } from "react-i18next";
import type { RefObject } from "react";

import { ConfirmationDialog } from "../../ConfirmationDialog/ConfirmationDialog";

interface PendingCreateDraftConfirmDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Confirmed replacing the existing draft with the new prefill. */
    onOverwrite: () => void | Promise<void>;
    /** Keeps the existing draft and opens the create-assistant mask with it. */
    onOpenExistingDraft: () => void | Promise<void>;
    returnFocusRef?: RefObject<HTMLElement | null>;
    fallbackFocusRef?: RefObject<HTMLElement | null>;
    /** Optional context-specific message; defaults to the generic draft-exists message. */
    message?: string;
}

/** Warns that prefilled assistant data would replace an existing unfinished create-assistant draft. */
export const PendingCreateDraftConfirmDialog = ({
    open,
    onOpenChange,
    onOverwrite,
    onOpenExistingDraft,
    returnFocusRef,
    fallbackFocusRef,
    message
}: PendingCreateDraftConfirmDialogProps) => {
    const { t } = useTranslation();

    return (
        <ConfirmationDialog
            open={open}
            onOpenChange={onOpenChange}
            onConfirm={onOverwrite}
            returnFocusRef={returnFocusRef}
            fallbackFocusRef={fallbackFocusRef}
            title={t("components.import_assistant.draft_exists_title")}
            message={message ?? t("components.import_assistant.draft_exists_message")}
            confirmLabel={t("components.import_assistant.draft_exists_overwrite")}
            tone="danger"
            secondaryAction={{ label: t("components.import_assistant.draft_exists_open"), onClick: onOpenExistingDraft }}
        />
    );
};
