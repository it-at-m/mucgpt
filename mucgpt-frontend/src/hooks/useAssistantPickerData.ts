import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { getAllCommunityAssistantsApi, getOwnedCommunityAssistants, getUserSubscriptionsApi } from "../api/assistant-client";
import { ApiError } from "../api/fetch-utils";
import { Assistant, AssistantResponse, CommunityAssistant, CommunityAssistantSnapshot, OwnerDetailsResponse } from "../api/models";
import { getPrimaryOwnerDetails } from "../components/OwnerMetadataLink/OwnerMetadataLink";
import { ASSISTANT_STORE, COMMUNITY_ASSISTANT_STORE } from "../constants";
import { AssistantStorageService } from "../service/assistantstorage";
import { CommunityAssistantStorageService } from "../service/communityassistantstorage";
import { resolveOrphanedAssistantChats } from "../utils/orphanedAssistantChats";

/**
 * Where an assistant comes from. Only "local", "owned" and "subscribed" assistants can start a new chat;
 * "community" (used before, no longer subscribed) and "orphaned" (deleted or access revoked) only
 * keep their existing chats reachable.
 */
export type PickerAssistantSource = "local" | "owned" | "subscribed" | "community" | "orphaned";

const STARTABLE_SOURCES = new Set<PickerAssistantSource>(["local", "owned", "subscribed"]);

/** Whether a new chat can be started with the assistant, see {@link PickerAssistantSource}. */
export const canStartChat = (assistant: Pick<PickerAssistant, "source">): boolean => STARTABLE_SOURCES.has(assistant.source);

export interface PickerAssistant {
    id: string;
    title: string;
    description: string;
    infoLink?: string;
    source: PickerAssistantSource;
    /** Last edit of the assistant's most recent chat with messages, 0 if never used. */
    lastUsed: number;
    linkTo: string;
    metadataOwner?: OwnerDetailsResponse;
    metadataFallbackLabel?: string;
    rawData: AssistantResponse | CommunityAssistantSnapshot | CommunityAssistant | Assistant;
    isLocalAssistant?: boolean;
    isOwnedAssistant?: boolean;
    subscriberCount: number;
}

export interface AssistantPickerData {
    status: "loading" | "ready" | "error";
    /** True when loading failed because the backend is busy (429/503). */
    busy?: boolean;
    /** Every assistant used in a chat, most recently used first. */
    recent: PickerAssistant[];
    /** Local and owned community assistants, sorted by title. */
    own: PickerAssistant[];
    /** Subscribed assistants that still exist and are visible, sorted by title. */
    subscribed: PickerAssistant[];
}

interface Options {
    /** Also list deleted, revoked and unsubscribed assistants in `recent`; this costs one request per such assistant. */
    includeOrphans?: boolean;
}

const EMPTY_DATA: AssistantPickerData = { status: "loading", recent: [], own: [], subscribed: [] };

const getAssistantIdFromChatRecordId = (recordId: string): string | undefined => {
    const withoutPrefix = recordId.substring(AssistantStorageService.CHAT_ID.length);
    const lastUnderscore = withoutPrefix.lastIndexOf("_");
    return lastUnderscore === -1 ? undefined : withoutPrefix.substring(0, lastUnderscore);
};

const byTitle = (a: PickerAssistant, b: PickerAssistant) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" });

