import { getConversationMessagesApi, listConversationsApi, putConversationFavoriteApi, type ConversationMessage } from "../api/conversations-client";
import { ApiError } from "../api/fetch-utils";
import type { Assistant, ChatResponse } from "../api/models";
import { ASSISTANT_STORE, CHAT_STORE, CREATIVITY_LOW } from "../constants";
import { AssistantStorageService } from "./assistantstorage";
import { migrateLocalChatsToBackend } from "./chatMigration/chatMigration";
import { getRunningQuestion } from "./conversationRuns";
import { StorageService, type DBMessage, type DBObject } from "./storage";

interface ChatOptions {
    system: string;
    creativity: string;
}

const FAVORITE_MIGRATION_KEY = "mucgpt:server-favorites-migrated:v1";
const FAVORITE_IMPORT_KEY_PREFIX = "mucgpt:server-favorite-imported:v1:";

// Cache metadata without downloading every transcript. Existing browser-only
// chats, settings and favourites remain available.
let pendingSync: Promise<void> | undefined;

/** Share an in-flight metadata sync; a settled failure permits a later retry. */
export function syncConversationHistory(): Promise<void> {
    pendingSync ??= syncHistory().finally(() => {
        pendingSync = undefined;
    });
    return pendingSync;
}

/**
 * Drain any in-flight metadata sync and then run a fresh one. A local rename
 * made while a sync is in flight would otherwise be overwritten by that
 * sync's stale server snapshot; the fresh sync re-reads the server list, so
 * a server-side rename that already landed wins.
 */
export async function resyncConversationHistory(): Promise<void> {
    await pendingSync?.catch(() => {});
    return syncConversationHistory();
}

