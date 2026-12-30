import { RefObject, Dispatch, SetStateAction } from "react";
import i18next from "i18next";
import { DBMessage, StorageService } from "../service/storage";
import { DBObject } from "../service/storage";
import { ChatMessage, ChatOptions } from "./chat/Chat";
import { ChatRequest, ChatResponse, CanvasState, ChatTurn, DataSource, Model } from "../api";
import type { PreChatDraftCapture } from "../hooks/useCanvasController";
import { ToolStatus } from "../utils/ToolStreamHandler";

import language from "react-syntax-highlighter/dist/esm/languages/hljs/1c";
import { AssistantStorageService } from "../service/assistantstorage";
import { v4 as uuid } from "uuid";
import { createChatName, mucgptForwardedProps, MucgptAgUiAgent } from "../api/core-client";
import type { AgentSubscriber } from "@ag-ui/client";
import { EventType, type BaseEvent, type CustomEvent, type ResumeEntry } from "@ag-ui/core";
import { applyToolDecisions, initialRunActivity, reduceRunActivity, type RunActivity } from "../utils/agUiActivity";
import { isCanvasToolCall, parseCanvasStreamEvent, type CanvasStreamEvent } from "../utils/canvasStream";
import { buildToolApprovalResume, toToolApprovalRequests, type ToolApprovalHandler } from "../utils/toolApproval";
import { fromAgUiRunError, ChatProviderError } from "../utils/providerError";
import { deleteConversationApi } from "../api/conversations-client";
import { resyncConversationHistory } from "../service/conversationHistory";
import { trackConversationRun } from "../service/conversationRuns";
import { bindImageApprovals, flushPendingImageApprovals } from "../components/MarkdownRenderer/imageApprovals";
import { scrollIntoNearestContainer } from "../utils/scrollIntoNearestContainer";
import { getConversationActionCapabilities } from "../utils/conversationActions";

/**
 * @fileoverview Chat page helper functions for managing chat state, API requests, and user interactions.
 * This module provides utilities for setting up chat storage, handling chat operations like deletion and regeneration,
 * and managing streaming API requests with tool execution support.
 */

/**
 * Initializes the chat store by loading the most recent chat from storage.
 * Sets up the initial state including loading the newest chat messages and setting the active chat.
 *
 * @param error - Current error state, will be cleared if present
 * @param setError - Function to update error state
 * @param setIsLoading - Function to update loading state
 * @param storageService - Service for managing chat storage operations
 * @param setAnswers - Function to update the chat messages/answers array
 * @param answers - Current array of chat messages
 * @param lastQuestionRef - Reference to store the last user question
 * @param setActiveChat - Function to set the currently active chat ID
 */
export async function setupStore(
    error: unknown,
    setError: Dispatch<unknown>,
    setIsLoading: Dispatch<boolean>,
    storageService: StorageService<any, any>,
    setAnswers: (answers: ChatMessage[]) => void,
    answers: any[],
    lastQuestionRef: RefObject<string>,
    setActiveChat: (id: string | undefined) => void
) {
    // Clear any existing errors
    if (error) {
        setError(undefined);
    }

    // Show loading state while fetching data
    setIsLoading(true);

    // Load the most recent chat from storage
    const existingData = await storageService.getNewestChat();
    if (existingData) {
        const messages = existingData.messages;
        // Append existing messages to current answers array
        setAnswers([...answers.concat(messages)]);
        // Set the last question reference for UI state management
        lastQuestionRef.current = messages.length > 0 ? messages[messages.length - 1].user : "";
        // Set this chat as the active one
        setActiveChat(existingData.id);
    }

    // Hide loading state
    setIsLoading(false);
}

/**
 * Handles the deletion of a chat conversation.
 * Removes the chat from storage and resets the UI state to show no active chat.
 *
 * @param id - The ID of the chat to delete. If undefined, the function returns early
 * @param lastQuestionRef - Reference to store the last user question, will be cleared
 * @param error - Current error state, will be cleared if present
 * @param setError - Function to update error state
 * @param storageService - Service for managing chat storage operations
 * @param setAnswers - Function to clear the chat messages array
 * @param setActiveChat - Function to clear the active chat ID
 */
