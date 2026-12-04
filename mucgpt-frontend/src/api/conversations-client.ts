import { API_BASE } from "./core-client";
import type { ChatResponse } from "./models";
import { ApiError, deleteConfig, getConfig, handleApiRequest, handleRedirect, patchConfig, putConfig } from "./fetch-utils";

export interface ConversationMetadata {
    conversation_id: string;
    assistant_id: string | null;
    title: string;
    created_at: string;
    updated_at: string;
    document_ids?: string[];
    document_names?: Record<string, string>;
    approved_images?: string[];
    rejected_images?: string[];
    favorite?: boolean;
}

export interface ConversationMessage {
    role: "system" | "user" | "assistant";
    content: string;
    usage?: Pick<
        ChatResponse,
        | "context_tokens"
        | "user_tokens"
        | "tokens"
        | "usage_cost"
        | "usage_model"
        | "usage_max_input_tokens"
        | "usage_context_warning_threshold_percent"
        | "usage_context_critical_threshold_percent"
    > | null;
    activity_steps?: {
        tool_call_id: string;
        tool_name: string;
        status: "done" | "error";
        description?: string | null;
        detail?: string | null;
    }[];
}

/** Fetch live conversation metadata for the authenticated user without downloading transcripts. */
export function listConversationsApi(): Promise<ConversationMetadata[]> {
    return handleApiRequest(() => fetch(API_BASE + "v1/conversations", { ...getConfig(), cache: "no-store" }), "Failed to load conversation history");
}

/** Fetch an authorized server transcript; HTTP and network failures propagate to the cache policy. */
export async function getConversationMessagesApi(conversationId: string): Promise<ConversationMessage[]> {
    const response = await fetch(API_BASE + "v1/conversations/" + encodeURIComponent(conversationId) + "/messages", getConfig());
    handleRedirect(response);
    if (!response.ok) {
        throw new ApiError("Failed to load conversation messages", response.status);
    }
    return response.json();
}

/** Persist a manual title and return the normalized server value. */
export function renameConversationApi(conversationId: string, title: string): Promise<{ title: string }> {
    return handleApiRequest(
        () => fetch(API_BASE + "v1/conversations/" + encodeURIComponent(conversationId), patchConfig({ title })),
        "Failed to rename conversation"
    );
}

/** Persist a conversation's favorite state on the server. */
export async function putConversationFavoriteApi(conversationId: string, favorite: boolean): Promise<void> {
    const response = await fetch(API_BASE + "v1/conversations/" + encodeURIComponent(conversationId) + "/favorite", putConfig({ favorite }));
    handleRedirect(response);
    if (!response.ok) {
        throw new ApiError("Failed to update conversation favorite", response.status);
    }
}

/** Re-bind a persisted conversation to another assistant. Never creates or revives conversations. */
export async function rebindConversationAssistantApi(conversationId: string, assistantId: string): Promise<void> {
    const response = await fetch(
        API_BASE + "v1/conversations/" + encodeURIComponent(conversationId) + "/assistant",
        patchConfig({ assistant_id: assistantId })
    );
    handleRedirect(response);
    if (!response.ok && response.status !== 404) {
        throw new ApiError("Failed to re-bind conversation to assistant", response.status);
    }
}

/** Deletes server state; success and 404 complete deletion, while other failures propagate for retry. */
export async function deleteConversationApi(conversationId: string): Promise<void> {
    const response = await fetch(API_BASE + "v1/conversations/" + encodeURIComponent(conversationId), deleteConfig());
    handleRedirect(response);
    if (!response.ok && response.status !== 404) {
        throw new ApiError("Failed to delete conversation", response.status);
    }
}

const pendingApprovedImageSaves = new Map<string, Promise<void>>();

/** Persist the conversation's image decision lists (approved + rejected URLs). */
export async function putApprovedImagesApi(conversationId: string, approvedImages: string[], rejectedImages: string[]): Promise<void> {
    // The backend replaces both lists wholesale, so concurrent PUTs of
    // different snapshots could commit out of order and lose a decision;
    // serialize the saves per conversation.
    const queued = (pendingApprovedImageSaves.get(conversationId) ?? Promise.resolve()).then(() =>
        putApprovedImagesOnce(conversationId, approvedImages, rejectedImages)
    );
    pendingApprovedImageSaves.set(conversationId, queued);
    try {
        await queued;
    } finally {
        if (pendingApprovedImageSaves.get(conversationId) === queued) pendingApprovedImageSaves.delete(conversationId);
    }
}

const putApprovedImagesOnce = async (conversationId: string, approvedImages: string[], rejectedImages: string[]): Promise<void> => {
    const response = await fetch(
        API_BASE + "v1/conversations/" + encodeURIComponent(conversationId) + "/approved-images",
        putConfig({ approved_images: approvedImages, rejected_images: rejectedImages })
    );
    handleRedirect(response);
    // A 404 means the conversation row does not exist yet; the caller retries
    // once the chat request has created it.
    if (!response.ok) {
        throw new ApiError("Failed to save image approvals", response.status);
    }
};
