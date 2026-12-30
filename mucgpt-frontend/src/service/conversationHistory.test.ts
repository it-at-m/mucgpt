import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/fetch-utils";
import type { ChatResponse } from "../api/models";
import { getConversationMessagesApi, listConversationsApi } from "../api/conversations-client";
import { trackConversationRun } from "./conversationRuns";
import { StorageService } from "./storage";
import { ASSISTANT_STORE, CHAT_STORE } from "../constants";
import { loadConversation, resyncConversationHistory, syncConversationHistory, toChatTurns } from "./conversationHistory";
import { migrateLocalChatsToBackend } from "./chatMigration/chatMigration";
import { getApprovedImageUrls } from "../components/MarkdownRenderer/imageApprovals";

vi.mock("../api/conversations-client", () => ({
    getConversationMessagesApi: vi.fn(),
    listConversationsApi: vi.fn(),
    putConversationFavoriteApi: vi.fn().mockResolvedValue(undefined)
}));

// TODO: remove after the browser chat migration
vi.mock("./chatMigration/chatMigration", () => ({
    migrateLocalChatsToBackend: vi.fn()
}));

const localStorageValues = new Map<string, string>();
const localStorageMock = {
    getItem: (key: string) => localStorageValues.get(key) ?? null,
    setItem: (key: string, value: string) => localStorageValues.set(key, value),
    removeItem: (key: string) => localStorageValues.delete(key)
};

