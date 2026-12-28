import { StorageService, DBMessage } from "./storage";
import { Assistant, ChatResponse, deleteConversationApi } from "../api";
import { listConversationsApi, rebindConversationAssistantApi } from "../api/conversations-client";
import { ApiError } from "../api/fetch-utils";
import { v4 as uuid } from "uuid";
import { IndexedDBStorage } from "./indexedDBStorage";

/**
 * Service for storing and retrieving assistant configurations and chat messages.
 *
 * each assistant as configuration and multiple chats with messages
 * the configuration is a object in the objectstore with the id "BOTCONFIG_<assistant_id>"
 * the chats are objects in the objectstore with the id "CHAT_<assistant_id>_<chat_id>"
 */
export class AssistantStorageService {
    // service to handling with the indexeddb
    private storageService: StorageService<ChatResponse, Assistant>;
    // contains the name of the assistant indexeddb and the corresponding object store
    private config: IndexedDBStorage;
    static CONFIG_ID = "BOTCONFIG_";
    static CHAT_ID = "CHAT_";

    constructor(config: IndexedDBStorage) {
        this.storageService = new StorageService<ChatResponse, Assistant>(config);
        this.config = config;
    }

    /****************************
     * Helper methods
     ***************************/

    /**
     * Returns a new instance of the StorageService class for chat storage.
     * @param chat_id - Optional chat ID.
     * @returns A new instance of the StorageService class.
     */
    getChatStorageService() {
        return new StorageService<ChatResponse, Assistant>(this.config);
    }

    /**
     * Retrieves all chats and configurations that match the provided filter predicate.
     * @param filter_predicate - A function that takes an ID and returns a boolean indicating whether the ID matches the desired criteria.
     * @returns An array of chats and configurations that match the filter predicate.
     */
    private async _getAllChatsAndConfigs(filter_predicate: (id: string) => boolean) {
        const results = await this.storageService.getAll();
        if (results)
            return results.filter(config => {
                if (config.id) {
                    return filter_predicate(config.id);
                }
                return false;
            });
        else return [];
    }

    /****************************
     * Create IDs
     ***************************/

    static GENERATE_BOT_CONFIG_ID(id: string) {
        return AssistantStorageService.CONFIG_ID + id;
    }

    static GENERATE_BOT_CHAT_PREFIX(assistant_id: string) {
        return AssistantStorageService.CHAT_ID + assistant_id + "_";
    }

    static GENERATE_BOT_CHAT_ID(assistant_id: string, chat_id?: string) {
        return AssistantStorageService.GENERATE_BOT_CHAT_PREFIX(assistant_id) + chat_id;
    }

    /****************************
     * Assistant config
     ***************************/

    async createAssistantConfig(assistant_config: Assistant, id: string = uuid()) {
        const config_with_id = { ...assistant_config, ...{ id: id } };
        await this.storageService.create([], config_with_id, AssistantStorageService.GENERATE_BOT_CONFIG_ID(id));
        return id;
    }

    async getAssistantConfig(assistant_id: string) {
        return await this.storageService.get(AssistantStorageService.GENERATE_BOT_CONFIG_ID(assistant_id)).then(assistant_config => {
            if (assistant_config) return assistant_config.config;
            else return undefined;
        });
    }

    async setAssistantConfig(assistant_id: string, assistant_config: Assistant) {
        await this.storageService.update(
            AssistantStorageService.GENERATE_BOT_CONFIG_ID(assistant_id),
            undefined,
            assistant_config,
            undefined,
            AssistantStorageService.GENERATE_BOT_CONFIG_ID(assistant_id)
        );
    }

    async getAllAssistantConfigs() {
        const assistants = await this._getAllChatsAndConfigs((id: string) => id.startsWith(AssistantStorageService.CONFIG_ID));
        const assistant_configs = assistants.map(config => {
            return config.config;
        });
        return assistant_configs;
    }

    /****************************
     * Chats
     ***************************/

    async createChat(assistant_id: string, messages: DBMessage<ChatResponse>[], chatname: string) {
        const storageService = new StorageService<ChatResponse, Assistant>(this.config);
        const id = AssistantStorageService.GENERATE_BOT_CHAT_ID(assistant_id, uuid());
        await storageService.create(messages, undefined, id, chatname, false);
        return id;
    }

    async getNewestChatForAssistant(assistant_id: string) {
        const results = await this._getAllChatsAndConfigs(
            (id: string) => !id.startsWith(AssistantStorageService.CONFIG_ID) && id.startsWith(AssistantStorageService.GENERATE_BOT_CHAT_PREFIX(assistant_id))
        );
        if (results && results.length > 0) {
            const newest_chat = results.toSorted((a, b) => (b._last_edited as number) - (a._last_edited as number))[0];
            return newest_chat;
        } else return undefined;
    }

