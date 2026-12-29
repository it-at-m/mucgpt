import { Dispatch, SetStateAction, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getAllCommunityAssistantsApi, getOwnedCommunityAssistants, getUserSubscriptionsApi } from "../../../api/assistant-client";
import { ApiError } from "../../../api/fetch-utils";
import { Assistant, AssistantResponse, CommunityAssistant, CommunityAssistantSnapshot } from "../../../api/models";
import type { AssistantCardData } from "../../../components/AssistantDetailsSidebar/AssistantDetailsSidebar";
import { getPrimaryOwnerDetails } from "../../../components/OwnerMetadataLink/OwnerMetadataLink";
import { AssistantStorageService } from "../../../service/assistantstorage";
import { CommunityAssistantStorageService } from "../../../service/communityassistantstorage";
import useDebounce from "../../../hooks/debouncehook";
import { isCompleteCommunityAssistantSnapshot } from "../../../utils/community-assistant-snapshots";

export type SortKey = "title" | "updated" | "subscriptions" | "lastUsed";
export type CommunitySortKey = "subscriptions" | "updated" | "title";
export type MyAssistantFilter = "all" | "owned" | "subscribed";

interface UseDiscoveryAssistantListsParams {
    assistantStorageService: AssistantStorageService;
    communityAssistantStorageService: CommunityAssistantStorageService;
    /** Bumping this re-runs the fetch, e.g. from an error notice's retry button. */
    reloadNonce?: number;
}

interface UseDiscoveryAssistantListsResult {
    isLoading: boolean;
    /** True while any fetch (first load or refetch, e.g. from the error notice's retry button) is in flight. */
    isRefreshing: boolean;
    /** Set when loading the lists failed (e.g. the backend is busy); null on success. */
    loadError: unknown;
    /** True when loadError came from a busy backend (429/503) rather than a generic failure. */
    loadBusy: boolean;
    searchText: string;
    setSearchText: Dispatch<SetStateAction<string>>;
    communitySortMethod: CommunitySortKey;
    setCommunitySortMethod: Dispatch<SetStateAction<CommunitySortKey>>;
    myAssistantsSortMethod: SortKey;
    setMyAssistantsSortMethod: Dispatch<SetStateAction<SortKey>>;
    myAssistantFilter: MyAssistantFilter;
    setMyAssistantFilter: Dispatch<SetStateAction<MyAssistantFilter>>;
    setShowAllMyAssistants: Dispatch<SetStateAction<boolean>>;
    ownedAssistantIds: Set<string>;
    /** True while the current lists form a complete, unfiltered picture of the user's assistants. */
    hasLoadedSuccessfully: boolean;
    isSearching: boolean;
    filteredMyAssistants: AssistantCardData[];
    displayedMyAssistants: AssistantCardData[];
    hasHiddenMyAssistants: boolean;
    communityAssistants: AssistantCardData[];
    /** Union of every assistant id that currently surfaces through a list. */
    knownAssistantIds: Set<string>;
    removeYoursAssistant: (assistantId: string) => void;
    removeSubscribedAssistant: (assistantId: string) => void;
    removeAssistantFromLists: (assistantId: string) => void;
}

const MY_ASSISTANTS_PREVIEW_LIMIT = 6;

const getSnapshotUpdatedAt = (snapshot: CommunityAssistantSnapshot): string | undefined => {
    const snapshotWithTimestamp = snapshot as CommunityAssistantSnapshot & {
        snapshotUpdatedAt?: string | null;
        updated_at?: string | null;
    };

    return snapshotWithTimestamp.snapshotUpdatedAt ?? snapshotWithTimestamp.updated_at ?? undefined;
};

const compareByTitle = (a: AssistantCardData, b: AssistantCardData): number => {
    const titleA = a.title.toLowerCase();
    const titleB = b.title.toLowerCase();
    if (titleA < titleB) return -1;
    if (titleA > titleB) return 1;
    return 0;
};

const compareByUpdated = (a: AssistantCardData, b: AssistantCardData): number => {
    const updatedA = a.updated ? new Date(a.updated).getTime() : Number.NEGATIVE_INFINITY;
    const updatedB = b.updated ? new Date(b.updated).getTime() : Number.NEGATIVE_INFINITY;
    return updatedB - updatedA;
};

