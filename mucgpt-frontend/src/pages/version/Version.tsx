import { Fragment } from "react";
import { Body1, Body1Strong, Caption1, Caption1Strong, Popover, PopoverSurface, PopoverTrigger, Title1 } from "@fluentui/react-components";
import { Info16Regular } from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import { AppCredit } from "../../components/AppCredit";
import { MarkdownRenderer } from "../../components/MarkdownRenderer/MarkdownRenderer";
import { useConfigContext } from "../../context/ConfigContext";
import { Button } from "../../ui/Button";
import styles from "./Version.module.css";

const Version = () => {
    const { t } = useTranslation();
    const { release_notes: releaseNotes, ...config } = useConfigContext();
    const versions = [
        { name: "MUCGPT", version: config.app_version },
        { name: "mucgpt-frontend", version: config.frontend_version },
        { name: "mucgpt-core", version: config.core_version },
        { name: "mucgpt-assistants", version: config.assistant_version }
    ].filter(({ version }) => version);

    return (
        <div className={styles.page}>
            <div className={styles.header}>
                <Title1 as="h1" align="center" className={styles.heading}>
                    {t("version.header")}
                </Title1>
                {versions.length > 0 && (
                    <Popover withArrow>
                        <PopoverTrigger disableButtonEnhancement>
                            <Button appearance="subtle" size="small" icon={<Info16Regular />} iconPosition="after">
                                {t("version.release", { version: versions[0].version })}
                            </Button>
                        </PopoverTrigger>
                        <PopoverSurface aria-labelledby="version-details">
                            <Caption1Strong as="h2" block id="version-details" className={styles.heading}>
                                {t("version.details")}
                            </Caption1Strong>
                            <dl className={styles.versions}>
                                {versions.map(({ name, version }) => (
                                    <Fragment key={name}>
                                        <dt>
                                            <Caption1>{name}</Caption1>
                                        </dt>
                                        <dd>
                                            <Caption1Strong>{version}</Caption1Strong>
                                        </dd>
                                    </Fragment>
                                ))}
                            </dl>
                        </PopoverSurface>
                    </Popover>
                )}
            </div>

            {releaseNotes.length > 0 ? (
                <div className={styles.releases}>
                    {releaseNotes.map((release, index) => (
                        <article key={`${release.version}-${index}`} className={styles.release} aria-labelledby={`release-${index}`}>
                            <Body1Strong as="h2" id={`release-${index}`} className={styles.releaseVersion}>
                                {t("version.release", { version: release.version })}
                            </Body1Strong>
                            <MarkdownRenderer className={styles.notes}>{release.content}</MarkdownRenderer>
                        </article>
                    ))}
                </div>
            ) : (
                <Body1 as="p" align="center" className={styles.empty}>
                    {t("version.empty")}
                </Body1>
            )}

            <AppCredit className={styles.credit} />
        </div>
    );
};

export default Version;
