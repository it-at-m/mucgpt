import type { MessageBarIntent } from "@fluentui/react-components";
import { Add20Regular, ArrowExportUp20Regular, Chat20Regular, Delete20Regular, Edit20Regular } from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";

import { Button } from "../../ui/Button";
import { Callout } from "../../ui/Callout";

export type AssistantCalloutState = "deleted" | "missing" | "unsubscribed" | "revoked_access" | "local" | "legacy" | "pending_legal_review" | "inactive";

interface AssistantStateCalloutProps {
    state: AssistantCalloutState;
    /** The details sidebar stacks its actions; the chat shows them inline above the composer. */
    context: "details" | "chat";
    onSubscribe?: () => void;
    onMigrateLocal?: (trigger: HTMLButtonElement) => void;
    onOpenChatHistory?: () => void;
    onEdit?: () => void;
    onExport?: () => void;
    onDelete?: (trigger: HTMLButtonElement) => void;
}

export const AssistantStateCallout = ({
    state,
    context,
    onSubscribe,
    onMigrateLocal,
    onOpenChatHistory,
    onEdit,
    onExport,
    onDelete
}: AssistantStateCalloutProps) => {
    const { t } = useTranslation();
    const isChat = context === "chat";

    const content: Record<AssistantCalloutState, { intent: MessageBarIntent; title: string; hint: string }> = {
        deleted: {
            intent: "error",
            title: t("components.community_assistants.deleted_state_title"),
            hint: isChat ? t("components.community_assistants.deleted_chat_warning") : t("components.community_assistants.discovery_deleted_hint")
        },
        missing: {
            intent: "error",
            title: t("components.community_assistants.missing_state_title"),
            hint: t("components.community_assistants.missing_chat_warning")
        },
        unsubscribed: {
            intent: "warning",
            title: t("components.community_assistants.unsubscribed_state_title"),
            hint: t("components.community_assistants.unsubscribed_state_hint")
        },
        revoked_access: {
            intent: "warning",
            title: t("components.community_assistants.revoked_state_title"),
            hint: t("components.community_assistants.revoked_state_hint")
        },
        local: {
            intent: "warning",
            title: t("components.community_assistants.local_state_title"),
            hint: isChat ? t("components.community_assistants.local_chat_warning") : t("components.community_assistants.discovery_local_hint")
        },
        legacy: {
            intent: "error",
            title: t("components.community_assistants.legacy_state_title"),
            hint: t("components.community_assistants.legacy_state_hint")
        },
        pending_legal_review: {
            intent: "warning",
            title: t("components.community_assistants.pending_review_title"),
            hint: t("components.community_assistants.pending_review_hint")
        },
        inactive: {
            intent: "error",
            title: t("components.community_assistants.inactive_title"),
            hint: t("components.community_assistants.inactive_hint")
        }
    };
    const { intent, title, hint } = content[state];

    const isOutdated = state === "deleted" || state === "missing" || state === "local" || state === "legacy";
    const isUnavailable = state === "pending_legal_review" || state === "inactive";
    const isRevoked = state === "revoked_access";
    const offersChatCleanup = isOutdated || isRevoked;

    const primaryActions = [
        state === "unsubscribed" && onSubscribe && (
            <Button key="subscribe" appearance="primary" icon={<Add20Regular />} onClick={onSubscribe}>
                {t("components.not_subscribed_dialog.subscribe_button")}
            </Button>
        ),
        state === "local" && onMigrateLocal && (
            <Button key="migrate" appearance="primary" icon={<ArrowExportUp20Regular />} onClick={event => onMigrateLocal(event.currentTarget)}>
                {t("components.community_assistants.local_state_publish_action")}
            </Button>
        )
    ].filter(Boolean);
    const primaryAction = primaryActions.length > 0 ? <>{primaryActions}</> : undefined;

    const secondaryActions = [
        isUnavailable && onEdit && (
            <Button key="edit" appearance="outline" icon={<Edit20Regular />} onClick={onEdit}>
                {t("common.edit")}
            </Button>
        ),
        state === "local" && onExport && (
            <Button key="export" appearance="outline" icon={<ArrowExportUp20Regular />} onClick={onExport}>
                {t("components.assistantsettingsdrawer.export")}
            </Button>
        ),
        isOutdated && onOpenChatHistory && (
            <Button key="history" appearance="outline" icon={<Chat20Regular />} onClick={onOpenChatHistory}>
                {t("components.community_assistants.deleted_state_history_action")}
            </Button>
        ),
        offersChatCleanup && onDelete && (
            <Button key="delete" appearance="outline" tone="danger" icon={<Delete20Regular />} onClick={event => onDelete(event.currentTarget)}>
                {t(state === "deleted" || state === "missing" || isRevoked ? "components.community_assistants.delete_chats_action" : "common.delete")}
            </Button>
        )
    ].filter(Boolean);

    return (
        <Callout intent={intent} title={title} primaryAction={primaryAction} secondaryActions={secondaryActions} actionsLayout={isChat ? "inline" : "stack"}>
            {hint}
        </Callout>
    );
};