/** Reconcile live server metadata while retaining local-only chats and browser preferences. */
async function syncHistory(): Promise<void> {
    // TODO: remove after the browser chat migration. Has to run before listing,
    // the listing marks server chats as persisted and the migration would skip them
    const migratedIds = await migrateLocalChatsToBackend()
        .then(result => result.migratedIds)
        .catch(error => {
            console.error("Chat migration failed", error);
            return new Set<string>();
        });
    const conversations = await listConversationsApi();
    const chatStorage = new StorageService<ChatResponse, ChatOptions>(CHAT_STORE);
    const assistantStorage = new StorageService<ChatResponse, Assistant>(ASSISTANT_STORE);
    const [chats, assistantChats] = await Promise.all([chatStorage.getAll(), assistantStorage.getAll()]);
    const localChats = new Map((chats ?? []).map(chat => [chat.id, chat]));
    const localAssistantChats = new Map((assistantChats ?? []).map(chat => [chat.id, chat]));
    const serverIds = new Set(conversations.map(conversation => conversation.conversation_id));
    const legacyFavoriteIds = new Set<string>();

    // Favorites used to live only in IndexedDB. Import true values once per
    // browser before making server metadata authoritative; false values are not
    // pushed because they may just be the old schema's default.
    let migrateFavorites = true;
    try {
        migrateFavorites = localStorage.getItem(FAVORITE_MIGRATION_KEY) !== "done";
    } catch {
        // Restricted storage means migration may repeat, but must not break history.
    }
    if (migrateFavorites) {
        let migrationComplete = true;
        for (const conversation of conversations) {
            const localAssistantChat = (assistantChats ?? []).find(chat => {
                if (!chat.id?.startsWith(AssistantStorageService.CHAT_ID) || !chat.id.endsWith("_" + conversation.conversation_id)) {
                    return false;
                }
                return (
                    !conversation.assistant_id ||
                    chat.id === AssistantStorageService.GENERATE_BOT_CHAT_ID(conversation.assistant_id, conversation.conversation_id)
                );
            });
            const localChat = conversation.assistant_id
                ? (localAssistantChats.get(AssistantStorageService.GENERATE_BOT_CHAT_ID(conversation.assistant_id, conversation.conversation_id)) ??
                  localAssistantChat)
                : (localChats.get(conversation.conversation_id) ?? localAssistantChat);
            if (!localChat?.favorite) continue;

            const importedKey = FAVORITE_IMPORT_KEY_PREFIX + encodeURIComponent(conversation.conversation_id);
            try {
                // Once imported, server metadata is authoritative on later syncs;
                // replaying `true` could undo an un-favorite from another device.
                if (localStorage.getItem(importedKey) === "done") continue;
            } catch {
                // Without storage, retain the best-effort migration behavior.
            }

            legacyFavoriteIds.add(conversation.conversation_id);
            try {
                await putConversationFavoriteApi(conversation.conversation_id, true);
                try {
                    localStorage.setItem(importedKey, "done");
                } catch {
                    // Do not claim completion if a later sync cannot recognize it.
                    migrationComplete = false;
                }
            } catch (error) {
                migrationComplete = false;
                console.error("Failed to migrate a local conversation favorite", error);
            }
        }
        if (migrationComplete) {
            try {
                localStorage.setItem(FAVORITE_MIGRATION_KEY, "done");
            } catch {
                // Without a marker, per-conversation records still prevent replay.
            }
        }
    }

    // Remove only entries known to have been synchronized before. Local-only
    // history is retained when a chat has been deleted from another device.
    for (const chat of chats ?? []) {
        if (chat.backendPersisted && chat.id && !serverIds.has(chat.id) && !migratedIds.has(chat.id)) {
            await chatStorage.delete(chat.id);
        }
    }
    for (const chat of assistantChats ?? []) {
        if (!chat.backendPersisted || !chat.id) continue;
        const existsOnServer = conversations.some(conversation =>
            conversation.assistant_id
                ? chat.id === AssistantStorageService.GENERATE_BOT_CHAT_ID(conversation.assistant_id, conversation.conversation_id)
                : chat.id?.startsWith(AssistantStorageService.CHAT_ID) && chat.id.endsWith("_" + conversation.conversation_id)
        );
        if (!existsOnServer && !migratedIds.has(chat.id)) {
            await assistantStorage.delete(chat.id);
        }
    }

    for (const conversation of conversations) {
        // Legacy rows may lack assistant_id; recover the local association when
        // this browser still knows it, rather than showing a duplicate normal chat.
        const localAssistantChat = (assistantChats ?? []).find(
            chat => chat.id?.startsWith(AssistantStorageService.CHAT_ID) && chat.id.endsWith("_" + conversation.conversation_id)
        );
        const isAssistant = Boolean(conversation.assistant_id || localAssistantChat);
        const id = conversation.assistant_id
            ? AssistantStorageService.GENERATE_BOT_CHAT_ID(conversation.assistant_id, conversation.conversation_id)
            : (localAssistantChat?.id ?? conversation.conversation_id);
        const existing = isAssistant ? localAssistantChats.get(id) : localChats.get(id);
        const record = {
            ...existing,
            id,
            backendPersisted: true,
            ...(conversation.document_ids !== undefined ? { documentIds: conversation.document_ids } : {}),
            ...(conversation.document_names !== undefined ? { documentNames: conversation.document_names } : {}),
            name: conversation.title,
            favorite: conversation.favorite === true || legacyFavoriteIds.has(conversation.conversation_id),
            messages: existing?.messages ?? [],
            config: existing?.config ?? (isAssistant ? {} : { system: "", creativity: CREATIVITY_LOW }),
            _last_edited: Math.max(existing?._last_edited ?? 0, Date.parse(conversation.updated_at))
        };
        const storage = isAssistant ? assistantStorage : chatStorage;
        const db = await storage.connectToDB();
        try {
            await db.put(storage.config.objectStore_name, record);
        } finally {
            db.close();
        }
    }
}

/** Group display messages into browser turns, preserving interrupted questions, usage, and tool activity. */
export function toChatTurns(messages: ConversationMessage[]): DBMessage<ChatResponse>[] {
    const turns: DBMessage<ChatResponse>[] = [];
    for (const message of messages) {
        if (message.role === "user") {
            turns.push({ user: message.content, response: { answer: "" } });
        } else if (message.role === "assistant" && turns.length > 0) {
            const turn = turns[turns.length - 1];
            turn.response.answer += (turn.response.answer ? "\n\n" : "") + message.content;
        }
        if (message.activity_steps?.length && turns.length > 0 && message.role !== "system") {
            const response = turns[turns.length - 1].response;
            response.activitySteps = [
                ...(response.activitySteps ?? []),
                ...message.activity_steps.map(step => ({
                    toolCallId: step.tool_call_id,
                    toolName: step.tool_name,
                    status: step.status,
                    ...(step.description ? { description: step.description } : {}),
                    ...(step.detail ? { detail: step.detail } : {})
                }))
            ];
        }
        if (message.usage && turns.length > 0 && message.role !== "system") {
            const response = turns[turns.length - 1].response;
            // Missing legacy fields must not overwrite valid local metadata.
            Object.assign(response, Object.fromEntries(Object.entries(message.usage).filter(([, value]) => value !== null && value !== undefined)));
        }
    }
    return turns;
}

