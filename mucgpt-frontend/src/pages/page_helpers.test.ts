import { afterEach, describe, expect, it, vi } from "vitest";
import { EventType } from "@ag-ui/core";
import type { ChatResponse, Model } from "../api";
import type { StorageService } from "../service/storage";
import type { ChatOptions } from "./chat/Chat";
import { makeApiRequest } from "./page_helpers";
import { isConversationRunning } from "../service/conversationRuns";

type AgentHandlers = {
    onTextMessageContentEvent: (event: unknown) => void;
    onRunErrorEvent: (event: unknown) => void;
    onRunFinishedEvent: (event: unknown) => void;
};

type AgentObserver = { onEvent: (payload: { event: unknown }) => void };

const mockRunInputs: Array<Record<string, unknown>> = [];
let mockRunBehavior: ((handlers: AgentHandlers) => Promise<void>) | undefined;
let mockAgentObserver: AgentObserver | undefined;

vi.mock("../api/core-client", () => ({
    createChatName: vi.fn(),
    mucgptForwardedProps: vi.fn((request: Record<string, unknown>) => ({ mucgpt: request })),
    MucgptAgUiAgent: class {
        pendingInterrupts = [];

        subscribe(observer: AgentObserver) {
            mockAgentObserver = observer;
            return { unsubscribe: vi.fn() };
        }

        async runAgent(input: Record<string, unknown>, handlers: AgentHandlers) {
            mockRunInputs.push(input);
            if (mockRunBehavior) {
                await mockRunBehavior(handlers);
                return;
            }
            handlers.onTextMessageContentEvent({ event: { type: "TEXT_MESSAGE_CONTENT", delta: "AG-UI answer" } });
            handlers.onRunFinishedEvent({ event: { type: "RUN_FINISHED", usage: [] } });
        }
    }
}));
vi.mock("i18next", () => ({ default: { t: (key: string) => `t:${key}`, resolvedLanguage: "de" } }));
vi.mock("../api/conversations-client", () => ({ deleteConversationApi: vi.fn() }));
vi.mock("../service/conversationHistory", () => ({ resyncConversationHistory: vi.fn().mockResolvedValue(undefined) }));

afterEach(() => {
    mockRunBehavior = undefined;
    mockAgentObserver = undefined;
});

describe("AG-UI chat requests", () => {
    it("streams through the AG-UI client without a legacy chat API", async () => {
        vi.stubGlobal("requestAnimationFrame", vi.fn());
        const dispatch = vi.fn();
        const storage = {
            appendMessage: vi.fn(),
            create: vi.fn(),
            delete: vi.fn()
        } as unknown as StorageService<ChatResponse, ChatOptions>;

        await makeApiRequest(
            [],
            "Question",
            dispatch,
            { id: "test-model", input_cost_per_token: 0, output_cost_per_token: 0 } as Model,
            { current: undefined },
            storage,
            { system: "", creativity: "low" },
            { answer: "", tokens: 0, user_tokens: 0 },
            { current: null },
            { current: false },
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            false,
            undefined,
            undefined
        );

        expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "UPDATE_LAST_ANSWER" }));
        // The run carries the native run input parameters: MUCGPT settings in forwardedProps.
        expect(mockRunInputs[0]).toEqual({
            forwardedProps: expect.objectContaining({ mucgpt: expect.anything() })
        });
    });
});

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(res => {
        resolve = res;
    });
    return { promise, resolve };
}

async function flushMicrotasks() {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
}

