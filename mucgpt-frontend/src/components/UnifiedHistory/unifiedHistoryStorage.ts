import { AssistantStorageService } from "../../service/assistantstorage";
import { StorageService, type DBObject } from "../../service/storage";
import { ASSISTANT_STORE, CHAT_STORE } from "../../constants";
import type { Assistant, ChatResponse } from "../../api";
import { getOwnedCommunityAssistants } from "../../api/assistant-client";
import { deleteConversationApi, putConversationFavoriteApi, renameConversationApi } from "../../api/conversations-client";
import { resyncConversationHistory, syncConversationHistory } from "../../service/conversationHistory";

interface StoredChatOptions {
    system: string;
    creativity: string;
}

export type UnifiedHistoryEntryKind = "chat" | "assistant";

export interface UnifiedHistoryEntry {
    id: string;
    kind: UnifiedHistoryEntryKind;
    assistantId?: string;
    name?: string;
    favorite?: boolean;
    lastEdited: number;
}

export const getAssistantIdFromChatId = (chatId: string): string | undefined => {
    if (!chatId.startsWith(AssistantStorageService.CHAT_ID)) {
        return undefined;
    }

    const idWithoutPrefix = chatId.slice(AssistantStorageService.CHAT_ID.length);
    const separatorIndex = idWithoutPrefix.lastIndexOf("_");
    if (separatorIndex <= 0) {
        return undefined;
    }

    return idWithoutPrefix.slice(0, separatorIndex);
};

const toNormalHistoryEntry = (chat: DBObject<ChatResponse, StoredChatOptions>): UnifiedHistoryEntry | null => {
    if (!chat.id) {
        return null;
    }

    return {
        id: chat.id,
        kind: "chat",
        name: chat.name,
        favorite: chat.favorite,
        lastEdited: chat._last_edited ?? 0
    };
};

const toAssistantHistoryEntry = (chat: DBObject<ChatResponse, Assistant>): UnifiedHistoryEntry | null => {
    if (!chat.id || chat.id.startsWith(AssistantStorageService.CONFIG_ID)) {
        return null;
    }

    const assistantId = getAssistantIdFromChatId(chat.id);
    if (!assistantId) {
        return null;
    }

    return {
        id: chat.id,
        kind: "assistant",
        assistantId,
        name: chat.name,
        favorite: chat.favorite,
        lastEdited: chat._last_edited ?? 0
    };
};

export class UnifiedHistoryStorage {
    private readonly chatStorage = new StorageService<ChatResponse, StoredChatOptions>(CHAT_STORE);
    private readonly assistantStorage = new AssistantStorageService(ASSISTANT_STORE);
    private readonly assistantChatStorage = this.assistantStorage.getChatStorageService();

    async getAllHistoryEntries(): Promise<UnifiedHistoryEntry[]> {
        await syncConversationHistory().catch(error => {
            console.error("Failed to synchronize conversation history", error);
        });
        const [normalChats, assistantStoreEntries] = await Promise.all([this.chatStorage.getAll(), this.assistantChatStorage.getAll()]);

        return [
            ...(normalChats ?? []).map(toNormalHistoryEntry).filter((entry): entry is UnifiedHistoryEntry => entry !== null),
            ...(assistantStoreEntries ?? []).map(toAssistantHistoryEntry).filter((entry): entry is UnifiedHistoryEntry => entry !== null)
        ].toSorted((a, b) => Number(b.favorite) - Number(a.favorite) || b.lastEdited - a.lastEdited);
    }

    async deleteEntry(entry: UnifiedHistoryEntry): Promise<void> {
        const conversationId = entry.assistantId ? entry.id.slice(AssistantStorageService.GENERATE_BOT_CHAT_PREFIX(entry.assistantId).length) : entry.id;
        await deleteConversationApi(conversationId);
        const storage = entry.kind === "assistant" ? this.assistantChatStorage : this.chatStorage;
        const deleted = await storage.delete(entry.id);
        if (!deleted) {
            throw new Error(`Failed to delete ${entry.kind} history entry "${entry.id}"`);
        }
        // The server-side canvas (content and revision rings) rides along: the
        // conversation delete's canvas cascade removes it.
    }

    async renameEntry(entry: UnifiedHistoryEntry, name: string): Promise<void> {
        const storage = entry.kind === "assistant" ? this.assistantChatStorage : this.chatStorage;
        const cached = await storage.get(entry.id);
        const conversationId = entry.assistantId ? entry.id.slice(AssistantStorageService.GENERATE_BOT_CHAT_PREFIX(entry.assistantId).length) : entry.id;
        try {
            const result = await renameConversationApi(conversationId, name);
            name = result.title;
        } catch (error) {
            // TODO: Remove this local fallback once all browser-only chats have migrated to backend persistence.
            if (!cached || cached.backendPersisted) {
                throw error;
            }
        }
        const renamed = await storage.renameChat(entry.id, name, true);
        if (!renamed) {
            throw new Error(`Failed to rename ${entry.kind} history entry "${entry.id}"`);
        }
        // A metadata sync started before the server rename landed holds a stale
        // snapshot and would overwrite the local rename; drain it and refresh
        // the server metadata before the caller bumps the history list. A
        // failed resync must not reject the already saved rename.
        await resyncConversationHistory().catch(error => console.warn("Failed to resync conversation history after chat rename:", error));
    }

    async changeFavourite(entry: UnifiedHistoryEntry, favorite: boolean): Promise<void> {
        const storage = entry.kind === "assistant" ? this.assistantChatStorage : this.chatStorage;
        const cached = await storage.get(entry.id);
        if (cached?.backendPersisted) {
            const conversationId = entry.assistantId ? entry.id.slice(AssistantStorageService.GENERATE_BOT_CHAT_PREFIX(entry.assistantId).length) : entry.id;
            await putConversationFavoriteApi(conversationId, favorite);
        }

        if (entry.kind === "assistant") {
            const updated = await this.assistantChatStorage.changeFavouritesInDb(entry.id, favorite);
            if (!updated) {
                throw new Error(`Failed to update favourite state for assistant history entry "${entry.id}"`);
            }
            return;
        }

        const updated = await this.chatStorage.changeFavouritesInDb(entry.id, favorite);
        if (!updated) {
            throw new Error(`Failed to update favourite state for chat history entry "${entry.id}"`);
        }
    }

    async hasLocalAssistantConfig(assistantId: string): Promise<boolean> {
        return (await this.assistantStorage.getAssistantConfig(assistantId)) !== undefined;
    }

    async getAssistantPath(assistantId: string): Promise<string> {
        if (await this.hasLocalAssistantConfig(assistantId)) {
            return `/assistant/${assistantId}`;
        }

        const ownedAssistants = await getOwnedCommunityAssistants().catch(error => {
            console.error("Failed to resolve owned assistant route", error);
            return [];
        });

        return ownedAssistants.some(assistant => assistant.id === assistantId)
            ? `/owned/communityassistant/${assistantId}`
            : `/communityassistant/${assistantId}`;
    }
}