export function handleDeleteChat(
    id: string | undefined,
    lastQuestionRef: RefObject<string>,
    error: unknown,
    setError: Dispatch<unknown>,
    storageService: StorageService<any, any>,
    setAnswers: (answers: ChatMessage[]) => void,
    setActiveChat: (id: string | undefined) => void
) {
    // Exit early if no chat ID is provided
    if (!id) return;

    // Clear the last question reference
    lastQuestionRef.current = "";

    // Clear any existing errors
    if (error) {
        setError(undefined);
    }

    // Delete the chat from storage
    storageService.delete(id);

    // Clear the UI state
    setAnswers([]);
    setActiveChat(undefined);
}
/**
 * Handles rolling back the chat conversation to a specific message index.
 * Removes all messages after the specified index and updates the UI state accordingly.
 * If no messages remain after rollback, the entire chat is deleted.
 *
 * @param index - The index of the message to rollback to (all messages after this will be removed)
 * @param activeChat - The ID of the currently active chat
 * @param dispatch - Function to dispatch state updates
 * @param storageService - Service for managing chat storage operations
 * @param lastQuestionRef - Reference to store the last user question
 * @param setQuestion - Function to update the current question input
 * @param clearChat - Function to clear the entire chat UI
 * @param fetchHistory - Optional function to refresh the chat history list
 */
export async function handleRollback(
    index: number,
    activeChat: string,
    dispatch: Dispatch<any>,
    storageService: StorageService<any, any>,
    lastQuestionRef: RefObject<string>,
    setQuestion: Dispatch<SetStateAction<string>>,
    clearChat: () => void,
    fetchHistory?: () => unknown | Promise<unknown>,
    onLastQuestionChange?: (question: string) => void
): Promise<void> {
    // Exit early if no active chat is selected
    if (!activeChat) return;

    // Rollback messages in storage and update UI state
    const result = await storageService.rollbackMessage(index, activeChat, setQuestion);
    if (!result) return;

    if (result.messages.length > 0) {
        // Update the chat with remaining messages
        dispatch({ type: "SET_ANSWERS", payload: result.messages });
        // Update the last question reference
        lastQuestionRef.current = result.messages[result.messages.length - 1].user;
        onLastQuestionChange?.(lastQuestionRef.current);
    } else {
        // No messages left - clear the chat and delete it from storage
        clearChat();
        await storageService.delete(result.id ?? "");
        // Refresh the history list if callback is provided
        await fetchHistory?.();
    }
}

/**
 * Handles regenerating the last assistant response in a chat conversation.
 * For stateless requests, removes the last local message and resends its question.
 * Persisted requests return before side effects because local edits cannot rewind a checkpoint.
 *
 * @param answers - Current array of chat messages
 * @param dispatch - Function to dispatch state updates
 * @param activeChat - The ID of the currently active chat
 * @param storageService - Service for managing chat storage operations
 * @param systemPrompt - The system prompt to use for the API call
 * @param callApi - Function to make the API call with question and system prompt
 * @param isLoadingRef - Reference to track loading state
 * @param persist - Request persistence mode; persisted checkpoints cannot be rewound by local edits
 */
export async function handleRegenerate(
    answers: any[],
    dispatch: Dispatch<any>,
    activeChat: string,
    storageService: StorageService<any, any>,
    systemPrompt: string,
    callApi: (question: string, ...args: any[]) => Promise<unknown>,
    isLoadingRef: RefObject<boolean>,
    persist: boolean = true
) {
    if (!getConversationActionCapabilities(persist).canRegenerate || answers.length === 0) return;

    // Remove the last message from storage
    await storageService.popMessage(activeChat);

    // Create a copy of answers and remove the last entry
    const lastAnswersCopy = [...answers];
    const lastAnswer = lastAnswersCopy.pop();

    // Set loading state
    isLoadingRef.current = true;

    if (lastAnswer) {
        // Update UI to show answers without the last response
        dispatch({ type: "SET_ANSWERS", payload: lastAnswersCopy });

        // Add a delay to ensure state updates are synchronized before making the API call
        setTimeout(() => {
            callApi(lastAnswer.user, systemPrompt);
        }, 0);
    }
}

/**
 * Canvas integration for one chat request: the current
 * canvas state is attached to the request, and "Canvas" stream events plus the run
 * lifecycle are routed into the canvas controller.
 */