const compareBySubscriptions = (a: AssistantCardData, b: AssistantCardData): number => {
    return b.subscriptions - a.subscriptions || compareByUpdated(a, b) || compareByTitle(a, b);
};

const compareByLastUsed = (a: AssistantCardData, b: AssistantCardData): number => {
    const lastUsedA = a.lastUsed ?? Number.NEGATIVE_INFINITY;
    const lastUsedB = b.lastUsed ?? Number.NEGATIVE_INFINITY;
    return lastUsedB - lastUsedA || compareByUpdated(a, b) || compareByTitle(a, b);
};

const sortFunctions: Record<SortKey, (a: AssistantCardData, b: AssistantCardData) => number> = {
    title: compareByTitle,
    updated: compareByUpdated,
    subscriptions: compareBySubscriptions,
    lastUsed: compareByLastUsed
};

const sortAssistants = (assistantsList: AssistantCardData[], method: SortKey): AssistantCardData[] => {
    return [...assistantsList].sort(sortFunctions[method] ?? compareByTitle);
};

const getSortOrder = (sortBy: SortKey | CommunitySortKey): "asc" | "desc" => {
    return sortBy === "title" ? "asc" : "desc";
};

export const useDiscoveryAssistantLists = ({
    assistantStorageService,
    communityAssistantStorageService,
    reloadNonce = 0
}: UseDiscoveryAssistantListsParams): UseDiscoveryAssistantListsResult => {
    const hasLoadedOnceRef = useRef(false);
    const [hasLoadedSuccessfully, setHasLoadedSuccessfully] = useState<boolean>(false);
    const [allAssistants, setAllAssistants] = useState<AssistantCardData[]>([]);
    const [yoursAssistants, setYoursAssistants] = useState<AssistantCardData[]>([]);
    const [subscribedAssistants, setSubscribedAssistants] = useState<AssistantCardData[]>([]);
    const [isLoading, setIsLoading] = useState<boolean>(true);
    const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
    const [loadError, setLoadError] = useState<unknown>(null);
    const [loadBusy, setLoadBusy] = useState<boolean>(false);
    const [searchText, setSearchText] = useState<string>("");
    const [communitySortMethod, setCommunitySortMethod] = useState<CommunitySortKey>(
        () => (localStorage.getItem("discovery_communitySortMethod") as CommunitySortKey) || "subscriptions"
    );
    const [myAssistantsSortMethod, setMyAssistantsSortMethod] = useState<SortKey>(
        () => (localStorage.getItem("discovery_myAssistantsSortMethod") as SortKey) || "lastUsed"
    );
    const [myAssistantFilter, setMyAssistantFilter] = useState<MyAssistantFilter>(
        () => (localStorage.getItem("discovery_myAssistantFilter") as MyAssistantFilter) || "all"
    );
    const [showAllMyAssistants, setShowAllMyAssistants] = useState(false);
    const [ownedAssistantIds, setOwnedAssistantIds] = useState<Set<string>>(new Set());
    const debouncedSearchText = useDebounce(searchText, 400);
    const normalizedSearchText = searchText.trim().toLowerCase();
    const debouncedNormalizedSearchText = debouncedSearchText.trim().toLowerCase();

    useEffect(() => {
        localStorage.setItem("discovery_communitySortMethod", communitySortMethod);
    }, [communitySortMethod]);

    useEffect(() => {
        localStorage.setItem("discovery_myAssistantsSortMethod", myAssistantsSortMethod);
    }, [myAssistantsSortMethod]);

    useEffect(() => {
        localStorage.setItem("discovery_myAssistantFilter", myAssistantFilter);
    }, [myAssistantFilter]);

    useEffect(() => {
        const abortController = new AbortController();

        const fetchAssistants = async () => {
            setIsRefreshing(true);
            if (!hasLoadedOnceRef.current) {
                setIsLoading(true);
            }
            try {
                const backendMyAssistantsSort = myAssistantsSortMethod === "lastUsed" ? "updated" : myAssistantsSortMethod;
                const myAssistantsSortOrder = getSortOrder(backendMyAssistantsSort);
                const communitySortOrder = getSortOrder(communitySortMethod);
                const listQuery = {
                    search: debouncedNormalizedSearchText || undefined,
                    offset: 0,
                    limit: 500
                };

                const shouldFetchSubscribedAssistants = myAssistantFilter !== "owned";

                // Ownership drives actions in the details sidebar as well as filtering,
                // so it must remain available when the subscribed filter is selected.
                const ownedAssistantsPromise = getOwnedCommunityAssistants(
                    {
                        ...listQuery,
                        sort_by: backendMyAssistantsSort,
                        sort_order: myAssistantsSortOrder
                    },
                    { signal: abortController.signal }
                );

                const subscriptionsPromise = shouldFetchSubscribedAssistants
                    ? getUserSubscriptionsApi(
                          {
                              ...listQuery,
                              sort_by: backendMyAssistantsSort,
                              sort_order: myAssistantsSortOrder
                          },
                          { signal: abortController.signal }
                      )
                    : Promise.resolve([] as CommunityAssistant[]);

                const [localAssistantsResponse, allAssistantsResponse, ownedAssistants, userSubscriptions, localCommunityAssistants, assistantChatRecords] =
                    await Promise.all([
                        assistantStorageService.getAllAssistantConfigs(),
                        getAllCommunityAssistantsApi(
                            {
                                ...listQuery,
                                sort_by: communitySortMethod,
                                sort_order: communitySortOrder,
                                exclude_owned: true,
                                exclude_subscribed: true
                            },
                            { signal: abortController.signal }
                        ),
                        ownedAssistantsPromise,
                        subscriptionsPromise,
                        communityAssistantStorageService.getAllAssistantConfigs(),
                        assistantStorageService.getChatStorageService().getAll()
                    ]);

                if (abortController.signal.aborted) {
                    return;
                }
                const ownedIds = new Set(ownedAssistants.map((a: AssistantResponse) => a.id));
                setOwnedAssistantIds(ownedIds);

                const assistantLastUsedById = new Map<string, number>();
                for (const chat of assistantChatRecords ?? []) {
                    if (!chat.id || !chat.id.startsWith(AssistantStorageService.CHAT_ID) || !chat._last_edited) continue;

                    const withoutPrefix = chat.id.substring(AssistantStorageService.CHAT_ID.length);
                    const lastUnderscore = withoutPrefix.lastIndexOf("_");
                    if (lastUnderscore === -1) continue;

                    const assistantId = withoutPrefix.substring(0, lastUnderscore);
                    const existingLastUsed = assistantLastUsedById.get(assistantId) ?? 0;
                    if (chat._last_edited > existingLastUsed) {
                        assistantLastUsedById.set(assistantId, chat._last_edited);
                    }
                }

                const toCardData = (
                    a: AssistantResponse | CommunityAssistantSnapshot | CommunityAssistant | Assistant,
                    extra?: Partial<AssistantCardData>
                ): AssistantCardData => {
                    const assistantId = a.id || "";
                    if ("latest_version" in a) {
                        return {
                            id: assistantId,
                            title: a.latest_version?.name || "Unknown Assistant",
                            description: a.latest_version?.description || "",
                            subscriptions: a.subscriptions_count || 0,
                            updated: a.updated_at || undefined,
                            lastUsed: assistantLastUsedById.get(assistantId),
                            tags: a.latest_version?.tags || [],
                            rawData: a,
                            ...extra
                        };
                    }

                    if ("title" in a && !("snapshot_version" in a)) {
                        const subscriptions = "subscriptions_count" in a ? a.subscriptions_count || 0 : 0;
                        const updated = "updated_at" in a ? a.updated_at || undefined : undefined;
                        return {
                            id: assistantId,
                            title: a.title || "Unknown Assistant",
                            description: a.description || "",
                            subscriptions,
                            updated,
                            lastUsed: assistantLastUsedById.get(assistantId),
                            tags: a.tags || [],
                            rawData: a,
                            ...extra
                        };
                    }

                    return {
                        id: assistantId,
                        title: a.title || "Unknown Assistant",
                        description: a.description || "",
                        subscriptions: 0,
                        updated: "snapshot_version" in a ? getSnapshotUpdatedAt(a as CommunityAssistantSnapshot) : undefined,
                        lastUsed: assistantLastUsedById.get(assistantId),
                        tags: a.tags || [],
                        rawData: a,
                        ...extra
                    };
                };

                setAllAssistants(allAssistantsResponse.map(a => toCardData(a)));

                const unpublishedLocalAssistants = localAssistantsResponse
                    .filter((assistant): assistant is Assistant & { id: string } => Boolean(assistant.id))
                    .filter(assistant => !ownedIds.has(assistant.id));

                setYoursAssistants([
                    ...ownedAssistants.map(a => toCardData(a, { isOwnedAssistant: true })),
                    ...unpublishedLocalAssistants.map(assistant => toCardData(assistant, { isLocalAssistant: true, isOwnedAssistant: true }))
                ]);

                const fullAssistantById = new Map<string, AssistantResponse>();
                allAssistantsResponse.forEach(a => fullAssistantById.set(a.id, a));
                ownedAssistants.forEach(a => fullAssistantById.set(a.id, a));

                const validLocalCommunityAssistants = localCommunityAssistants.filter(isCompleteCommunityAssistantSnapshot);

                const subscribedData = [
                    ...userSubscriptions
                        .map(sub => {
                            const fullData = fullAssistantById.get(sub.id);
                            const localData = validLocalCommunityAssistants.find(local => local.id === sub.id);
                            const assistantData = fullData || localData || sub;

                            if (!assistantData) {
                                return null;
                            }

                            const cardData = toCardData(assistantData, {
                                title: sub.title,
                                description: sub.description || "",
                                ...(sub.tags ? { tags: sub.tags } : {}),
                                subscriptions: fullData?.subscriptions_count ?? sub.subscriptions_count ?? 0,
                                updated: fullData?.updated_at ?? sub.updated_at ?? (localData ? getSnapshotUpdatedAt(localData) : undefined),
                                isSubscribedAssistant: true,
                                isDeletedSnapshot: sub.is_deleted === true
                            });

                            if (sub.info_link !== undefined) {
                                const infoLink = sub.info_link || undefined;
                                if ("latest_version" in cardData.rawData) {
                                    cardData.rawData = {
                                        ...cardData.rawData,
                                        latest_version: { ...cardData.rawData.latest_version, info_link: infoLink }
                                    };
                                } else {
                                    cardData.rawData = { ...cardData.rawData, info_link: infoLink };
                                }
                            }

                            if (getPrimaryOwnerDetails(cardData.rawData) === undefined && sub.owners_detailed && sub.owners_detailed.length > 0) {
                                cardData.rawData = { ...cardData.rawData, owners_detailed: sub.owners_detailed };
                            }

                            return cardData;
                        })
                        .filter((assistant): assistant is AssistantCardData => assistant !== null)
                ];
                setSubscribedAssistants(subscribedData);
                hasLoadedOnceRef.current = true;
                setLoadError(null);
                setLoadBusy(false);
                // Only an unfiltered fetch yields a complete knownAssistantIds picture;
                // filtered runs keep the last correct orphan result in place.
                setHasLoadedSuccessfully(!debouncedNormalizedSearchText && myAssistantFilter === "all");
            } catch (error) {
                if (abortController.signal.aborted || (error instanceof Error && error.name === "AbortError")) {
                    return;
                }
                console.error("Failed to fetch assistants:", error);
                setLoadBusy(error instanceof ApiError && (error.status === 429 || error.status === 503));
                setLoadError(error);
            } finally {
                if (!abortController.signal.aborted) {
                    setIsLoading(false);
                    setIsRefreshing(false);
                }
            }
        };

        fetchAssistants();

        return () => {
            abortController.abort();
        };
    }, [
        assistantStorageService,
        communityAssistantStorageService,
        communitySortMethod,
        myAssistantFilter,
        myAssistantsSortMethod,
        debouncedNormalizedSearchText,
        reloadNonce
    ]);

    const isSearching = normalizedSearchText.length > 0;
    const subscribedAssistantIds = useMemo(() => new Set(subscribedAssistants.map(assistant => assistant.id)), [subscribedAssistants]);

    const myAssistants = useMemo(() => {
        const byId = new Map<string, AssistantCardData>();

        const addAssistant = (assistant: AssistantCardData) => {
            const existing = byId.get(assistant.id);
            const isOwned = assistant.isOwnedAssistant || ownedAssistantIds.has(assistant.id);
            if (!existing || isOwned) {
                byId.set(assistant.id, {
                    ...assistant,
                    isOwnedAssistant: isOwned,
                    isSubscribedAssistant: isOwned ? false : assistant.isSubscribedAssistant || subscribedAssistantIds.has(assistant.id)
                });
                return;
            }

            byId.set(assistant.id, {
                ...existing,
                isSubscribedAssistant: existing.isOwnedAssistant
                    ? false
                    : existing.isSubscribedAssistant || assistant.isSubscribedAssistant || subscribedAssistantIds.has(assistant.id)
            });
        };

        yoursAssistants.forEach(addAssistant);
        subscribedAssistants.forEach(addAssistant);

        return Array.from(byId.values());
    }, [ownedAssistantIds, subscribedAssistantIds, subscribedAssistants, yoursAssistants]);

    const filteredMyAssistants = useMemo(() => {
        const filtered = myAssistants.filter(assistant => {
            if (myAssistantFilter === "owned" && !assistant.isOwnedAssistant) return false;
            if (myAssistantFilter === "subscribed" && !assistant.isSubscribedAssistant) return false;
            return true;
        });

        if (myAssistantsSortMethod !== "lastUsed") return filtered;
        return sortAssistants(filtered, myAssistantsSortMethod);
    }, [myAssistantFilter, myAssistants, myAssistantsSortMethod]);

    const communityAssistants = useMemo(() => {
        return allAssistants.filter(assistant => !ownedAssistantIds.has(assistant.id) && !subscribedAssistantIds.has(assistant.id));
    }, [allAssistants, ownedAssistantIds, subscribedAssistantIds]);

    const knownAssistantIds = useMemo(
        () => new Set([...allAssistants, ...yoursAssistants, ...subscribedAssistants].map(assistant => assistant.id)),
        [allAssistants, yoursAssistants, subscribedAssistants]
    );

    const displayedMyAssistants = useMemo(() => {
        if (isSearching || showAllMyAssistants) return filteredMyAssistants;
        return filteredMyAssistants.slice(0, MY_ASSISTANTS_PREVIEW_LIMIT);
    }, [filteredMyAssistants, isSearching, showAllMyAssistants]);

    const hasHiddenMyAssistants = !isSearching && filteredMyAssistants.length > displayedMyAssistants.length;

    useEffect(() => {
        setShowAllMyAssistants(false);
    }, [myAssistantFilter, searchText]);

    const removeYoursAssistant = useCallback((assistantId: string) => {
        setYoursAssistants(prev => prev.filter((a: AssistantCardData) => a.id !== assistantId));
    }, []);

    const removeSubscribedAssistant = useCallback((assistantId: string) => {
        setSubscribedAssistants(prev => prev.filter((a: AssistantCardData) => a.id !== assistantId));
    }, []);

    const removeAssistantFromLists = useCallback((assistantId: string) => {
        setAllAssistants(prev => prev.filter((a: AssistantCardData) => a.id !== assistantId));
        setYoursAssistants(prev => prev.filter((a: AssistantCardData) => a.id !== assistantId));
        setSubscribedAssistants(prev => prev.filter((a: AssistantCardData) => a.id !== assistantId));
    }, []);

    return {
        isLoading,
        isRefreshing,
        loadError,
        loadBusy,
        searchText,
        setSearchText,
        communitySortMethod,
        setCommunitySortMethod,
        myAssistantsSortMethod,
        setMyAssistantsSortMethod,
        myAssistantFilter,
        setMyAssistantFilter,
        setShowAllMyAssistants,
        ownedAssistantIds,
        hasLoadedSuccessfully,
        isSearching,
        filteredMyAssistants,
        displayedMyAssistants,
        hasHiddenMyAssistants,
        communityAssistants,
        knownAssistantIds,
        removeYoursAssistant,
        removeSubscribedAssistant,
        removeAssistantFromLists
    };
};