describe("chat title generation", () => {
    type MakeApiRequestArgs = Parameters<typeof makeApiRequest>;

    const baseArgs = (overrides: Record<number, unknown> = {}): MakeApiRequestArgs => {
        const args = [
            [], // answers
            "Question",
            vi.fn(), // dispatch
            { id: "test-model", input_cost_per_token: 0, output_cost_per_token: 0 } as Model,
            { current: undefined }, // activeChatRef
            null, // storage (replaced per test)
            { system: "sys", creativity: "low" } as ChatOptions,
            { answer: "", tokens: 0, user_tokens: 0 } as ChatResponse,
            { current: null }, // chatMessageStreamEnd
            { current: false }, // isLoadingRef
            vi.fn(), // fetchHistory
            undefined, // assistant_id
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            true, // persist
            undefined,
            undefined,
            undefined,
            undefined
        ];
        const result = args as unknown[];
        for (const [index, value] of Object.entries(overrides)) {
            result[Number(index)] = value;
        }
        return result as MakeApiRequestArgs;
    };

    function makeStorage(overrides: Record<string, unknown> = {}) {
        return {
            create: vi.fn().mockResolvedValue("chat-1"),
            appendMessage: vi.fn().mockResolvedValue(undefined),
            get: vi.fn().mockResolvedValue({ name: "Old title", manuallyRenamed: false, messages: [] }),
            renameChat: vi.fn().mockResolvedValue({ name: "New title" }),
            delete: vi.fn(),
            ...overrides
        } as unknown as StorageService<ChatResponse, ChatOptions>;
    }

    it("creates an unnamed placeholder chat on the first send and generates the initial title", async () => {
        vi.stubGlobal("requestAnimationFrame", vi.fn());
        const { createChatName } = await import("../api/core-client");
        const { resyncConversationHistory } = await import("../service/conversationHistory");
        vi.mocked(createChatName).mockResolvedValue("Generated title");
        const dispatch = vi.fn();
        const fetchHistory = vi.fn();
        const storage = makeStorage();

        await makeApiRequest(...baseArgs({ 1: "Question", 2: dispatch, 4: { current: undefined }, 5: storage, 10: fetchHistory }));
        await vi.waitFor(() => expect(createChatName).toHaveBeenCalledTimes(1));

        // Placeholder chat is created immediately with the unnamed title.
        expect(vi.mocked(storage.create).mock.calls[0][0]).toEqual([]);
        expect(vi.mocked(storage.create).mock.calls[0][2]).toEqual(expect.any(String));
        expect(vi.mocked(storage.create).mock.calls[0][3]).toBe("t:components.history.unnamed_chat");
        // The chat becomes active via the id the storage service returned.
        expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "SET_ACTIVE_CHAT", payload: "chat-1" }));
        expect(fetchHistory).toHaveBeenCalled();

        // Initial title generation: no previous turn.
        expect(createChatName).toHaveBeenCalledWith(
            expect.objectContaining({
                conversationId: "chat-1",
                query: "Question",
                systemMessage: "sys",
                language: "de",
                currentTitle: "Old title"
            })
        );
        const titleArgs = vi.mocked(createChatName).mock.calls[0][0];
        expect(titleArgs.previousTurn).toBeUndefined();

        // The generated title replaces the placeholder name.
        await vi.waitFor(() => expect(storage.renameChat).toHaveBeenCalledWith("chat-1", "Generated title"));
        await vi.waitFor(() => expect(fetchHistory).toHaveBeenCalledTimes(3));
        // The history bump after the rename reads fresh server metadata, so a
        // stale in-flight sync cannot overwrite the new title again.
        expect(vi.mocked(resyncConversationHistory).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(fetchHistory).mock.invocationCallOrder.at(-1)!);
    });

    it("regenerates the title on the 2nd turn with the current title and previous turn", async () => {
        vi.stubGlobal("requestAnimationFrame", vi.fn());
        const { createChatName } = await import("../api/core-client");
        vi.mocked(createChatName).mockResolvedValue("Better title");
        const storage = makeStorage();

        await makeApiRequest(
            ...baseArgs({
                0: [{ user: "First question", response: { answer: "First answer" } }],
                4: { current: "chat-1" },
                5: storage
            })
        );
        await vi.waitFor(() => expect(createChatName).toHaveBeenCalledTimes(1));

        expect(storage.appendMessage).toHaveBeenCalled();
        expect(createChatName).toHaveBeenCalledWith(
            expect.objectContaining({
                conversationId: "chat-1",
                currentTitle: "Old title",
                previousTurn: { query: "First question", answer: "First answer" }
            })
        );
        await vi.waitFor(() => expect(storage.renameChat).toHaveBeenCalledWith("chat-1", "Better title"));
    });

    it("regenerates the title on the 4th turn", async () => {
        vi.stubGlobal("requestAnimationFrame", vi.fn());
        const { createChatName } = await import("../api/core-client");
        vi.mocked(createChatName).mockResolvedValue("Fourth turn title");
        const storage = makeStorage();
        const answers = Array.from({ length: 3 }, (_, i) => ({ user: `Q${i}`, response: { answer: `A${i}` } }));

        await makeApiRequest(...baseArgs({ 0: answers, 4: { current: "chat-1" }, 5: storage }));
        await vi.waitFor(() => expect(createChatName).toHaveBeenCalledTimes(1));

        await vi.waitFor(() => expect(storage.renameChat).toHaveBeenCalledWith("chat-1", "Fourth turn title"));
    });

    it.each([[2], [4], [5]])("does not regenerate the title on completed turn %s+1", async (priorTurnCount: number) => {
        vi.stubGlobal("requestAnimationFrame", vi.fn());
        const { createChatName } = await import("../api/core-client");
        const storage = makeStorage();
        const answers = Array.from({ length: priorTurnCount }, (_, i) => ({ user: `Q${i}`, response: { answer: `A${i}` } }));

        await makeApiRequest(...baseArgs({ 0: answers, 4: { current: "chat-1" }, 5: storage }));
        await flushMicrotasks();

        expect(createChatName).not.toHaveBeenCalled();
        expect(storage.renameChat).not.toHaveBeenCalled();
    });

    it("skips title generation for manually renamed chats", async () => {
        vi.stubGlobal("requestAnimationFrame", vi.fn());
        const { createChatName } = await import("../api/core-client");
        const storage = makeStorage({ get: vi.fn().mockResolvedValue({ name: "My title", manuallyRenamed: true, messages: [] }) });

        await makeApiRequest(
            ...baseArgs({
                0: [
                    { user: "Q", response: { answer: "A" } },
                    { user: "Q2", response: { answer: "A2" } }
                ],
                4: { current: "chat-1" },
                5: storage
            })
        );
        await flushMicrotasks();

        expect(createChatName).not.toHaveBeenCalled();
        expect(storage.renameChat).not.toHaveBeenCalled();
    });

    it("silently ignores a failed title generation", async () => {
        vi.stubGlobal("requestAnimationFrame", vi.fn());
        const { createChatName } = await import("../api/core-client");
        vi.mocked(createChatName).mockRejectedValue(new Error("LLM down"));
        const storage = makeStorage();
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

        await makeApiRequest(...baseArgs({ 0: [], 4: { current: undefined }, 5: storage }));
        await vi.waitFor(() => expect(createChatName).toHaveBeenCalledTimes(1));
        await flushMicrotasks();

        expect(storage.renameChat).not.toHaveBeenCalled();
        expect(warnSpy).toHaveBeenCalled();
        warnSpy.mockRestore();
    });

    it("skips the rename when the generated title matches the current one", async () => {
        vi.stubGlobal("requestAnimationFrame", vi.fn());
        const { createChatName } = await import("../api/core-client");
        vi.mocked(createChatName).mockResolvedValue("Old title");
        const storage = makeStorage();

        await makeApiRequest(...baseArgs({ 0: [], 4: { current: undefined }, 5: storage }));
        await vi.waitFor(() => expect(createChatName).toHaveBeenCalledTimes(1));
        await flushMicrotasks();

        expect(storage.renameChat).not.toHaveBeenCalled();
    });

    it("runs only one title generation per chat (in-flight guard)", async () => {
        vi.stubGlobal("requestAnimationFrame", vi.fn());
        const { createChatName } = await import("../api/core-client");
        const pending = deferred<string>();
        vi.mocked(createChatName).mockImplementation(() => pending.promise);
        const storage = makeStorage();
        const fetchHistory = vi.fn();

        // First send: chat created, initial title generation starts and stays pending.
        await makeApiRequest(...baseArgs({ 2: vi.fn(), 4: { current: undefined }, 5: storage, 10: fetchHistory }));

        // Second send on the same chat reaches the 2nd turn while the first
        // title generation is still running: the in-flight guard skips it.
        const answers = [
            { user: "Q", response: { answer: "A" } },
            { user: "Q2", response: { answer: "A2" } }
        ];
        await makeApiRequest(...baseArgs({ 0: answers, 4: { current: "chat-1" }, 5: storage, 10: fetchHistory }));
        await flushMicrotasks();

        expect(createChatName).toHaveBeenCalledTimes(1);

        // Once the pending generation finishes, the guard is released and the
        // next eligible turn may generate again.
        pending.resolve("Final title");
        await flushMicrotasks();
        expect(storage.renameChat).toHaveBeenCalledWith("chat-1", "Final title");

        vi.mocked(createChatName).mockResolvedValue("Another title");
        const answers2 = [...answers, { user: "Q3", response: { answer: "A3" } }];
        await makeApiRequest(...baseArgs({ 0: answers2, 4: { current: "chat-1" }, 5: storage, 10: fetchHistory }));
        await flushMicrotasks();
        await vi.waitFor(() => expect(createChatName).toHaveBeenCalledTimes(2));
    });

    it("generates the title from the complete answer after the user has switched to another chat", async () => {
        vi.stubGlobal("requestAnimationFrame", vi.fn());
        const { createChatName } = await import("../api/core-client");
        vi.mocked(createChatName).mockResolvedValue("Generated title");
        const storage = makeStorage();
        const fetchHistory = vi.fn();
        let requestCurrent = true;
        mockRunBehavior = async handlers => {
            handlers.onTextMessageContentEvent({ event: { delta: "first half, " } });
            requestCurrent = false;
            fetchHistory.mockClear();
            handlers.onTextMessageContentEvent({ event: { delta: "second half" } });
            handlers.onRunFinishedEvent({ event: { usage: [] } });
        };

        await makeApiRequest(...baseArgs({ 5: storage, 10: fetchHistory, 22: () => requestCurrent }));

        await vi.waitFor(() => expect(fetchHistory).toHaveBeenCalledTimes(1));
        expect(createChatName).toHaveBeenCalledWith(expect.objectContaining({ query: "Question", answer: "first half, second half" }));
        expect(storage.renameChat).toHaveBeenCalledWith("chat-1", "Generated title");
    });

    it("stores a title that was requested before the user switched to another chat", async () => {
        vi.stubGlobal("requestAnimationFrame", vi.fn());
        const { createChatName } = await import("../api/core-client");
        const pending = deferred<string>();
        vi.mocked(createChatName).mockImplementation(() => pending.promise);
        const storage = makeStorage();
        let requestCurrent = true;

        await makeApiRequest(...baseArgs({ 5: storage, 22: () => requestCurrent }));
        await vi.waitFor(() => expect(createChatName).toHaveBeenCalledTimes(1));
        requestCurrent = false;
        pending.resolve("Generated title");

        await vi.waitFor(() => expect(storage.renameChat).toHaveBeenCalledWith("chat-1", "Generated title"));
    });

    it.each(["t:components.history.unnamed_chat", "New Chat"])("does not send the placeholder %s as the current title", async name => {
        vi.stubGlobal("requestAnimationFrame", vi.fn());
        const { createChatName } = await import("../api/core-client");
        vi.mocked(createChatName).mockResolvedValue("Generated title");

        await makeApiRequest(...baseArgs({ 5: makeStorage({ get: vi.fn().mockResolvedValue({ name, messages: [] }) }) }));

        await vi.waitFor(() => expect(createChatName).toHaveBeenCalledWith(expect.objectContaining({ currentTitle: undefined })));
    });

    describe("canvas adoption wiring", () => {
        const adoptArgs = (wiring: unknown, ref: { current: unknown }, storage: StorageService<ChatResponse, ChatOptions>): MakeApiRequestArgs =>
            baseArgs({ 1: "Question", 2: vi.fn(), 4: ref, 5: storage, 9: { current: false }, 20: wiring });

        it("captures the canvas content before the placeholder creation is awaited and announces the adoption after it", async () => {
            vi.stubGlobal("requestAnimationFrame", vi.fn());
            const wiring = {
                getCanvasState: vi.fn(() => null),
                capturePreChatDraft: vi.fn(),
                adoptNewConversation: vi.fn(),
                onStreamEvent: vi.fn(),
                onRunStarted: vi.fn(),
                onRunFinished: vi.fn()
            };
            const { promise: createPending, resolve: resolveCreate } = deferred<string>();
            const storage = makeStorage({ create: vi.fn().mockReturnValue(createPending) });

            const request = makeApiRequest(...adoptArgs(wiring, { current: undefined }, storage));
            await flushMicrotasks();

            expect(wiring.capturePreChatDraft).toHaveBeenCalledTimes(1);
            expect(wiring.adoptNewConversation).not.toHaveBeenCalled();

            resolveCreate("chat-1");
            await request;
            expect(wiring.adoptNewConversation).toHaveBeenCalledTimes(1);
        });

        it("does not announce the adoption when the user selects another chat during placeholder creation", async () => {
            vi.stubGlobal("requestAnimationFrame", vi.fn());
            const wiring = {
                getCanvasState: vi.fn(() => null),
                capturePreChatDraft: vi.fn(),
                adoptNewConversation: vi.fn(),
                onStreamEvent: vi.fn(),
                onRunStarted: vi.fn(),
                onRunFinished: vi.fn()
            };
            const { promise: createPending, resolve: resolveCreate } = deferred<string>();
            const storage = makeStorage({ create: vi.fn().mockReturnValue(createPending) });
            const ref = { current: undefined as unknown };

            const request = makeApiRequest(...adoptArgs(wiring, ref, storage));
            await flushMicrotasks();
            expect(wiring.capturePreChatDraft).toHaveBeenCalledTimes(1);

            ref.current = "chat-b";
            resolveCreate("chat-1");
            await request;

            expect(wiring.adoptNewConversation).not.toHaveBeenCalled();
            // The placeholder is still activated so the sidebar shows it.
            expect(vi.mocked(storage.create)).toHaveBeenCalledTimes(1);
        });

        it("discards a placeholder if the chat is reset while it is being created", async () => {
            vi.stubGlobal("requestAnimationFrame", vi.fn());
            const wiring = {
                getCanvasState: vi.fn(() => null),
                capturePreChatDraft: vi.fn(),
                adoptNewConversation: vi.fn(),
                onStreamEvent: vi.fn(),
                onRunStarted: vi.fn(),
                onRunFinished: vi.fn()
            };
            const { promise: createPending, resolve: resolveCreate } = deferred<string>();
            const storage = makeStorage({ create: vi.fn().mockReturnValue(createPending) });
            const activeChatRef = { current: undefined as string | undefined };
            const dispatch = vi.fn();
            const fetchHistory = vi.fn();
            let requestCurrent = true;
            const isRequestCurrent = vi.fn(() => requestCurrent);
            const runCount = mockRunInputs.length;

            const request = makeApiRequest(
                ...baseArgs({
                    1: "Question",
                    2: dispatch,
                    4: activeChatRef,
                    5: storage,
                    10: fetchHistory,
                    20: wiring,
                    22: isRequestCurrent
                })
            );
            await flushMicrotasks();

            requestCurrent = false;
            resolveCreate("chat-1");
            await request;

            expect(isRequestCurrent).toHaveBeenCalled();
            expect(storage.delete).toHaveBeenCalledWith("chat-1");
            expect(activeChatRef.current).toBeUndefined();
            expect(wiring.adoptNewConversation).not.toHaveBeenCalled();
            expect(dispatch).not.toHaveBeenCalled();
            expect(fetchHistory).not.toHaveBeenCalled();
            expect(mockRunInputs).toHaveLength(runCount);
        });

        it("ignores stream callbacks and persistence after the request loses conversation ownership", async () => {
            vi.stubGlobal("requestAnimationFrame", vi.fn());
            const dispatch = vi.fn();
            const fetchHistory = vi.fn();
            const onAgUiEvent = vi.fn();
            const onRunActivityChange = vi.fn();
            const onLoadingChange = vi.fn();
            const wiring = {
                getCanvasState: vi.fn(() => null),
                capturePreChatDraft: vi.fn(),
                adoptNewConversation: vi.fn(),
                onStreamEvent: vi.fn(),
                onRunStarted: vi.fn(),
                onRunFinished: vi.fn()
            };
            const storage = makeStorage();
            const activeChatRef = { current: undefined as string | undefined };
            const run = deferred<void>();
            let handlers: AgentHandlers | undefined;
            let requestCurrent = true;
            const isRequestCurrent = () => requestCurrent;
            mockRunBehavior = async currentHandlers => {
                handlers = currentHandlers;
                await run.promise;
            };

            const request = makeApiRequest(
                ...baseArgs({
                    2: dispatch,
                    4: activeChatRef,
                    5: storage,
                    10: fetchHistory,
                    16: onLoadingChange,
                    18: onAgUiEvent,
                    19: onRunActivityChange,
                    20: wiring,
                    22: isRequestCurrent
                })
            );
            await flushMicrotasks();
            expect(handlers).toBeDefined();
            expect(activeChatRef.current).toBe("chat-1");

            handlers!.onTextMessageContentEvent({ event: { delta: "answer before reset" } });

            // Simulate New Chat after the placeholder was adopted and a buffered
            // stream update was scheduled, before the next event arrives.
            requestCurrent = false;
            activeChatRef.current = undefined;
            dispatch.mockClear();
            fetchHistory.mockClear();
            onLoadingChange.mockClear();
            onAgUiEvent.mockClear();
            onRunActivityChange.mockClear();

            mockAgentObserver?.onEvent({ event: { type: EventType.RUN_STARTED } });
            handlers!.onTextMessageContentEvent({ event: { delta: "stale answer" } });
            handlers!.onRunFinishedEvent({ event: { usage: [] } });
            await new Promise(resolve => setTimeout(resolve, 120));
            run.resolve();
            await request;
            await flushMicrotasks();

            expect(dispatch).not.toHaveBeenCalled();
            expect(storage.appendMessage).not.toHaveBeenCalled();
            expect(fetchHistory).not.toHaveBeenCalled();
            expect(onLoadingChange).not.toHaveBeenCalled();
            expect(onAgUiEvent).not.toHaveBeenCalled();
            expect(onRunActivityChange).not.toHaveBeenCalled();
            expect(wiring.onRunStarted).not.toHaveBeenCalled();
            expect(wiring.onRunFinished).not.toHaveBeenCalled();
        });

        it("cleans up a failed first conversation without changing the chat after reset", async () => {
            vi.stubGlobal("requestAnimationFrame", vi.fn());
            const { deleteConversationApi } = await import("../api/conversations-client");
            vi.mocked(deleteConversationApi).mockClear();
            const dispatch = vi.fn();
            const fetchHistory = vi.fn();
            const storage = makeStorage();
            const activeChatRef = { current: undefined as string | undefined };
            const run = deferred<void>();
            let handlers: AgentHandlers | undefined;
            let requestCurrent = true;
            mockRunBehavior = async currentHandlers => {
                handlers = currentHandlers;
                await run.promise;
            };

            const request = makeApiRequest(
                ...baseArgs({
                    2: dispatch,
                    4: activeChatRef,
                    5: storage,
                    10: fetchHistory,
                    22: () => requestCurrent
                })
            );
            await flushMicrotasks();
            expect(handlers).toBeDefined();
            const chatId = activeChatRef.current!;
            expect(isConversationRunning(chatId)).toBe(true);

            requestCurrent = false;
            activeChatRef.current = undefined;
            dispatch.mockClear();
            fetchHistory.mockClear();
            handlers!.onRunErrorEvent({ event: { message: "provider failed" } });
            run.resolve();
            await request;
            expect(isConversationRunning(chatId)).toBe(false);

            expect(deleteConversationApi).toHaveBeenCalledTimes(1);
            expect(storage.delete).toHaveBeenCalledWith(vi.mocked(storage.create).mock.calls[0][2]);
            expect(dispatch).not.toHaveBeenCalled();
            expect(fetchHistory).toHaveBeenCalledTimes(1);
        });

        it("keeps a failed first conversation running until it is deleted", async () => {
            vi.stubGlobal("requestAnimationFrame", vi.fn());
            const { deleteConversationApi } = await import("../api/conversations-client");
            const deletion = deferred<void>();
            vi.mocked(deleteConversationApi)
                .mockClear()
                .mockImplementationOnce(() => deletion.promise);
            const activeChatRef = { current: undefined as string | undefined };
            mockRunBehavior = async handlers => handlers.onRunErrorEvent({ event: { message: "provider failed" } });

            const outcome = makeApiRequest(...baseArgs({ 4: activeChatRef, 5: makeStorage() })).then(
                () => "resolved",
                () => "rejected"
            );
            await vi.waitFor(() => expect(deleteConversationApi).toHaveBeenCalled());
            await new Promise(resolve => setTimeout(resolve, 0));
            const chatId = activeChatRef.current!;
            expect(isConversationRunning(chatId)).toBe(true);

            deletion.resolve();

            expect(await outcome).toBe("rejected");
            expect(isConversationRunning(chatId)).toBe(false);
            expect(deleteConversationApi).toHaveBeenCalledTimes(1);
        });

        it("sends the canvas that was present before placeholder creation", async () => {
            vi.stubGlobal("requestAnimationFrame", vi.fn());
            const outgoingCanvas = { content: "# outgoing", selection: null };
            const wiring = {
                getCanvasState: vi.fn(() => outgoingCanvas),
                onStreamEvent: vi.fn(),
                onRunStarted: vi.fn(),
                onRunFinished: vi.fn()
            };
            const { promise: createPending, resolve: resolveCreate } = deferred<string>();
            const storage = makeStorage({ create: vi.fn().mockReturnValue(createPending) });

            const request = makeApiRequest(...adoptArgs(wiring, { current: undefined }, storage));
            await flushMicrotasks();
            wiring.getCanvasState.mockReturnValue({ content: "# later", selection: null });
            resolveCreate("chat-1");
            await request;

            expect(mockRunInputs.at(-1)?.forwardedProps).toEqual(expect.objectContaining({ mucgpt: expect.objectContaining({ canvas: outgoingCanvas }) }));
        });
    });
});