export interface CanvasWiring {
    /** Current canvas state; null when the canvas is closed or empty */
    getCanvasState: () => CanvasState | null;
    /** Synchronously before the request is built: settles a pending canvas
     * review (approval default), so the agent always works with reviewed text
     * and the reviewed content is part of the captured canvas state. */
    settleCanvasReview?: () => void;
    /** Configured editor limit (canvas_editor_max_chars): bounds the canvas
     * stream-event payload guard, since the backend tools accept content up to
     * the configured CANVAS_CONTENT_MAX_CHARS. */
    streamContentLimit: number;
    /** Applies one streamed canvas chunk (STARTED/APPEND/UPDATE) into the editor */
    onStreamEvent: (event: CanvasStreamEvent) => void;
    /** RUN_STARTED: lock the editor (reviews were settled when the message was
     * submitted; the write baseline is stored with the first content event) */
    onRunStarted: () => void;
    /** RUN_FINISHED/RUN_ERROR: turn written canvas content into review markup and unlock */
    onRunFinished: () => void;
    /** Synchronously at a fresh conversation's first request: captures the
     * current canvas content for the failed-request draft recovery, before
     * any await could replace the editor with another chat's content.
     * Absent for non-persisted requests (previews) and tests. */
    capturePreChatDraft?: () => PreChatDraftCapture;
    /** Right before a fresh conversation's id assignment: the captured canvas
     * content is adopted into it, so the controller must not treat the
     * assignment as a conversation switch. Absent for non-persisted requests
     * (previews) and tests. */
    adoptNewConversation?: (capture: PreChatDraftCapture | undefined) => void;
    /** A fresh conversation's first request failed and it is discarded:
     * re-arms the pre-chat canvas draft so the content survives the following
     * conversation reset. Absent for non-persisted requests (previews) and
     * tests. */
    savePreChatDraft?: (capture: PreChatDraftCapture | undefined) => void;
}

/** A completed turn used as extra context when regenerating a chat title. */
interface TitleContextTurn {
    query: string;
    answer: string;
}

/**
 * Titles are generated on completed turns 1, 2, 4, 8, ... . This keeps title
 * generation frequent early in a conversation while reducing calls over time.
 */
const isChatTitleGenerationTurn = (completedTurns: number): boolean => completedTurns > 0 && (completedTurns & (completedTurns - 1)) === 0;

/** Chat ids whose title generation is currently running; guards against duplicate LLM calls. */
const titleGenerationInFlight = new Set<string>();

/**
 * Generates a chat title for the given chat and persists it locally. The server
 * side title is persisted by the chat-title endpoint itself.
 *
 * Skips when:
 * - a title generation for this chat is already running (in-flight guard),
 * - the user renamed the chat manually,
 * - the generated title matches the current one.
 *
 * Failures are logged and silently ignored, never surfaced to the user.
 */
async function generateAndStoreChatTitle(params: {
    storageService: StorageService<any, any>;
    chatId: string;
    conversationId: string;
    question: string;
    answer: string;
    systemMessage: string;
    previousTurn?: TitleContextTurn;
    isRequestCurrent?: () => boolean;
    onRenamed?: () => void;
}): Promise<void> {
    const isCurrent = () => params.isRequestCurrent?.() ?? true;
    if (!isCurrent()) return;
    if (titleGenerationInFlight.has(params.chatId)) {
        return;
    }
    titleGenerationInFlight.add(params.chatId);
    try {
        const stored = await params.storageService.get(params.chatId);
        if (!isCurrent() || stored?.manuallyRenamed) {
            return;
        }
        const chatName = await createChatName({
            conversationId: params.conversationId,
            query: params.question,
            answer: params.answer,
            systemMessage: params.systemMessage,
            language: i18next.resolvedLanguage ?? i18next.language,
            currentTitle: stored?.name,
            previousTurn: params.previousTurn
        });
        if (!isCurrent()) return;
        const latestStored = await params.storageService.get(params.chatId);
        if (!isCurrent() || latestStored?.manuallyRenamed) {
            return;
        }
        if (!chatName || chatName === stored?.name || chatName === latestStored?.name) {
            return;
        }
        const renamed = await params.storageService.renameChat(params.chatId, chatName);
        if (renamed && isCurrent()) {
            // A metadata sync that started before the server-side title landed
            // holds a stale snapshot and would overwrite the local rename; a
            // drained, fresh sync re-reads the server title before the history
            // bump reloads the sidebar.
            await resyncConversationHistory().catch(error => console.warn("Failed to resync conversation history after chat rename:", error));
            if (isCurrent()) params.onRenamed?.();
        }
    } catch (error) {
        console.warn("Failed to generate chat title:", error);
    } finally {
        titleGenerationInFlight.delete(params.chatId);
    }
}

/**
 * Makes a streaming API request to the chat service and handles the response.
 * Processes Server-Sent Events (SSE) stream, handles tool calls, and updates the UI in real-time.
 * Also manages chat storage and history.
 *
 * @param answers - Current array of chat messages
 * @param question - The user's question/input
 * @param dispatch - Function to dispatch state updates
 * @param LLM - Language model configuration object
 * @param activeChatRef - Reference to the currently active chat ID
 * @param storageService - Service for managing chat storage operations
 * @param options - Chat configuration options (temperature, max tokens, etc.)
 * @param askResponse - Base response object to build upon
 * @param chatMessageStreamEnd - Reference to DOM element for auto-scrolling
 * @param isLoadingRef - Reference to track loading state
 * @param fetchHistory - Optional function to refresh the chat history list
 * @param assistant_id - Optional assistant ID for assistant-specific chat storage
 * @param enabled_tools - Optional array of enabled tool names
 * @param onToolStatusUpdate - Optional callback for tool status updates
 * @param persist - When false, the answer is streamed and rendered but never written to
 *                  storage, the history list or the backend. Used by the ephemeral assistant preview chat.
 */
