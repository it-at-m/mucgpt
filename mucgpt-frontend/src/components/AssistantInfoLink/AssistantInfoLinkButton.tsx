import { Link, makeStyles, tokens, Tooltip } from "@fluentui/react-components";
import { Info16Regular } from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import { useConfigContext } from "../../context/ConfigContext";
import { anchorHrefOf, classifyUrl } from "../MarkdownRenderer/markdownLinkPolicy";
import { isAllowedForSession, paramsWereStripped, requestExternalLink } from "../MarkdownRenderer/externalLinkGuard";
import styles from "./AssistantInfoLinkButton.module.css";
const useStyles = makeStyles({
    link: {
        // DiscoveryCard stretches the title's ::after overlay over the whole card;
        // the info button must stay above it to remain independently clickable.
        position: "relative",
        zIndex: 1,
        color: tokens.colorNeutralForeground2,
        ":hover": {
            color: tokens.colorBrandForeground1
        }
    }
});

interface AssistantInfoLinkButtonProps {
    /** External URL stored on the assistant version. */
    href: string;
    /** Assistant display name used for the accessible label. */
    assistantName: string;
    /** Optional tooltip override, e.g. the raw URL in surfaces where hovering should reveal the destination. */
    tooltipContent?: string;
}

/**
 * Icon-only info button for an assistant's optional external info link.
 * Follows the deployment-wide link policy: hosts on the configured
 * `allowed_link_domains` glob allowlist open directly in a new tab, every
 * other host goes through the shared confirmation dialog first (same UX as
 * links in chat answers and on the canvas). Blocked destinations are not
 * rendered at all.
 */
export const AssistantInfoLinkButton = ({ href, assistantName, tooltipContent }: AssistantInfoLinkButtonProps) => {
    const { t } = useTranslation();
    const classes = useStyles();
    const { allowed_link_domains: allowedDomains } = useConfigContext();

    const { kind, url } = classifyUrl(href.trim(), allowedDomains);
    if (kind === "blocked") {
        return null;
    }

    const label = t("common.info_link_button_label", { name: assistantName });
    const target = anchorHrefOf(kind, url);
    // Non-allowlisted links confirm with the user before the browser leaves
    // the app; once allowed for the session they open directly.
    const guardedActivation = (event: { preventDefault(): void }) => {
        if (kind === "sanitized" && !isAllowedForSession(url)) {
            event.preventDefault();
            requestExternalLink(url, { strippedParams: paramsWereStripped(href, url) });
        }
    };

    return (
        <Tooltip content={tooltipContent ?? label} relationship="label">
            <Link
                as="a"
                className={classes.link}
                href={target}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={label}
                onClick={guardedActivation}
                onAuxClick={guardedActivation}
            >
                <Info16Regular aria-hidden="true" className={styles.icon} />
            </Link>
        </Tooltip>
    );
};