/** Loads the assistants a user can choose from, plus their usage in the chat history. */
export const useAssistantPickerData = ({ includeOrphans = false }: Options = {}): AssistantPickerData => {
    const { t } = useTranslation();
    const [data, setData] = useState<AssistantPickerData>(EMPTY_DATA);

    useEffect(() => {
        let mounted = true;
        (async () => {
            try {
                const assistantStorageService = new AssistantStorageService(ASSISTANT_STORE);
                const communityAssistantStorageService = new CommunityAssistantStorageService(COMMUNITY_ASSISTANT_STORE);

                const [subs, owned, allCommunity, localAssistants] = await Promise.all([
                    getUserSubscriptionsApi(),
                    getOwnedCommunityAssistants(),
                    getAllCommunityAssistantsApi(),
                    assistantStorageService.getAllAssistantConfigs()
                ]);

                const allCommunityMap = new Map<string, AssistantResponse>();
                allCommunity.forEach(a => allCommunityMap.set(a.id, a));

                const subsMap = new Map<string, CommunityAssistant>();
                subs.forEach(s => subsMap.set(s.id, s));

                const ownedMap = new Map<string, AssistantResponse>();
                owned.forEach(o => ownedMap.set(o.id, o));

                const allRecords = await assistantStorageService.getChatStorageService().getAll();
                const chatRecords = (allRecords || []).filter(
                    r => r.id && r.id.startsWith(AssistantStorageService.CHAT_ID) && r._last_edited && Array.isArray(r.messages) && r.messages.length > 0
                );

                const assistantLastUsed = new Map<string, number>();
                for (const chat of chatRecords) {
                    const assistantId = getAssistantIdFromChatRecordId(chat.id!);
                    if (assistantId === undefined) continue;

                    const existing = assistantLastUsed.get(assistantId) || 0;
                    if ((chat._last_edited || 0) > existing) {
                        assistantLastUsed.set(assistantId, chat._last_edited || 0);
                    }
                }

                const toLocalEntry = (config: Assistant & { id: string }, lastUsed: number): PickerAssistant => ({
                    id: config.id,
                    title: config.title || config.id,
                    description: config.description || "",
                    source: "local",
                    lastUsed,
                    linkTo: `/assistant/${config.id}`,
                    metadataFallbackLabel: t("components.community_assistants.metadata_you", "Du"),
                    rawData: config,
                    isLocalAssistant: true,
                    subscriberCount: 0
                });

                const toOwnedEntry = (own: AssistantResponse, lastUsed: number): PickerAssistant => ({
                    id: own.id,
                    title: own.latest_version.name,
                    description: own.latest_version.description || "",
                    source: "owned",
                    lastUsed,
                    linkTo: `/owned/communityassistant/${own.id}`,
                    metadataOwner: getPrimaryOwnerDetails(own),
                    metadataFallbackLabel: t("components.community_assistants.metadata_you", "Du"),
                    rawData: own,
                    isOwnedAssistant: true,
                    subscriberCount: own.subscriptions_count || 0
                });

                const toSubscribedEntry = (sub: CommunityAssistant, community: AssistantResponse, lastUsed: number): PickerAssistant => ({
                    id: sub.id,
                    title: sub.title,
                    description: sub.description,
                    source: "subscribed",
                    lastUsed,
                    linkTo: `/communityassistant/${sub.id}`,
                    metadataOwner: getPrimaryOwnerDetails(community),
                    metadataFallbackLabel: t("components.community_assistants.filter_all", "Community"),
                    rawData: community,
                    subscriberCount: community.subscriptions_count || 0
                });

                const recent: PickerAssistant[] = [];
                const handledAssistantIds = new Set<string>();
                for (const [assistantId, lastUsed] of assistantLastUsed) {
                    // Local assistants only exist in the browser; they are never orphans
                    // even though no server list contains them.
                    const localConfig = localAssistants?.find(config => config.id === assistantId);
                    if (localConfig) {
                        handledAssistantIds.add(assistantId);
                        recent.push(toLocalEntry({ ...localConfig, id: assistantId }, lastUsed));
                        continue;
                    }

                    const own = ownedMap.get(assistantId);
                    if (own) {
                        recent.push(toOwnedEntry(own, lastUsed));
                        handledAssistantIds.add(assistantId);
                        continue;
                    }

                    const sub = subsMap.get(assistantId);
                    if (sub) {
                        // Subscribed assistants should only be shown if they still exist and are visible;
                        // deliberately hidden ones stay suppressed from the recent list either way.
                        handledAssistantIds.add(assistantId);
                        const community = allCommunityMap.get(assistantId);
                        if (!community || !community.is_visible) continue;

                        recent.push(toSubscribedEntry(sub, community, lastUsed));
                        continue;
                    }

                    // Not owned/subscribed: if the assistant still exists and is visible, the user can
                    // re-subscribe from its chat page, so the recent entry stays reachable.
                    const community = allCommunityMap.get(assistantId);
                    if (community && community.is_visible) {
                        recent.push({
                            id: assistantId,
                            title: community.latest_version.name,
                            description: community.latest_version.description || "",
                            source: "community",
                            lastUsed,
                            linkTo: `/communityassistant/${assistantId}`,
                            metadataOwner: getPrimaryOwnerDetails(community),
                            metadataFallbackLabel: t("components.community_assistants.filter_all", "Community"),
                            rawData: community,
                            subscriberCount: community.subscriptions_count || 0
                        });
                        handledAssistantIds.add(assistantId);
                    } else if (community) {
                        handledAssistantIds.add(assistantId);
                    }
                }

                if (includeOrphans) {
                    // Synced-but-unopened chats (empty message arrays) anchor an assistant to
                    // its history just the same: include them as orphan candidates so lapsed
                    // assistants surface on the start page like in Discovery, without
                    // entering the recent list.
                    const syncedAssistantIds = new Set<string>();
                    for (const record of allRecords || []) {
                        if (!record.id || !record.id.startsWith(AssistantStorageService.CHAT_ID) || !record._last_edited || !Array.isArray(record.messages))
                            continue;
                        const assistantId = getAssistantIdFromChatRecordId(record.id);
                        if (assistantId && !assistantLastUsed.has(assistantId)) {
                            syncedAssistantIds.add(assistantId);
                        }
                    }

                    // Assistants that no longer surface through any list: keep their chats reachable
                    // by resolving whether they were deleted (404), lost access (403), or just unsubscribed.
                    const orphanCandidateIds = Array.from(new Set([...assistantLastUsed.keys(), ...syncedAssistantIds])).filter(
                        id => !handledAssistantIds.has(id)
                    );
                    const resolvedOrphans = await resolveOrphanedAssistantChats(orphanCandidateIds, assistantLastUsed, communityAssistantStorageService);
                    for (const orphan of resolvedOrphans) {
                        if (!mounted) {
                            return;
                        }
                        recent.push({
                            id: orphan.id,
                            title: orphan.title ?? t("components.community_assistants.orphaned_deleted_title"),
                            description:
                                orphan.kind === "deleted" || !orphan.description
                                    ? t(
                                          orphan.kind === "deleted"
                                              ? "components.community_assistants.orphaned_deleted_description"
                                              : orphan.kind === "revoked"
                                                ? "components.community_assistants.orphaned_revoked_description"
                                                : "components.community_assistants.orphaned_unsubscribed_description"
                                      )
                                    : orphan.description,
                            source: "orphaned",
                            lastUsed: orphan.lastUsed,
                            linkTo: `/${orphan.kind === "deleted" ? "deleted/communityassistant" : "communityassistant"}/${orphan.id}`,
                            infoLink: orphan.info_link,
                            metadataFallbackLabel: t("components.community_assistants.filter_all", "Community"),
                            rawData: (orphan.snapshot ?? {}) as AssistantResponse,
                            subscriberCount: 0
                        });
                    }
                }

                recent.sort((a, b) => b.lastUsed - a.lastUsed);

                const ownEntries = [
                    ...(localAssistants ?? []).flatMap(config =>
                        config.id ? [toLocalEntry({ ...config, id: config.id }, assistantLastUsed.get(config.id) ?? 0)] : []
                    ),
                    ...owned.map(own => toOwnedEntry(own, assistantLastUsed.get(own.id) ?? 0))
                ].sort(byTitle);

                const ownIds = new Set(ownEntries.map(entry => entry.id));
                const subscribedEntries = subs
                    .flatMap(sub => {
                        const community = allCommunityMap.get(sub.id);
                        if (ownIds.has(sub.id) || !community || !community.is_visible) return [];
                        return [toSubscribedEntry(sub, community, assistantLastUsed.get(sub.id) ?? 0)];
                    })
                    .sort(byTitle);

                if (!mounted) {
                    return;
                }
                setData({ status: "ready", recent, own: ownEntries, subscribed: subscribedEntries });
            } catch (error) {
                console.error("Failed to load assistants", error);
                if (mounted) {
                    // Bursts of logins can exhaust the assistant service's DB pool (429/503);
                    // the UI then explains that instead of a generic failure.
                    const busy = error instanceof ApiError && (error.status === 429 || error.status === 503);
                    setData({ ...EMPTY_DATA, status: "error", busy });
                }
            }
        })();

        return () => {
            mounted = false;
        };
    }, [includeOrphans]);

    return data;
};
