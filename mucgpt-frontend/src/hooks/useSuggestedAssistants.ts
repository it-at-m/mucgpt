import { useMemo } from "react";

import { canStartChat, useAssistantPickerData, type PickerAssistant } from "./useAssistantPickerData";
import { useRecommendedAssistants } from "./useRecommendedAssistants";

/** A single recently used assistant is no pattern yet, so recommendations are more helpful until there are two. */
const MIN_RECENT = 2;

export interface SuggestedAssistant {
    assistant: PickerAssistant;
    /** A recommendation that fills a free place among the recently used assistants. */
    isFiller: boolean;
}

export interface SuggestedAssistants {
    loading: boolean;
    /** Whether the suggestions start with the recently used assistants rather than with recommendations. */
    showRecent: boolean;
    suggestions: SuggestedAssistant[];
}

/** Suggests assistants for an empty free chat: the recently used ones first, filled up with recommended ones. */
export const useSuggestedAssistants = (max: number): SuggestedAssistants => {
    const picker = useAssistantPickerData();
    const recommended = useRecommendedAssistants(max);

    const recent = useMemo(() => picker.recent.filter(canStartChat).slice(0, max), [picker.recent, max]);
    const showRecent = picker.status === "ready" && recent.length >= MIN_RECENT;

    // The owner's own route avoids the redirect from the community route.
    const recommendedAssistants = useMemo(() => {
        const ownRoutes = new Map(picker.own.map(assistant => [assistant.id, assistant.linkTo]));
        return recommended.assistants.map(assistant => ({ ...assistant, linkTo: ownRoutes.get(assistant.id) ?? assistant.linkTo }));
    }, [picker.own, recommended.assistants]);

    const suggestions = useMemo(() => {
        const recentSuggestions: SuggestedAssistant[] = showRecent ? recent.map(assistant => ({ assistant, isFiller: false })) : [];
        const recentIds = new Set(recentSuggestions.map(suggestion => suggestion.assistant.id));
        const recommendedSuggestions: SuggestedAssistant[] = recommendedAssistants
            .filter(assistant => !recentIds.has(assistant.id))
            .map(assistant => ({ assistant, isFiller: showRecent }));
        return [...recentSuggestions, ...recommendedSuggestions].slice(0, max);
    }, [max, recent, recommendedAssistants, showRecent]);

    return {
        loading: picker.status === "loading" || recommended.status === "loading",
        showRecent,
        suggestions
    };
};