export const makeApiRequest = async (
    answers: any[],
    question: string,
    dispatch: Dispatch<any>,
    LLM: Model,
    activeChatRef: RefObject<string | undefined>,
    storageService: StorageService<any, any>,
    options: ChatOptions,
    askResponse: ChatResponse,
    chatMessageStreamEnd: RefObject<HTMLDivElement | null>,
    isLoadingRef: RefObject<boolean>,
    fetchHistory?: () => void,
    assistant_id?: string,
    enabled_tools?: string[],
    onToolStatusUpdate?: (statuses: ToolStatus[]) => void,
    data_sources?: DataSource[],
    answerTopRef?: RefObject<HTMLElement | null>,
    onLoadingChange?: (isLoading: boolean) => void,
    persist: boolean = true,
    onAgUiEvent?: (event: BaseEvent) => void,
    onRunActivityChange?: (activity: RunActivity) => void,
    canvasWiring?: CanvasWiring,
    onToolApproval?: ToolApprovalHandler,
    /** Returns false once this request no longer owns the active conversation. */
    isRequestCurrent?: () => boolean
) => {
    const isRequestOwned = () => isRequestCurrent?.() ?? true;
    // Create conversation history for the API request
    const history: ChatTurn[] = answers.map((a: { user: any; response: { answer: any } }) => ({ user: a.user, assistant: a.response.answer }));

    // Reuse the active chat id when continuing. For assistant chats, the local
    // storage key includes the assistant prefix, but the backend conversation id
    // should stay stable as the plain chat UUID portion.
    const conversationId = activeChatRef.current
        ? assistant_id
            ? activeChatRef.current.slice(AssistantStorageService.GENERATE_BOT_CHAT_PREFIX(assistant_id).length)
            : activeChatRef.current
        : uuid();
    // The backend creates history metadata before the first turn runs. If that
    // first persisted turn fails, it would otherwise remain as an orphaned
    // "New Chat" and a later attempt would create a second conversation.
    const isNewPersistedConversation = persist && !activeChatRef.current;
    // The local storage key for a new conversation (assistant chats keep the
    // assistant-prefixed key while the backend conversation id stays the plain UUID).
    const newChatLocalId = isNewPersistedConversation
        ? assistant_id
            ? AssistantStorageService.GENERATE_BOT_CHAT_ID(assistant_id, conversationId)
            : conversationId
        : undefined;

    let preChatDraftCapture: PreChatDraftCapture | undefined;
    // Placeholder creation is asynchronous. Preserve the outgoing canvas for
    // this first turn before it can be replaced by a chat selection.
    const freshConversationCanvas = newChatLocalId ? (canvasWiring?.getCanvasState() ?? undefined) : undefined;
    if (newChatLocalId) {
        // Capture the canvas content synchronously: a chat selection during
        // the await below must not end up in the recovery capture.
        preChatDraftCapture = canvasWiring?.capturePreChatDraft?.();
        // Create the chat right away with an unnamed placeholder title so it is
        // visible in the sidebar and header while the first answer streams.
        // The generated title replaces the placeholder once the turn completes.
        const placeholderId = await storageService.create([], options, newChatLocalId, i18next.t("components.history.unnamed_chat"), false);
        if (!isRequestOwned()) {
            if (placeholderId) await storageService.delete(placeholderId);
            return;
        }
        if (placeholderId) {
            // The id assignment below adopts the captured canvas content. Only
            // announced while the pre-chat state survived the await: a
            // selection during placeholder creation belongs to another
            // conversation and must not be adopted.
            if (!activeChatRef.current) canvasWiring?.adoptNewConversation?.(preChatDraftCapture);
            activeChatRef.current = placeholderId;
            dispatch({ type: "SET_ACTIVE_CHAT", payload: placeholderId });
            fetchHistory?.();
        }
    }

    // Pin local persistence to this request's conversation. `activeChatRef`
    // is shared with page navigation and must not retarget an old stream.
    const requestChatId = activeChatRef.current;

    // Pending canvas reviews are settled with the submit, before the fresh
    // capture: the new-conversation path awaits the placeholder creation while
    // the old conversation's review controls stay live, and the capture must
    // already hold the settled text for the request to match the canvas.
    canvasWiring?.settleCanvasReview?.();

    /** Discards an orphaned first persisted conversation after a failed turn. */
    const cleanupFailedConversation = async () => {
        if (isNewPersistedConversation) {
            // The discarded turn must not take canvas content typed before the
            // conversation existed with it: re-arm the pre-chat draft from the
            // still-current editor, so the conversation reset below restores
            // it as an unpersisted draft.
            if (isRequestOwned()) canvasWiring?.savePreChatDraft?.(preChatDraftCapture);
            let serverConversationDeleted = false;
            try {
                await deleteConversationApi(conversationId);
                serverConversationDeleted = true;
            } catch (cleanupError) {
                console.error("Failed to clean up the failed conversation on the server:", cleanupError);
            }
            if (serverConversationDeleted) {
                const localId = assistant_id ? AssistantStorageService.GENERATE_BOT_CHAT_ID(assistant_id, conversationId) : conversationId;
                let localConversationDeleted = false;
                try {
                    await storageService.delete(localId);
                    localConversationDeleted = true;
                } catch (cleanupError) {
                    console.error("Failed to clean up the failed conversation locally:", cleanupError);
                }
                if (localConversationDeleted && isRequestOwned() && activeChatRef.current === localId) {
                    activeChatRef.current = undefined;
                    dispatch({ type: "SET_ACTIVE_CHAT", payload: undefined });
                }
            }
            // A successful cleanup changes the shared history list, so refresh
            // it even if the failed request was reset while cleanup ran.
            if (isRequestOwned() || serverConversationDeleted) {
                try {
                    await fetchHistory?.();
                } catch (cleanupError) {
                    console.error("Failed to refresh history after a failed new conversation:", cleanupError);
                }
            }
        }
    };

    const abortRequest = async (error: unknown): Promise<never> => {
        await cleanupFailedConversation();
        throw error;
    };

    const normalizeTransportError = (error: unknown): unknown => {
        if (!error || typeof error !== "object" || !("status" in error) || !("payload" in error)) {
            return error;
        }

        const transportError = error as { status: unknown; payload: unknown };
        if (typeof transportError.status !== "number") return error;

        const payload = transportError.payload;
        if (payload && typeof payload === "object" && !Array.isArray(payload)) {
            return { ...payload, status_code: transportError.status };
        }

        return {
            detail: typeof payload === "string" ? payload : error instanceof Error ? error.message : String(payload),
            status_code: transportError.status
        };
    };

    if (persist) {
        // The backend row exists from this turn on: bind the image decision
        // store to the conversation so decisions issued before the next
        // reopen are persisted immediately.
        bindImageApprovals(conversationId);
    }

    // Build the API request object
    const request: ChatRequest = {
        history: [...history, { user: question, assistant: undefined }],
        shouldStream: true, // Enable streaming for real-time responses
        language: language,
        creativity: options.creativity,
        system_message: options.system ?? "",
        model: LLM.id,
        enabled_tools: enabled_tools && enabled_tools.length > 0 ? enabled_tools : undefined,
        assistant_id: assistant_id,
        conversation_id: conversationId,
        persist,
        data_sources: data_sources && data_sources.length > 0 ? data_sources : undefined,
        canvas: isNewPersistedConversation ? freshConversationCanvas : (canvasWiring?.getCanvasState() ?? undefined),
        document_ids: options.document_ids
    };

    // Initialize token counters for usage tracking
    let user_tokens = 0;
    let cache_read_tokens = 0;
    let streamed_tokens = 0;
    let context_tokens: number | undefined;

    const activeToolStatuses: ToolStatus[] = [];
    let runActivity: RunActivity = { ...initialRunActivity, startedAt: Date.now() };
    const activitySteps = () => (runActivity.steps.length > 0 ? runActivity.steps : undefined);
    let runStarted = false;
    let runTerminal = false;

    // Add an empty initial message to the chat
    const initialMessage = {
        user: question,
        response: { ...askResponse }
    };
    let initialMessageAdded = false;
    const showInitialMessage = () => {
        if (initialMessageAdded || !isRequestOwned()) return;
        initialMessageAdded = true;
        isLoadingRef.current = false;
        onLoadingChange?.(false);
        dispatch({ type: "ADD_ANSWER", payload: initialMessage });
    };

    // Ensure the currently generating answer placeholder is brought into view
    // immediately after submit. We retry because the ref may not be attached
    // on the first frame right after dispatch.
    const scrollToCurrentGeneration = () => {
        if (!isRequestOwned()) return;
        if (answerTopRef?.current) {
            scrollIntoNearestContainer(answerTopRef.current, { block: "start" });
            return;
        }

        scrollIntoNearestContainer(chatMessageStreamEnd.current);
    };

    requestAnimationFrame(() => {
        scrollToCurrentGeneration();
        requestAnimationFrame(scrollToCurrentGeneration);
        setTimeout(scrollToCurrentGeneration, 120);
    });

    // Buffer management for optimized UI updates
    let textBuffer = ""; // Accumulates regular text content
    let updateTimer: ReturnType<typeof setTimeout> | null = null; // Debounces UI updates
    let includeActiveToolsInUpdate = false; // Tracks whether tool statuses need to be sent in the next update
    const scheduleUpdate = () => {
        if (!isRequestOwned() || updateTimer) return;
        updateTimer = setTimeout(() => {
            const timerToClear = updateTimer;
            if (timerToClear) {
                clearTimeout(timerToClear);
                updateTimer = null;
            }
            if (!isRequestOwned()) return;

            const updatedResponse = {
                ...askResponse,
                answer: textBuffer,
                tokens: streamed_tokens,
                user_tokens: user_tokens,
                activeTools: includeActiveToolsInUpdate ? activeToolStatuses : undefined,
                activitySteps: activitySteps()
            };

            const updatedMessage = { user: question, response: updatedResponse };
            dispatch({ type: "UPDATE_LAST_ANSWER", payload: updatedMessage });
            includeActiveToolsInUpdate = false;

            requestAnimationFrame(() => {
                if (isRequestOwned()) scrollIntoNearestContainer(chatMessageStreamEnd.current);
            });
        }, 100);
    };

    {
        let runError: ChatProviderError | undefined;
        // Tool progress is shown through the run activity (loading indicator and answer steps), not toasts.
        if (isRequestOwned()) onRunActivityChange?.(runActivity);
        const agent = new MucgptAgUiAgent(request);
        const eventSubscription = agent.subscribe({
            onEvent: ({ event }) => {
                if (!isRequestOwned()) return;
                onAgUiEvent?.(event);
                if (event.type === EventType.RUN_STARTED) runStarted = true;
                if (event.type === EventType.RUN_FINISHED || event.type === EventType.RUN_ERROR) runTerminal = true;
                if (canvasWiring) {
                    if (event.type === EventType.CUSTOM) {
                        // Canvas chunks are forwarded as CustomEvents named "Canvas"
                        //; the value is the ToolStreamChunk.
                        const custom = event as CustomEvent;
                        if (isCanvasToolCall(custom.name)) {
                            const canvasEvent = parseCanvasStreamEvent(custom.value, canvasWiring.streamContentLimit);
                            if (canvasEvent) canvasWiring.onStreamEvent(canvasEvent);
                            // No canvas content in the console: log a shape summary, never the payload.
                            else {
                                const value = custom.value;
                                console.error(
                                    "Dropped invalid canvas stream event",
                                    custom.name,
                                    typeof value === "string" ? `string(len ${value.length})` : typeof value
                                );
                            }
                        }
                    } else if (event.type === EventType.RUN_STARTED) {
                        canvasWiring.onRunStarted();
                    } else if (event.type === EventType.RUN_FINISHED || event.type === EventType.RUN_ERROR) {
                        canvasWiring.onRunFinished();
                    }
                }
                const nextActivity = reduceRunActivity(runActivity, event);
                if (nextActivity !== runActivity) {
                    runActivity = nextActivity;
                    onRunActivityChange?.(runActivity);
                    // Tools can also run after the answer text started; keep its step list current.
                    if (initialMessageAdded) scheduleUpdate();
                }
            }
        });
        const runSubscriber: AgentSubscriber = {
            onTextMessageContentEvent: ({ event }) => {
                if (!isRequestOwned()) return;
                showInitialMessage();
                textBuffer += event.delta;
                scheduleUpdate();
            },
            onRunErrorEvent: ({ event }) => {
                runError = fromAgUiRunError(event);
                if (!isRequestOwned()) return;
                showInitialMessage();
                // Structured error: code maps to the i18n message,
                // message/metadata.detail keep the technical detail.
            },
            onRunFinishedEvent: ({ event }) => {
                if (!isRequestOwned()) return;
                showInitialMessage();
                for (const usage of event.usage ?? []) {
                    user_tokens += usage.inputTokens ?? 0;
                    cache_read_tokens += usage.cachedInputTokens ?? 0;
                    streamed_tokens += usage.outputTokens ?? 0;
                }

                const metadata = event.metadata as { mucgpt?: { contextTokens?: unknown } } | undefined;
                const reportedContextTokens = metadata?.mucgpt?.contextTokens;
                if (typeof reportedContextTokens === "number") {
                    context_tokens = reportedContextTokens;
                }
            }
        };
        const endConversationRun = requestChatId ? trackConversationRun(requestChatId, question) : undefined;
        try {
            let resume: ResumeEntry[] | undefined;
            for (;;) {
                await agent.runAgent({ forwardedProps: mucgptForwardedProps(request), ...(resume ? { resume } : {}) }, runSubscriber);
                if (!isRequestOwned()) {
                    if (runError) await cleanupFailedConversation();
                    return;
                }
                const interrupts = agent.pendingInterrupts;
                if (runError || interrupts.length === 0) break;

                scheduleUpdate();
                const requests = toToolApprovalRequests(interrupts);
                isLoadingRef.current = true;
                const decisions = onToolApproval ? await onToolApproval(requests) : null;
                if (!isRequestOwned()) return;
                isLoadingRef.current = false;
                if (!decisions) {
                    if (updateTimer) clearTimeout(updateTimer);
                    return;
                }
                resume = buildToolApprovalResume(interrupts, decisions);

                if (textBuffer) textBuffer += "\n\n";
                runActivity = applyToolDecisions(runActivity, decisions);
                if (isRequestOwned()) onRunActivityChange?.(runActivity);
                scheduleUpdate();
            }
            if (runError) {
                if (updateTimer) {
                    clearTimeout(updateTimer);
                    updateTimer = null;
                }
                await cleanupFailedConversation();
            }
        } catch (error) {
            if (updateTimer) {
                clearTimeout(updateTimer);
                updateTimer = null;
            }
            if (isRequestOwned() && runStarted && !runTerminal && !initialMessageAdded) showInitialMessage();
            await abortRequest(normalizeTransportError(error));
        } finally {
            eventSubscription.unsubscribe();
            if (!isRequestOwned() && updateTimer) {
                clearTimeout(updateTimer);
                updateTimer = null;
            }
            // RUN_FINISHED/RUN_ERROR normally unlock; this covers the path where
            // the run throws before any event is emitted.
            if (isRequestOwned()) canvasWiring?.onRunFinished();
            // Last, so a page that reopened this conversation reloads its final state,
            // including the removal of a failed first turn.
            endConversationRun?.();
        }
        if (runError) throw runError;
    }

    if (!isRequestOwned()) return;

    // Ensure the final response is set with combined content after streaming completes
    if (updateTimer) {
        const timerToClear = updateTimer;
        clearTimeout(timerToClear);
        updateTimer = null;
    }

    // Cached input is excluded until its price is configured; usage totals still include it.
    // TODO: Add cache_read_tokens * cached input price when that price is available.
    const usageCost = Math.max(0, user_tokens - cache_read_tokens) * (LLM.input_cost_per_token ?? 0) + streamed_tokens * (LLM.output_cost_per_token ?? 0);

    const finalResponse = {
        ...askResponse,
        answer: textBuffer,
        tokens: streamed_tokens,
        user_tokens: user_tokens,
        ...(context_tokens !== undefined ? { context_tokens } : {}),
        usage_cost: usageCost,
        usage_model: LLM.id,
        usage_max_input_tokens: LLM.max_input_tokens,
        usage_context_warning_threshold_percent: LLM.context_warning_threshold_percent,
        usage_context_critical_threshold_percent: LLM.context_critical_threshold_percent,
        activeTools: activeToolStatuses,
        activitySteps: activitySteps()
    };

    const finalMessage = {
        user: question,
        response: finalResponse
    };

    // Update the UI with the final complete message
    dispatch({ type: "UPDATE_LAST_ANSWER", payload: finalMessage });

    // Auto-scroll to show the latest message
    requestAnimationFrame(() => {
        if (!isRequestOwned()) return;
        if (answerTopRef?.current) {
            scrollIntoNearestContainer(answerTopRef.current, { block: "start" });
        } else {
            scrollIntoNearestContainer(chatMessageStreamEnd.current);
        }
    });

    // The preview chat is ephemeral: stream and render the answer, but never write
    // it to storage or the history list.
    if (!persist) {
        return;
    }

    if (!isRequestOwned()) return;

    // The backend row exists from this turn on: flush image decisions whose
    // bind-time save hit the not-yet-created row.
    flushPendingImageApprovals();

    // Save the chat to storage
    if (requestChatId) {
        // Append to existing chat (the chat is created as an unnamed placeholder
        // before the first request; continuing chats already exist)
        if (!isRequestOwned()) return;
        await storageService.appendMessage(finalMessage, requestChatId, options);
        if (!isRequestOwned()) return;
        if (fetchHistory) fetchHistory();

        // Title handling: generate on completed turns 1, 2, 4, 8, ... with the
        // current title and the previous turn as context after the first turn.
        const completedTurns = answers.length + 1;
        const isTitleGenerationTurn = isChatTitleGenerationTurn(completedTurns);
        const isRegenerationTurn = completedTurns > 1 && isTitleGenerationTurn;
        if (isTitleGenerationTurn) {
            const priorTurn = answers[answers.length - 1] as { user: string; response: { answer: string } } | undefined;
            const previousTurn: TitleContextTurn | undefined =
                isRegenerationTurn && priorTurn ? { query: priorTurn.user, answer: priorTurn.response.answer } : undefined;
            const conversationIdForTitle = assistant_id
                ? requestChatId.slice(AssistantStorageService.GENERATE_BOT_CHAT_PREFIX(assistant_id).length)
                : requestChatId;
            // Fire-and-forget: never delay history refresh or rendering; failures are swallowed.
            void generateAndStoreChatTitle({
                storageService,
                chatId: requestChatId,
                conversationId: conversationIdForTitle,
                question,
                answer: finalResponse.answer,
                systemMessage: options.system ?? "",
                previousTurn,
                isRequestCurrent: isRequestOwned,
                onRenamed: () => {
                    if (isRequestOwned()) fetchHistory?.();
                }
            });
        }
    }
};

