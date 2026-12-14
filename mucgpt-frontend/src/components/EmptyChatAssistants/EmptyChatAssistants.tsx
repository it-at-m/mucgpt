import { useContext, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useHref } from "react-router-dom";
import { Link, Subtitle2, makeStyles, tokens } from "@fluentui/react-components";
import { ArrowRight16Regular } from "@fluentui/react-icons";

import { ConfigContext } from "../../context/ConfigContext";
import { canStartChat, useAssistantPickerData, type PickerAssistant } from "../../hooks/useAssistantPickerData";
import { useRecommendedAssistants } from "../../hooks/useRecommendedAssistants";
import { getAssistantBadges, isAssistantPrivate } from "../../utils/assistantCardDisplay";
import { DiscoveryCard, DiscoveryCardSkeleton, type DiscoveryCardBadge } from "../DiscoveryCard";
import { OwnerMetadataLink } from "../OwnerMetadataLink/OwnerMetadataLink";
import styles from "./EmptyChatAssistants.module.css";

/** Two rows of three; the stylesheet shows fewer when the viewport is narrow or short. */
const MAX_CARDS = 6;
/** A single recently used assistant is no pattern yet, so recommendations are more helpful until there are two. */
const MIN_RECENT = 2;

const useStyles = makeStyles({
    heading: {
        margin: 0
    },
    // Keeps the arrow on the text's center line; Fluent's link is inline by default.
    allLink: {
        display: "inline-flex",
        alignItems: "center",
        columnGap: tokens.spacingHorizontalXS,
        flexShrink: 0
    }
});

interface SuggestedCard {
    assistant: PickerAssistant;
    /** A recommendation that fills a free place among the recently used assistants. */
    isFiller: boolean;
}

/** Suggests assistants below the composer of an empty free chat: the recently used ones first, filled up with recommended ones. */
export const EmptyChatAssistants = () => {
    const { t } = useTranslation();
    const classes = useStyles();
    const config = useContext(ConfigContext);
    const discoveryHref = useHref("/discovery");
    const picker = useAssistantPickerData();
    const recommended = useRecommendedAssistants(MAX_CARDS);
    // One token per visit, like the switcher: each click on a card opens a fresh chat with that assistant.
    const [newChatToken] = useState(() => Date.now());
    const headingId = useId();

    const recent = useMemo(() => picker.recent.filter(canStartChat).slice(0, MAX_CARDS), [picker.recent]);
    const showRecent = picker.status === "ready" && recent.length >= MIN_RECENT;

    // The owner's own route avoids the redirect from the community route.
    const recommendedAssistants = useMemo(() => {
        const ownRoutes = new Map(picker.own.map(assistant => [assistant.id, assistant.linkTo]));
        return recommended.assistants.map(assistant => ({ ...assistant, linkTo: ownRoutes.get(assistant.id) ?? assistant.linkTo }));
    }, [picker.own, recommended.assistants]);

    const recentCards: SuggestedCard[] = showRecent ? recent.map(assistant => ({ assistant, isFiller: false })) : [];
    const recentIds = new Set(recentCards.map(card => card.assistant.id));
    const recommendedCards: SuggestedCard[] = recommendedAssistants
        .filter(assistant => !recentIds.has(assistant.id))
        .map(assistant => ({ assistant, isFiller: showRecent }));
    const cards = [...recentCards, ...recommendedCards].slice(0, MAX_CARDS);
    const loading = picker.status === "loading" || recommended.status === "loading";
    const fillerBadge: DiscoveryCardBadge = { label: t("empty_chat.recommended_badge"), tone: "neutral" };

    if (!loading && cards.length === 0) {
        return null;
    }

    return (
        <section className={styles.section} aria-labelledby={headingId} aria-busy={loading}>
            <div className={styles.headerRow}>
                <Subtitle2 as="h2" id={headingId} className={classes.heading}>
                    {showRecent ? t("empty_chat.recent_assistants") : t("empty_chat.recommended_assistants")}
                </Subtitle2>
                <Link href={discoveryHref} className={classes.allLink}>
                    {t("empty_chat.all_assistants")}
                    <ArrowRight16Regular aria-hidden />
                </Link>
            </div>
            {loading ? (
                <div className={styles.grid} aria-hidden>
                    {Array.from({ length: MAX_CARDS }, (_, index) => (
                        <DiscoveryCardSkeleton key={index} />
                    ))}
                </div>
            ) : (
                <div className={styles.grid} role="list">
                    {cards.map(({ assistant, isFiller }) => (
                        <DiscoveryCard
                            key={assistant.id}
                            title={assistant.title}
                            description={assistant.description}
                            badges={[...(isFiller ? [fillerBadge] : []), ...getAssistantBadges(assistant, t, config?.ai_act_compliance_check_enabled)]}
                            metadataStartNode={<OwnerMetadataLink owner={assistant.metadataOwner} fallbackLabel={assistant.metadataFallbackLabel} />}
                            subscriberCount={assistant.subscriberCount}
                            isPrivate={isAssistantPrivate(assistant)}
                            privateLabel={t("components.community_assistants.private_label", "Privat")}
                            linkTo={`${assistant.linkTo}?new=${newChatToken}`}
                            role="listitem"
                        />
                    ))}
                </div>
            )}
        </section>
    );
};
