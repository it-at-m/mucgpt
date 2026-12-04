import { getCommunityAssistantApi } from "../api/assistant-client";
import { ApiError } from "../api/fetch-utils";
import { AssistantResponse, CommunityAssistantSnapshot } from "../api/models";
import { CommunityAssistantStorageService } from "../service/communityassistantstorage";
import { isCompleteCommunityAssistantSnapshot, resolveDeletedCommunityAssistantSnapshot } from "./community-assistant-snapshots";

export type ResolvedAssistantData = AssistantResponse | CommunityAssistantSnapshot;

export const isAssistantResponse = (data: ResolvedAssistantData): data is AssistantResponse =>
    "latest_version" in data && data.latest_version != null && typeof data.latest_version.name === "string";

/**
 * Loads an assistant from the backend and falls back to a cached snapshot when the
 * assistant is gone (404). Used to open assistant details and to build exports.
 */
export const resolveAssistantData = async (
    assistantId: string,
    communityAssistantStorageService: CommunityAssistantStorageService,
    fallbackData?: ResolvedAssistantData
): Promise<ResolvedAssistantData> => {
    try {
        return await getCommunityAssistantApi(assistantId);
    } catch (responseError) {
        const fallbackSnapshot = fallbackData && !isAssistantResponse(fallbackData) ? fallbackData : undefined;
        const deletedSnapshot = await resolveDeletedCommunityAssistantSnapshot(responseError, assistantId, communityAssistantStorageService, fallbackSnapshot);

        if (deletedSnapshot) {
            return deletedSnapshot;
        }

        if (!(responseError instanceof ApiError) || responseError.status !== 404) {
            throw responseError;
        }

        if (fallbackData && isAssistantResponse(fallbackData)) {
            return fallbackData;
        }

        if (isCompleteCommunityAssistantSnapshot(fallbackSnapshot) && fallbackSnapshot.id === assistantId) {
            return fallbackSnapshot;
        }

        const cachedSnapshot = await communityAssistantStorageService.getAssistantConfig(assistantId);

        if (isCompleteCommunityAssistantSnapshot(cachedSnapshot) && cachedSnapshot.id === assistantId) {
            return cachedSnapshot;
        }

        throw responseError;
    }
};