/**
 * Type definition for the chat application state.
 * Contains all the necessary data for managing chat conversations and settings.
 *
 * @template A - Generic type for additional chat metadata
 */
export type ChatState<A> = {
    /** Array of chat messages/answers in the current conversation */
    answers: DBMessage<any>[];
    /** Creativity setting for AI response randomness ("low" = deterministic, "medium" = balanced, "high" = creative) */
    creativity: string;
    /** System prompt that defines the AI's behavior and personality */
    systemPrompt: string;
    /** ID of the currently active chat conversation */
    active_chat: string | undefined;
    /** Array of all chat conversations stored in the application */
    allChats: DBObject<ChatResponse, A>[];
};

/**
 * Union type for all possible actions that can be dispatched to update chat state.
 * Uses Redux-style action objects with type and payload properties.
 *
 * @template A - Generic type for additional chat metadata
 */
export type ChatAction<A> =
    | { type: "SET_ANSWERS"; payload: ChatMessage[] }
    | { type: "ADD_ANSWER"; payload: ChatMessage }
    | { type: "UPDATE_LAST_ANSWER"; payload: ChatMessage }
    | { type: "CLEAR_ANSWERS" }
    | { type: "SET_CREATIVITY"; payload: string }
    | { type: "SET_SYSTEM_PROMPT"; payload: string }
    | { type: "SET_ACTIVE_CHAT"; payload: string | undefined }
    | { type: "SET_ALL_CHATS"; payload: DBObject<ChatResponse, A>[] };