describe("conversation history", () => {
    const put = vi.fn();
    const close = vi.fn();

    beforeEach(() => {
        vi.restoreAllMocks();
        vi.clearAllMocks();
        localStorageValues.clear();
        vi.stubGlobal("localStorage", localStorageMock);
        vi.spyOn(StorageService.prototype, "connectToDB").mockResolvedValue({ put, close } as never);
        vi.spyOn(StorageService.prototype, "get").mockResolvedValue(undefined);
        vi.spyOn(StorageService.prototype, "getAll").mockResolvedValue([]);
        vi.mocked(migrateLocalChatsToBackend).mockResolvedValue({ migratedIds: new Set() });
        vi.mocked(listConversationsApi).mockResolvedValue([
            {
                conversation_id: "thread",
                assistant_id: null,
                title: "Chat",
                created_at: "2026-10-20T10:00:00Z",
                updated_at: "2026-10-20T10:00:00Z",
                document_ids: []
            }
        ]);
    });

    it("migrates local chats before listing the server ones", async () => {
        const order: string[] = [];
        vi.mocked(migrateLocalChatsToBackend).mockImplementation(async () => {
            order.push("migrate");
            return { migratedIds: new Set() };
        });
        vi.mocked(listConversationsApi).mockImplementation(async () => {
            order.push("list");
            return [];
        });

        await syncConversationHistory();

        expect(order).toEqual(["migrate", "list"]);
    });

    it("still syncs when the migration fails", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        vi.mocked(migrateLocalChatsToBackend).mockRejectedValue(new Error("boom"));

        await syncConversationHistory();

        expect(listConversationsApi).toHaveBeenCalledTimes(1);
        expect(put).toHaveBeenCalledWith(CHAT_STORE.objectStore_name, expect.objectContaining({ id: "thread" }));
    });

    it("drains an in-flight sync and applies the fresh server title after a local rename", async () => {
        let completeStaleList!: (conversations: Awaited<ReturnType<typeof listConversationsApi>>) => void;
        vi.mocked(listConversationsApi)
            .mockImplementationOnce(() => new Promise(resolve => (completeStaleList = resolve)))
            .mockResolvedValueOnce([
                {
                    conversation_id: "thread",
                    assistant_id: null,
                    title: "Server title",
                    created_at: "2026-10-20T10:00:00Z",
                    updated_at: "2026-10-20T10:00:00Z"
                }
            ]);

        const staleSync = syncConversationHistory();
        // The rename lands while the in-flight sync still holds its stale snapshot.
        await vi.waitFor(() => expect(listConversationsApi).toHaveBeenCalledOnce());
        completeStaleList([
            {
                conversation_id: "thread",
                assistant_id: null,
                title: "New Chat",
                created_at: "2026-10-20T10:00:00Z",
                updated_at: "2026-10-20T10:00:00Z"
            }
        ]);

        await resyncConversationHistory();
        await staleSync;

        // The resync waited for the stale sync before fetching the fresh list.
        expect(listConversationsApi).toHaveBeenCalledTimes(2);
        expect(put).toHaveBeenLastCalledWith(CHAT_STORE.objectStore_name, expect.objectContaining({ id: "thread", name: "Server title" }));
    });

    it("keeps chats migrated in this sync when the following server list is stale", async () => {
        const deleteChat = vi.spyOn(StorageService.prototype, "delete").mockResolvedValue(true);
        vi.mocked(migrateLocalChatsToBackend).mockResolvedValue({ migratedIds: new Set(["migrated", "CHAT_assistant-id_migrated"]) });
        vi.mocked(StorageService.prototype.getAll)
            .mockResolvedValueOnce([{ id: "migrated", backendPersisted: true, config: {}, messages: [] }])
            .mockResolvedValueOnce([{ id: "CHAT_assistant-id_migrated", backendPersisted: true, config: {}, messages: [] }]);
        vi.mocked(listConversationsApi).mockResolvedValue([]);

        await syncConversationHistory();

        expect(deleteChat).not.toHaveBeenCalled();
    });

    it("restores ordinary and assistant metadata in an empty browser without fetching transcripts", async () => {
        vi.mocked(listConversationsApi).mockResolvedValue([
            { conversation_id: "normal", assistant_id: null, title: "Normal chat", created_at: "2026-10-20T10:00:00Z", updated_at: "2026-10-20T10:00:00Z" },
            {
                conversation_id: "thread",
                assistant_id: "assistant-id",
                title: "Assistant chat",
                created_at: "2026-10-20T10:00:00Z",
                updated_at: "2026-10-20T10:00:00Z"
            }
        ]);

        await syncConversationHistory();

        expect(put).toHaveBeenCalledWith(CHAT_STORE.objectStore_name, expect.objectContaining({ id: "normal", name: "Normal chat", messages: [] }));
        expect(put).toHaveBeenCalledWith(
            ASSISTANT_STORE.objectStore_name,
            expect.objectContaining({ id: "CHAT_assistant-id_thread", name: "Assistant chat", messages: [] })
        );
        expect(getConversationMessagesApi).not.toHaveBeenCalled();
    });

    it("keeps a legacy assistant chat associated locally rather than duplicating it", async () => {
        vi.mocked(StorageService.prototype.getAll)
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([{ id: "CHAT_assistant-id_thread", name: "Local title", favorite: true, config: {}, messages: [] }]);
        vi.mocked(listConversationsApi).mockResolvedValue([
            { conversation_id: "thread", assistant_id: null, title: "Server title", created_at: "2026-10-20T10:00:00Z", updated_at: "2026-10-20T10:00:00Z" }
        ]);

        await syncConversationHistory();

        expect(put).toHaveBeenCalledTimes(1);
        expect(put).toHaveBeenCalledWith(
            ASSISTANT_STORE.objectStore_name,
            expect.objectContaining({ id: "CHAT_assistant-id_thread", name: "Server title", favorite: true })
        );
    });

    it("migrates existing browser favorites once and then uses server favorite metadata", async () => {
        const { putConversationFavoriteApi } = await import("../api/conversations-client");
        vi.mocked(StorageService.prototype.getAll)
            .mockResolvedValueOnce([{ id: "thread", favorite: true, backendPersisted: true, config: {}, messages: [] }])
            .mockResolvedValueOnce([]);

        await syncConversationHistory();

        expect(putConversationFavoriteApi).toHaveBeenCalledExactlyOnceWith("thread", true);
        expect(localStorage.getItem("mucgpt:server-favorites-migrated:v1")).toBe("done");
        expect(put).toHaveBeenCalledWith(CHAT_STORE.objectStore_name, expect.objectContaining({ id: "thread", favorite: true }));

        vi.clearAllMocks();
        vi.spyOn(StorageService.prototype, "connectToDB").mockResolvedValue({ put, close } as never);
        vi.spyOn(StorageService.prototype, "get").mockResolvedValue(undefined);
        vi.spyOn(StorageService.prototype, "getAll").mockResolvedValue([]);
        vi.mocked(migrateLocalChatsToBackend).mockResolvedValue({ migratedIds: new Set() });
        vi.mocked(listConversationsApi).mockResolvedValue([
            {
                conversation_id: "thread",
                assistant_id: null,
                title: "Chat",
                created_at: "2026-10-20T10:00:00Z",
                updated_at: "2026-10-20T10:00:00Z",
                favorite: false
            }
        ]);

        await syncConversationHistory();

        expect(putConversationFavoriteApi).not.toHaveBeenCalled();
        expect(put).toHaveBeenCalledWith(CHAT_STORE.objectStore_name, expect.objectContaining({ id: "thread", favorite: false }));
    });

    it("does not replay successful favorite imports after a partial failure", async () => {
        const { putConversationFavoriteApi } = await import("../api/conversations-client");
        const localChats = [
            { id: "thread-a", favorite: true, backendPersisted: true, config: {}, messages: [] },
            { id: "thread-b", favorite: true, backendPersisted: true, config: {}, messages: [] }
        ];
        const serverConversations = [
            {
                conversation_id: "thread-a",
                assistant_id: null,
                title: "A",
                created_at: "2026-10-20T10:00:00Z",
                updated_at: "2026-10-20T10:00:00Z",
                favorite: false
            },
            {
                conversation_id: "thread-b",
                assistant_id: null,
                title: "B",
                created_at: "2026-10-20T10:00:00Z",
                updated_at: "2026-10-20T10:00:00Z",
                favorite: false
            }
        ];
        vi.mocked(StorageService.prototype.getAll)
            .mockResolvedValueOnce(localChats)
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce(localChats)
            .mockResolvedValueOnce([]);
        vi.mocked(listConversationsApi).mockResolvedValue(serverConversations);
        let failedThreadB = false;
        vi.mocked(putConversationFavoriteApi).mockImplementation(async conversationId => {
            if (conversationId === "thread-b" && !failedThreadB) {
                failedThreadB = true;
                throw new Error("temporary failure");
            }
        });
        vi.spyOn(console, "error").mockImplementation(() => {});

        await syncConversationHistory();

        expect(putConversationFavoriteApi).toHaveBeenNthCalledWith(1, "thread-a", true);
        expect(putConversationFavoriteApi).toHaveBeenNthCalledWith(2, "thread-b", true);
        expect(localStorage.getItem("mucgpt:server-favorite-imported:v1:thread-a")).toBe("done");
        expect(localStorage.getItem("mucgpt:server-favorite-imported:v1:thread-b")).toBeNull();

        vi.mocked(listConversationsApi).mockResolvedValue(serverConversations.map(conversation => ({ ...conversation, favorite: false })));
        await syncConversationHistory();

        expect(putConversationFavoriteApi).toHaveBeenCalledTimes(3);
        expect(putConversationFavoriteApi).toHaveBeenNthCalledWith(3, "thread-b", true);
        const syncedA = put.mock.calls.filter(([store, record]) => store === CHAT_STORE.objectStore_name && record.id === "thread-a").at(-1)?.[1];
        expect(syncedA).toEqual(expect.objectContaining({ favorite: false }));
    });

    it.each([
        { id: "thread", assistant_id: null, store: CHAT_STORE },
        { id: "CHAT_assistant-id_thread", assistant_id: "assistant-id", store: ASSISTANT_STORE }
    ])("refreshes cached titles from server metadata for $id", async ({ id, assistant_id, store }) => {
        const cached = [{ id, name: "Old title", backendPersisted: true, favorite: true, config: {}, messages: [] }];
        vi.mocked(StorageService.prototype.getAll)
            .mockResolvedValueOnce(assistant_id ? [] : cached)
            .mockResolvedValueOnce(assistant_id ? cached : []);
        vi.mocked(listConversationsApi).mockResolvedValue([
            {
                conversation_id: "thread",
                assistant_id,
                title: "Renamed on another device",
                created_at: "2026-10-20T10:00:00Z",
                updated_at: "2026-10-20T11:00:00Z"
            }
        ]);

        await syncConversationHistory();

        expect(put).toHaveBeenCalledWith(store.objectStore_name, expect.objectContaining({ id, name: "Renamed on another device", favorite: true }));
    });

    it("converts messages into turns including multiple assistant messages and an unanswered question", () => {
        expect(
            toChatTurns([
                { role: "system", content: "Instructions" },
                { role: "user", content: "Question" },
                { role: "assistant", content: "First" },
                { role: "assistant", content: "Second" },
                { role: "user", content: "Next question" }
            ])
        ).toEqual([
            { user: "Question", response: { answer: "First\n\nSecond" } },
            { user: "Next question", response: { answer: "" } }
        ]);
    });

    it("removes server-deleted cached chats while retaining local-only history", async () => {
        vi.spyOn(StorageService.prototype, "delete").mockResolvedValue(true);
        vi.mocked(StorageService.prototype.getAll)
            .mockResolvedValueOnce([
                { id: "deleted", backendPersisted: true, config: {}, messages: [] },
                { id: "local-only", config: {}, messages: [] }
            ])
            .mockResolvedValueOnce([{ id: "CHAT_assistant-id_deleted-thread", backendPersisted: true, config: {}, messages: [] }]);
        vi.mocked(listConversationsApi).mockResolvedValue([]);

        await syncConversationHistory();

        expect(StorageService.prototype.delete).toHaveBeenCalledTimes(2);
        expect(StorageService.prototype.delete).toHaveBeenCalledWith("deleted");
        expect(StorageService.prototype.delete).toHaveBeenCalledWith("CHAT_assistant-id_deleted-thread");
    });

    it.each(["assistant-id", null])("retains an underscored assistant conversation and its cached metadata (assistant_id: %s)", async assistant_id => {
        const cached = {
            id: "CHAT_assistant-id_thread_part",
            name: "Local title",
            backendPersisted: true,
            favorite: true,
            config: { system: "Cached instructions" },
            messages: [{ user: "Question", response: { answer: "Cached answer", tokens: 42 } }],
            _last_edited: Date.parse("2026-10-20T12:00:00Z")
        };
        const deleteChat = vi.spyOn(StorageService.prototype, "delete").mockResolvedValue(true);
        vi.mocked(StorageService.prototype.getAll).mockResolvedValueOnce([]).mockResolvedValueOnce([cached]);
        vi.mocked(listConversationsApi).mockResolvedValue([
            {
                conversation_id: "thread_part",
                assistant_id,
                title: "Server title",
                created_at: "2026-10-20T10:00:00Z",
                updated_at: "2026-10-20T11:00:00Z"
            }
        ]);

        await syncConversationHistory();

        expect(deleteChat).not.toHaveBeenCalled();
        expect(put).toHaveBeenCalledExactlyOnceWith(ASSISTANT_STORE.objectStore_name, { ...cached, name: "Server title" });
    });

    it("removes an assistant cache row when the server conversation belongs to another assistant", async () => {
        const deleteChat = vi.spyOn(StorageService.prototype, "delete").mockResolvedValue(true);
        vi.mocked(StorageService.prototype.getAll)
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([{ id: "CHAT_other-assistant_thread_part", backendPersisted: true, config: {}, messages: [] }]);
        vi.mocked(listConversationsApi).mockResolvedValue([
            {
                conversation_id: "thread_part",
                assistant_id: "assistant-id",
                title: "Server title",
                created_at: "2026-10-20T10:00:00Z",
                updated_at: "2026-10-20T11:00:00Z"
            }
        ]);

        await syncConversationHistory();

        expect(deleteChat).toHaveBeenCalledExactlyOnceWith("CHAT_other-assistant_thread_part");
        expect(put).toHaveBeenCalledWith(ASSISTANT_STORE.objectStore_name, expect.objectContaining({ id: "CHAT_assistant-id_thread_part" }));
    });

    it("fetches an assistant transcript using its backend id and caches it with the local prefix", async () => {
        vi.mocked(getConversationMessagesApi).mockResolvedValue([
            { role: "user", content: "Question" },
            { role: "assistant", content: "Answer" }
        ]);
        const storage = new StorageService<ChatResponse, { system: string }>(ASSISTANT_STORE);

        const loaded = await loadConversation(storage, "CHAT_assistant-id_thread", "thread", { system: "Assistant prompt" });

        expect(getConversationMessagesApi).toHaveBeenCalledWith("thread");
        expect(loaded.chat.messages).toEqual([{ user: "Question", response: { answer: "Answer" } }]);
        expect(put).toHaveBeenCalledWith(ASSISTANT_STORE.objectStore_name, expect.objectContaining({ id: "CHAT_assistant-id_thread" }));
    });

    it.each([
        { label: "an empty browser", cached: undefined },
        { label: "a stale cached title", cached: { id: "thread", name: "Old title", messages: [], config: {} } }
    ])("keeps the server title when loading a transcript into $label", async ({ cached }) => {
        vi.mocked(StorageService.prototype.get).mockResolvedValue(cached);
        vi.mocked(getConversationMessagesApi).mockResolvedValue([{ role: "user", content: "Question" }]);
        vi.mocked(listConversationsApi).mockResolvedValue([
            { conversation_id: "thread", assistant_id: null, title: "Server title", created_at: "2026-10-20T10:00:00Z", updated_at: "2026-10-20T10:00:00Z" }
        ]);

        const loaded = await loadConversation(new StorageService<ChatResponse, object>(CHAT_STORE), "thread", "thread", {});

        expect(loaded.chat.name).toBe("Server title");
        expect(put).toHaveBeenCalledWith(CHAT_STORE.objectStore_name, expect.objectContaining({ name: "Server title" }));
    });

    it("uses the server selection instead of stale cached document IDs", async () => {
        vi.mocked(StorageService.prototype.get).mockResolvedValue({ id: "thread", messages: [], config: {}, documentIds: ["stale"] });
        vi.mocked(getConversationMessagesApi).mockResolvedValue([{ role: "user", content: "Question" }]);
        vi.mocked(listConversationsApi).mockResolvedValue([
            {
                conversation_id: "thread",
                assistant_id: null,
                title: "Chat",
                created_at: "2026-10-20T10:00:00Z",
                updated_at: "2026-10-20T10:00:00Z",
                document_ids: ["ready", "deleted"],
                document_names: { ready: "Current.pdf", deleted: "Deleted policy.pdf" }
            }
        ]);
        const loaded = await loadConversation(new StorageService<ChatResponse, object>(CHAT_STORE), "thread", "thread", {});
        expect(loaded.chat.documentIds).toEqual(["ready", "deleted"]);
        expect(loaded.chat.documentNames).toEqual({ ready: "Current.pdf", deleted: "Deleted policy.pdf" });
        expect(put).toHaveBeenCalledWith(CHAT_STORE.objectStore_name, expect.objectContaining({ documentIds: ["ready", "deleted"] }));
    });

    it("restores server tool steps in a fresh browser and keeps them on the correct turn", async () => {
        vi.mocked(getConversationMessagesApi).mockResolvedValue([
            {
                role: "user",
                content: "Question",
                activity_steps: [
                    { tool_call_id: "search", tool_name: "InternetSearch", status: "done", description: "Search Kita fees", detail: "Kita fees" },
                    { tool_call_id: "read", tool_name: "web_url_read", status: "error", description: null, detail: "https://muenchen.de" }
                ]
            },
            { role: "assistant", content: "Answer" },
            { role: "user", content: "Next question" },
            { role: "assistant", content: "Next answer" }
        ]);
        const storage = new StorageService<ChatResponse, Record<string, never>>(CHAT_STORE);

        const loaded = await loadConversation(storage, "thread", "thread", {});

        expect(loaded.chat.messages[0].response.activitySteps).toEqual([
            { toolCallId: "search", toolName: "InternetSearch", status: "done", description: "Search Kita fees", detail: "Kita fees" },
            { toolCallId: "read", toolName: "web_url_read", status: "error", detail: "https://muenchen.de" }
        ]);
        expect(loaded.chat.messages[1].response.activitySteps).toBeUndefined();
        expect(put).toHaveBeenCalledWith(CHAT_STORE.objectStore_name, loaded.chat);
    });

    it("uses server steps while preserving matching local timings and usage", async () => {
        vi.mocked(StorageService.prototype.get).mockResolvedValue({
            id: "thread",
            config: {},
            messages: [
                {
                    user: "Question",
                    response: {
                        answer: "Answer",
                        tokens: 42,
                        activitySteps: [
                            { toolCallId: "search", toolName: "InternetSearch", status: "running", startedAt: 1000, endedAt: 3000 },
                            { toolCallId: "stale", toolName: "search", status: "done" }
                        ]
                    }
                }
            ]
        });
        vi.mocked(getConversationMessagesApi).mockResolvedValue([
            {
                role: "user",
                content: "Question",
                activity_steps: [{ tool_call_id: "search", tool_name: "InternetSearch", status: "done", description: "Search fees" }]
            },
            { role: "assistant", content: "Answer" }
        ]);
        const storage = new StorageService<ChatResponse, Record<string, never>>(CHAT_STORE);

        const loaded = await loadConversation(storage, "thread", "thread", {});

        expect(loaded.chat.messages[0].response.tokens).toBe(42);
        expect(loaded.chat.messages[0].response.activitySteps).toEqual([
            { toolCallId: "search", toolName: "InternetSearch", status: "done", description: "Search fees", startedAt: 1000, endedAt: 3000 }
        ]);
    });

    it("restores per-turn context usage and historical model limits in an empty browser", async () => {
        const firstUsage = {
            context_tokens: 240,
            user_tokens: 300,
            tokens: 60,
            usage_cost: 0.04,
            usage_model: "first",
            usage_max_input_tokens: 10000,
            usage_context_warning_threshold_percent: 60,
            usage_context_critical_threshold_percent: 80
        };
        const secondUsage = { context_tokens: 450, usage_model: "second", usage_max_input_tokens: 20000 };
        vi.mocked(getConversationMessagesApi).mockResolvedValue([
            { role: "user", content: "Question", usage: firstUsage },
            { role: "assistant", content: "Answer" },
            { role: "user", content: "Next question", usage: secondUsage },
            { role: "assistant", content: "Next answer" }
        ]);
        const storage = new StorageService<ChatResponse, Record<string, never>>(CHAT_STORE);

        const loaded = await loadConversation(storage, "thread", "thread", {});

        expect(loaded.chat.messages[0].response).toEqual({ answer: "Answer", ...firstUsage });
        expect(loaded.chat.messages[1].response).toEqual({ answer: "Next answer", ...secondUsage });
    });

    it("prefers server usage over stale cache and retains unavailable legacy fields", async () => {
        vi.mocked(StorageService.prototype.get).mockResolvedValue({
            id: "thread",
            config: {},
            messages: [
                {
                    user: "Question",
                    response: {
                        answer: "Answer",
                        context_tokens: 1,
                        tokens: 60,
                        usage_cost: 0.04,
                        usage_model: "first",
                        usage_max_input_tokens: 10000
                    }
                }
            ]
        });
        vi.mocked(getConversationMessagesApi).mockResolvedValue([
            { role: "user", content: "Question", usage: { context_tokens: 240 } },
            { role: "assistant", content: "Answer" }
        ]);
        const storage = new StorageService<ChatResponse, Record<string, never>>(CHAT_STORE);

        const loaded = await loadConversation(storage, "thread", "thread", {});

        expect(loaded.chat.messages[0].response).toMatchObject({ context_tokens: 240, tokens: 60, usage_cost: 0.04, usage_max_input_tokens: 10000 });
    });

    it("allows local-only transcripts on 404 but surfaces authorization and server errors", async () => {
        const cached = { id: "local", backendPersisted: true, config: {}, messages: [{ user: "Question", response: { answer: "Answer" } }] };
        vi.mocked(StorageService.prototype.get).mockResolvedValue(cached);
        const storage = new StorageService<ChatResponse, Record<string, never>>(CHAT_STORE);
        vi.mocked(getConversationMessagesApi).mockRejectedValue(new ApiError("Missing", 404));
        expect((await loadConversation(storage, "local", "local", {})).chat).toBe(cached);

        for (const status of [403, 500]) {
            vi.mocked(getConversationMessagesApi).mockRejectedValue(new ApiError("Failed", status));
            await expect(loadConversation(storage, "local", "local", {})).rejects.toMatchObject({ status });
        }
        vi.mocked(StorageService.prototype.get).mockResolvedValue({ ...cached, backendPersisted: false });
        vi.mocked(getConversationMessagesApi).mockRejectedValue(new ApiError("No ownership row", 403));
        expect((await loadConversation(storage, "local", "local", {})).chat.messages).toEqual(cached.messages);
    });

    it.each([403, 404])("shows the submitted question while the first answer is not stored yet (%i)", async status => {
        const cached = { id: "local", backendPersisted: false, config: {}, messages: [] };
        vi.mocked(StorageService.prototype.get).mockResolvedValue(cached);
        const storage = new StorageService<ChatResponse, Record<string, never>>(CHAT_STORE);
        vi.mocked(getConversationMessagesApi).mockRejectedValue(new ApiError("Missing", status));
        vi.mocked(listConversationsApi).mockResolvedValue([
            {
                conversation_id: "thread",
                assistant_id: null,
                title: "Chat",
                created_at: "2026-10-20T10:00:00Z",
                updated_at: "2026-10-20T10:00:00Z",
                document_ids: ["doc-1"]
            }
        ]);
        const endRun = trackConversationRun("local", "First question");
        put.mockClear();

        const { chat } = await loadConversation(storage, "local", "thread", {});

        expect(chat.messages).toEqual([{ user: "First question", response: { answer: "" } }]);
        expect(chat.documentIds).toEqual(["doc-1"]);
        expect(put).not.toHaveBeenCalled();

        endRun();
        await expect(loadConversation(storage, "local", "thread", {})).rejects.toMatchObject({ status });
    });

    it("propagates approvals-listing failures instead of degrading to empty lists", async () => {
        const cached = { id: "local", backendPersisted: false, config: {}, messages: [{ user: "Question", response: { answer: "Answer" } }] };
        vi.mocked(StorageService.prototype.get).mockResolvedValue(cached);
        const storage = new StorageService<ChatResponse, Record<string, never>>(CHAT_STORE);
        vi.mocked(getConversationMessagesApi).mockRejectedValue(new ApiError("Missing", 404));
        vi.mocked(listConversationsApi).mockRejectedValue(new ApiError("Listing failed", 500));

        await expect(loadConversation(storage, "local", "local", {})).rejects.toMatchObject({ status: 500 });
    });

    it("returns the conversation's image approvals alongside a cached transcript", async () => {
        const cached = { id: "local", backendPersisted: false, config: {}, messages: [{ user: "Question", response: { answer: "Answer" } }] };
        vi.mocked(StorageService.prototype.get).mockResolvedValue(cached);
        const storage = new StorageService<ChatResponse, Record<string, never>>(CHAT_STORE);
        vi.mocked(getConversationMessagesApi).mockRejectedValue(new ApiError("Missing", 404));
        vi.mocked(listConversationsApi).mockResolvedValue([
            {
                conversation_id: "local",
                assistant_id: null,
                title: "Chat",
                created_at: "2026-10-20T10:00:00Z",
                updated_at: "2026-10-20T10:00:00Z",
                document_ids: [],
                approved_images: ["https://example.com/show-me.png"]
            }
        ]);

        const loaded = await loadConversation(storage, "local", "local", {});

        expect(loaded.approvedImages).toEqual(["https://example.com/show-me.png"]);
        expect(getApprovedImageUrls()).toEqual([]);
    });
});