    async getAllChatForAssistant(assistant_id: string) {
        const results = await this._getAllChatsAndConfigs(
            (id: string) => !id.startsWith(AssistantStorageService.CONFIG_ID) && id.startsWith(AssistantStorageService.GENERATE_BOT_CHAT_PREFIX(assistant_id))
        );
        return results;
    }

    /****************************
     * Delete
     ***************************/

    /** Retains configuration until every chat has been erased successfully, allowing failed cleanup to be retried. */
    async deleteConfigAndChatsForAssistant(assistant_id: string): Promise<void> {
        await this.deleteChatsForAssistant(assistant_id);
        await this.deleteConfigForAssistant(assistant_id);
    }

    /** Remove only the local configuration, propagating storage failures so cleanup can be retried. */
    async deleteConfigForAssistant(assistant_id: string) {
        const id = AssistantStorageService.GENERATE_BOT_CONFIG_ID(assistant_id);
        if (!(await this.storageService.delete(id))) {
            throw new Error(`Failed to delete assistant configuration "${id}"`);
        }
    }

    /**
     * Erases each chat on the server before removing its cache; a failure leaves remaining records retryable.
     * Includes server conversations from other devices that this browser has not cached yet.
     */
    async deleteChatsForAssistant(assistant_id: string): Promise<void> {
        const stored = await this.storageService.getAll();
        if (!stored) {
            throw new Error(`Failed to load chats for assistant "${assistant_id}"`);
        }
        const prefix = AssistantStorageService.GENERATE_BOT_CHAT_PREFIX(assistant_id);
        const cachedIds = stored.flatMap(chat => (chat.id?.startsWith(prefix) ? [chat.id] : []));
        const serverIds = (await listConversationsApi())
            .filter(conversation => conversation.assistant_id === assistant_id)
            .map(conversation => AssistantStorageService.GENERATE_BOT_CHAT_ID(assistant_id, conversation.conversation_id));
        for (const id of new Set([...cachedIds, ...serverIds])) {
            await AssistantStorageService.deleteChatOnServer(assistant_id, id);
            if (!(await this.storageService.delete(id))) {
                throw new Error(`Failed to delete assistant chat "${id}"`);
            }
        }
    }

    /**
     * Awaits deletion of an assistant chat's server-side state. The backend
     * conversation id is the chat UUID without the local assistant prefix.
     */
    static async deleteChatOnServer(assistant_id: string, chat_id: string): Promise<void> {
        const prefix = AssistantStorageService.GENERATE_BOT_CHAT_PREFIX(assistant_id);
        if (chat_id.startsWith(prefix)) {
            await deleteConversationApi(chat_id.slice(prefix.length));
        }
    }

    /**
     * Transfers all chats from one assistant to another by re-creating them under the new assistant's ID prefix
     * and deleting the originals. Persisted chats are re-bound on the server first, so the
     * history sync keeps them associated with the new assistant.
     * @param sourceAssistantId - The ID of the source assistant
     * @param targetAssistantId - The ID of the target assistant
     */
    async transferChatsToAssistant(sourceAssistantId: string, targetAssistantId: string) {
        const chats = await this.getAllChatForAssistant(sourceAssistantId);
        const db = await this.storageService.connectToDB();
        const sourceIds: string[] = [];
        const sourcePrefix = AssistantStorageService.GENERATE_BOT_CHAT_PREFIX(sourceAssistantId);
        for (const chat of chats) {
            if (!chat.id) continue;
            const chatUuid = chat.id.replace(sourcePrefix, "");
            // Re-bind server-side before re-keying locally, regardless of the backendPersisted
            // flag: chats created during this session are persisted server-side but only get
            // the local flag from a later history sync. Browser-only chats have no server
            // row (404), and a conversation retired on another device answers 403 — the
            // rebind is never allowed to revive it, so both keep the local transfer going.
            try {
                await rebindConversationAssistantApi(chatUuid, targetAssistantId);
            } catch (error) {
                if (!(error instanceof ApiError) || (error.status !== 404 && error.status !== 403)) {
                    throw error;
                }
            }
            const newId = AssistantStorageService.GENERATE_BOT_CHAT_ID(targetAssistantId, chatUuid);
            await db.put(this.config.objectStore_name, { ...chat, id: newId });
            sourceIds.push(chat.id);
        }
        for (const sourceId of sourceIds) {
            await this.storageService.delete(sourceId);
        }
    }
}