/**
 * Factory function that creates a reducer for managing chat state.
 * Implements the Redux pattern for predictable state updates.
 *
 * @template A - Generic type for additional chat metadata
 * @returns A reducer function that handles chat state updates
 */
export function getChatReducer<A>() {
    return function chatReducer(state: ChatState<A>, action: ChatAction<A>): ChatState<A> {
        switch (action.type) {
            case "SET_ANSWERS":
                // Replace the entire answers array with new messages
                return { ...state, answers: action.payload };
            case "ADD_ANSWER":
                // Append a new message to the end of the answers array
                return { ...state, answers: [...state.answers, action.payload] };
            case "UPDATE_LAST_ANSWER": {
                // Update the most recent message in the conversation
                if (state.answers.length === 0) return state;
                const newAnswers = [...state.answers];
                newAnswers[newAnswers.length - 1] = action.payload;
                return { ...state, answers: newAnswers };
            }
            case "CLEAR_ANSWERS":
                // Remove all messages from the current conversation
                return { ...state, answers: [] };
            case "SET_CREATIVITY":
                // Update the AI creativity setting
                return { ...state, creativity: action.payload };
            case "SET_SYSTEM_PROMPT":
                // Update the system prompt that guides AI behavior
                return { ...state, systemPrompt: action.payload };
            case "SET_ACTIVE_CHAT":
                // Set which chat conversation is currently active
                return { ...state, active_chat: action.payload };
            case "SET_ALL_CHATS":
                // Update the entire list of chat conversations
                return { ...state, allChats: action.payload };
            default:
                // Return unchanged state for unknown action types
                return state;
        }
    };
}
