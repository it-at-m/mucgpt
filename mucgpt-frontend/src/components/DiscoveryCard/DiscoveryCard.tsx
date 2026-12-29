import React, { forwardRef, ReactNode, type Ref } from "react";
import { Link } from "react-router-dom";
import { Card, CardFooter, makeStyles, mergeClasses, CardProps, BadgeProps, Text, tokens } from "@fluentui/react-components";
import { LockClosed16Regular, People16Regular, Person16Regular } from "@fluentui/react-icons";
import styles from "./DiscoveryCard.module.css";
import { MarkdownRenderer } from "../MarkdownRenderer/MarkdownRenderer";
import { AssistantInfoLinkButton } from "../AssistantInfoLink";
import { Badge } from "../../ui/Badge";

export interface DiscoveryCardBadge {
    label: string;
    icon?: BadgeProps["icon"];
    tone?: "neutral" | "brand" | "success" | "warning" | "danger";
}

interface DiscoveryCardBaseProps extends Omit<CardProps, "onClick" | "appearance"> {
    id?: string;
    title?: string;
    description?: string;
    /** Optional external info link stored on the assistant; renders an info button next to the title. */
    infoLinkHref?: string;

    badges?: DiscoveryCardBadge[];
    isSelected?: boolean;
    metadataStartNode?: ReactNode;
    subscriberCount?: number;
    isPrivate?: boolean;
    privateLabel?: string;
    /** id of the element the primary action expands/reveals (e.g. a details drawer). */
    ariaControls?: string;
    /** Visually hidden text appended to the title of the primary action button, e.g. "Show details". */
    activateHintLabel?: string;
}

// `linkTo` navigates, `onActivate` triggers in-page behavior (e.g. opening a drawer) - a card
// can't sensibly be both a navigation link and a disclosure button at once.
export type DiscoveryCardProps =
    | (DiscoveryCardBaseProps & { linkTo: string; onActivate?: never; actionRef?: never })
    | (DiscoveryCardBaseProps & { linkTo?: never; onActivate: () => void; actionRef?: Ref<HTMLButtonElement> })
    | (DiscoveryCardBaseProps & { linkTo?: never; onActivate?: never; actionRef?: never });

// Colored tones map straight onto Fluent's tint badge colors, which the theme aliases
// onto the app's brand and --colorStatus* ramps. "neutral" uses the shared neutral badge tone.
const toTintBadgeColor = (tone: DiscoveryCardBadge["tone"]): Extract<BadgeProps["color"], "brand" | "success" | "warning" | "danger"> | undefined =>
    tone === "neutral" ? undefined : tone;

const useStyles = makeStyles({
    card: {
        padding: `${tokens.spacingVerticalM} ${tokens.spacingHorizontalM} ${tokens.spacingVerticalMNudge}`,
        rowGap: 0
    },
    // Colors come from Fluent's tint appearance; colored badges only read heavier.
    badgeTinted: {
        fontWeight: tokens.fontWeightSemibold
    }
});

export const DiscoveryCard = forwardRef<HTMLDivElement, DiscoveryCardProps>((props, ref) => {
    const {
        id,
        title,
        description,
        infoLinkHref,
        linkTo,
        onActivate,
        actionRef,
        ariaControls,
        activateHintLabel,

        badges,
        className,
        style,
        isSelected,
        metadataStartNode,
        subscriberCount,
        isPrivate,
        privateLabel = "Private",
        ...rest
    } = props;
    const classes = useStyles();

    const renderTitle = () => {
        if (!title) {
            return null;
        }

        const actionClass = mergeClasses(styles.headerText, styles.primaryAction);

        const titleElement = linkTo ? (
            <Link to={linkTo} className={actionClass}>
                {title}
            </Link>
        ) : onActivate ? (
            <button ref={actionRef} type="button" className={actionClass} onClick={onActivate} aria-expanded={isSelected} aria-controls={ariaControls}>
                {title}
                {activateHintLabel && <span className={styles.visuallyHidden}> {activateHintLabel}</span>}
            </button>
        ) : (
            <span className={styles.headerText}>{title}</span>
        );

        return (
            <Text as="h3" size={300} weight="semibold" className={styles.headerTextWrapper}>
                {titleElement}
            </Text>
        );
    };

    const renderHeader = () => {
        if (title) {
            return (
                <div className={styles.headerRow}>
                    {renderTitle()}
                    {infoLinkHref && title && <AssistantInfoLinkButton href={infoLinkHref} assistantName={title} />}
                    {badges && badges.length > 0 && (
                        <div className={styles.badgeGroup}>
                            {badges.map(renderedBadge => {
                                const tintColor = toTintBadgeColor(renderedBadge.tone);
                                return (
                                    <Badge
                                        key={renderedBadge.label}
                                        className={mergeClasses(styles.headerBadge, tintColor && classes.badgeTinted)}
                                        appearance="tint"
                                        tone={tintColor ? undefined : "neutral"}
                                        color={tintColor}
                                        size="small"
                                        icon={renderedBadge.icon}
                                    >
                                        {renderedBadge.label}
                                    </Badge>
                                );
                            })}
                        </div>
                    )}
                </div>
            );
        }

        return null;
    };

    const renderMetadata = () => {
        const hasSubscriberCount = typeof subscriberCount === "number";
        const hasMetadata = Boolean(metadataStartNode) || isPrivate || hasSubscriberCount;

        if (!hasMetadata) {
            return null;
        }

        const endContent = isPrivate ? (
            <>
                <LockClosed16Regular aria-hidden="true" />
                <span>{privateLabel}</span>
            </>
        ) : hasSubscriberCount ? (
            <>
                <People16Regular aria-hidden="true" />
                <span>{subscriberCount}</span>
            </>
        ) : undefined;

        return (
            <CardFooter className={styles.metadata} action={endContent && { className: styles.metadataEnd, children: endContent }}>
                {metadataStartNode && (
                    <span className={styles.metadataStart}>
                        <Person16Regular aria-hidden="true" />
                        <span>{metadataStartNode}</span>
                    </span>
                )}
            </CardFooter>
        );
    };

    return (
        <Card
            id={id}
            ref={ref}
            size="large"
            appearance="subtle"
            data-selected={isSelected || undefined}
            className={mergeClasses(styles.card, classes.card, className)}
            style={{ backgroundColor: tokens.colorNeutralCardBackground, ...style }}
            {...rest}
        >
            {renderHeader()}
            {description && (
                <div className={styles.description}>
                    <MarkdownRenderer>{description}</MarkdownRenderer>
                </div>
            )}
            {renderMetadata()}
        </Card>
    );
});

DiscoveryCard.displayName = "DiscoveryCard";