/**
 * Refresh a transcript from the server and cache it, preserving matching local-only metadata.
 * A nonempty cache is used on 404, or on 403 only for browser-only chats. Other
 * failures propagate; known persisted chats never fall back on authorization denial.
 * A first turn that is still running has no server transcript yet, so its submitted
 * question is returned as a pending turn, which is not cached.
 * The returned approval lists must be published to the image-approval store
 * together with the transcript swap — configuring them earlier would let the
 * still-visible previous transcript render its images under the new store.
 */
export async function loadConversation<C>(
    storage: StorageService<ChatResponse, C>,
    id: string,
    conversationId: string,
    defaultConfig: C
): Promise<{ chat: DBObject<ChatResponse, C>; approvedImages: string[]; rejectedImages: string[] }> {
    // Read before the request: the run may end while it is pending.
    const runningQuestion = getRunningQuestion(id);
    const cached = await storage.get(id);
    let messages: ConversationMessage[];
    try {
        messages = await getConversationMessagesApi(conversationId);
    } catch (error) {
        // The backend returns 403 for an unknown ownership row and 404 for a
        // missing checkpoint. Allow legacy browser-only history in either case;
        // known server chats must still surface authorization failures.
        if (error instanceof ApiError && cached?.messages.length && (error.status === 404 || (error.status === 403 && !cached.backendPersisted))) {
            const approvals = await fetchImageApprovalsFromServer(conversationId);
            return { chat: cached, ...approvals };
        }
        if (error instanceof ApiError && (error.status === 404 || error.status === 403) && cached?.messages.length === 0 && runningQuestion !== undefined) {
            const metadata = (await listConversationsApi()).find(conversation => conversation.conversation_id === conversationId);
            return {
                chat: {
                    ...cached,
                    documentIds: metadata?.document_ids ?? [],
                    documentNames: metadata?.document_names ?? {},
                    messages: [{ user: runningQuestion, response: { answer: "" } }]
                },
                approvedImages: metadata?.approved_images ?? [],
                rejectedImages: metadata?.rejected_images ?? []
            };
        }
        throw error;
    }
    const metadata = (await listConversationsApi()).find(conversation => conversation.conversation_id === conversationId);
    if (!metadata) throw new ApiError("Conversation is unavailable", 404);
    const chat: DBObject<ChatResponse, C> = {
        ...cached,
        id,
        backendPersisted: true,
        name: metadata.title,
        documentIds: metadata.document_ids ?? [],
        documentNames: metadata.document_names ?? cached?.documentNames ?? {},
        messages: toChatTurns(messages).map((turn, index) => {
            const local = cached?.messages[index];
            if (local?.user !== turn.user || local.response.answer !== turn.response.answer) return turn;
            // Server usage and steps take precedence; keep legacy local metadata
            // and step timings only for this matching transcript and tool call.
            const localSteps = new Map(local.response.activitySteps?.map(step => [step.toolCallId, step]));
            return {
                ...turn,
                response: {
                    ...local.response,
                    ...turn.response,
                    activitySteps: turn.response.activitySteps?.map(step => ({ ...localSteps.get(step.toolCallId), ...step })) ?? local.response.activitySteps
                }
            };
        }),
        config: cached?.config ?? defaultConfig
    };
    const db = await storage.connectToDB();
    try {
        await db.put(storage.config.objectStore_name, chat);
    } finally {
        db.close();
    }
    return {
        chat,
        approvedImages: metadata.approved_images ?? [],
        rejectedImages: metadata.rejected_images ?? []
    };
}

/** Fetch the conversation's persisted approvals. Failures propagate: degrading
 * to empty lists would let the next approval overwrite the server lists and
 * drop the persisted decisions. */
async function fetchImageApprovalsFromServer(conversationId: string): Promise<{ approvedImages: string[]; rejectedImages: string[] }> {
    const metadata = (await listConversationsApi()).find(conversation => conversation.conversation_id === conversationId);
    return { approvedImages: metadata?.approved_images ?? [], rejectedImages: metadata?.rejected_images ?? [] };
}
