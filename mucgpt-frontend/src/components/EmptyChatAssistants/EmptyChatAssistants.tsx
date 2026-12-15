import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { useHref } from "react-router-dom";
import { Link, Subtitle2, makeStyles, tokens } from "@fluentui/react-components";
import { ArrowRight16Regular } from "@fluentui/react-icons";

import { useSuggestedAssistants } from "../../hooks/useSuggestedAssistants";
import { getAssistantBadges, getAssistantInfoLink, isAssistantPrivate } from "../../utils/assistantCardDisplay";
import { DiscoveryCard, DiscoveryCardSkeleton, type DiscoveryCardBadge } from "../DiscoveryCard";
import { OwnerMetadataLink } from "../OwnerMetadataLink/OwnerMetadataLink";
import styles from "./EmptyChatAssistants.module.css";

/** Two rows of three; the stylesheet shows fewer when the viewport is narrow or short. */
const MAX_CARDS = 6;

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

/** Suggests assistants below the composer of an empty free chat: the recently used ones first, filled up with recommended ones. */
export const EmptyChatAssistants = () => {
    const { t } = useTranslation();
    const classes = useStyles();
    const discoveryHref = useHref("/discovery");
    const { loading, showRecent, suggestions: cards } = useSuggestedAssistants(MAX_CARDS);
    // One token per visit, like the switcher: each click on a card opens a fresh chat with that assistant.
    const [newChatToken] = useState(() => Date.now());
    const headingId = useId();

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
                            infoLinkHref={assistant.infoLink ?? getAssistantInfoLink(assistant)}
                            badges={[...(isFiller ? [fillerBadge] : []), ...getAssistantBadges(assistant, t)]}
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
