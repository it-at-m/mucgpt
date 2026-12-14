import type { TFunction } from "i18next";
import { CircleOff16Regular, Clock16Regular, Star16Regular } from "@fluentui/react-icons";
import type { AssistantCardData } from "../components/AssistantDetailsSidebar/AssistantDetailsSidebar";
import type { DiscoveryCardBadge } from "../components/DiscoveryCard";

export const getAssistantBadges = (
    assistant: Pick<AssistantCardData, "rawData" | "isLocalAssistant" | "isDeletedSnapshot">,
    t: TFunction,
    isComplianceCheckEnabled?: boolean
): DiscoveryCardBadge[] => {
    const badges: DiscoveryCardBadge[] = [];
    const adminTags = "admin_tags" in assistant.rawData ? assistant.rawData.admin_tags || [] : [];
    const assistantState =
        "latest_version" in assistant.rawData ? assistant.rawData.latest_version.state : "state" in assistant.rawData ? assistant.rawData.state : undefined;

    if (adminTags.includes("featured")) {
        badges.push({
            label: t("components.community_assistants.featured_badge", "Featured"),
            icon: <Star16Regular aria-hidden="true" />,
            tone: "brand"
        });
    }

    // A deactivated version is unavailable for use regardless of the compliance
    // feature flag, so its badge must not depend on the flag either.
    if (assistantState === "pending_legal_review") {
        badges.push({
            label: t("components.community_assistants.pending_review_badge"),
            icon: <Clock16Regular aria-hidden="true" />,
            tone: "warning"
        });
    } else if (assistantState === "inactive") {
        badges.push({
            label: t("components.community_assistants.inactive_badge"),
            icon: <CircleOff16Regular aria-hidden="true" />,
            tone: "danger"
        });
    }

    if (assistant.isLocalAssistant) {
        badges.push({
            label: t("components.community_assistants.local_badge", "Lokal"),
            tone: "warning"
        });
    }

    if (assistant.isDeletedSnapshot) {
        badges.push({
            label: t("components.community_assistants.deleted_badge", "Gelöscht"),
            tone: "danger"
        });
    }

    return badges;
};

export const isAssistantPrivate = (assistant: Pick<AssistantCardData, "rawData" | "isLocalAssistant">): boolean => {
    if (assistant.isLocalAssistant) {
        return true;
    }

    if ("is_visible" in assistant.rawData) {
        return assistant.rawData.is_visible === false;
    }

    return false;
};
