import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { getAllCommunityAssistantsApi } from "../api/assistant-client";
import { getPrimaryOwnerDetails } from "../components/OwnerMetadataLink/OwnerMetadataLink";
import type { PickerAssistant } from "./useAssistantPickerData";

export interface RecommendedAssistants {
    status: "loading" | "ready" | "error";
    assistants: PickerAssistant[];
}

/** Loads the most subscribed community assistants, featured ones first. */
export const useRecommendedAssistants = (limit: number): RecommendedAssistants => {
    const { t } = useTranslation();
    const [data, setData] = useState<RecommendedAssistants>({ status: "loading", assistants: [] });

    useEffect(() => {
        let mounted = true;
        getAllCommunityAssistantsApi({
            limit,
            sort_by: "subscriptions",
            sort_order: "desc",
            priority_admin_tags: ["featured"]
        })
            .catch(() => getAllCommunityAssistantsApi().then(allCommunity => allCommunity.slice(0, limit)))
            .then(community => {
                if (!mounted) {
                    return;
                }
                setData({
                    status: "ready",
                    assistants: community.map(a => ({
                        id: a.id,
                        title: a.latest_version.name,
                        description: a.latest_version.description || "",
                        source: "community",
                        lastUsed: 0,
                        linkTo: `/communityassistant/${a.id}`,
                        metadataOwner: getPrimaryOwnerDetails(a),
                        metadataFallbackLabel: t("components.community_assistants.filter_all", "Community"),
                        rawData: a,
                        subscriberCount: a.subscriptions_count || 0
                    }))
                });
            })
            .catch(error => {
                console.error("Failed to load recommended assistants", error);
                if (mounted) {
                    setData({ status: "error", assistants: [] });
                }
            });

        return () => {
            mounted = false;
        };
    }, [limit]);

    return data;
};
