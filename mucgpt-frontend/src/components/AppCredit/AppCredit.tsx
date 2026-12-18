import { useContext } from "react";
import { Caption1, Link, makeStyles, mergeClasses, tokens } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";

import { ConfigContext } from "../../context/ConfigContext";

const DEFAULT_LINK = "https://ki.muenchen.de";
const DEFAULT_LABEL = "DAICE";

const useStyles = makeStyles({
    root: {
        color: tokens.colorNeutralForeground3
    },
    // Without an underline at rest, the weight marks the name as a link; Fluent underlines it on hover and focus.
    link: {
        color: "inherit",
        fontWeight: tokens.fontWeightSemibold
    }
});

/** Only web and app-relative links are allowed, so a configured `javascript:` URL can never end up in the page. */
export const getCreditHref = (configuredUrl?: string): string => {
    const candidate = configuredUrl?.trim();
    if (candidate && (/^https?:\/\//i.test(candidate) || candidate.startsWith("/"))) {
        return candidate;
    }
    return DEFAULT_LINK;
};

interface Props {
    className?: string;
}

/** Credits the team that runs this MUCGPT instance, as configured by the backend. */
export const AppCredit = ({ className }: Props) => {
    const { t } = useTranslation();
    const classes = useStyles();
    const config = useContext(ConfigContext);

    return (
        <Caption1 block align="center" className={mergeClasses(classes.root, className)}>
            {t("common.footer_credit", "Made with ❤️ & ☕ by")}{" "}
            <Link appearance="subtle" className={classes.link} href={getCreditHref(config?.footer_link_url)} target="_blank" rel="noreferrer noopener">
                {config?.footer_label || DEFAULT_LABEL}
            </Link>
        </Caption1>
    );
};
