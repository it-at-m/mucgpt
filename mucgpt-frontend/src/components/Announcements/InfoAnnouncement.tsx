import { makeStyles, tokens } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";

import { STORAGE_KEYS } from "../../pages/layout/LayoutHelper";
import { AnnouncementBar } from "./AnnouncementBar";
import { useAnnouncements } from "./AnnouncementsProvider";

const useStyles = makeStyles({
    // Matches the composer below.
    root: {
        width: "fit-content",
        maxWidth: "var(--chatContentWidth)",
        marginBottom: tokens.spacingVerticalXXL,
        backgroundColor: tokens.colorNeutralBackground1,
        border: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke3}`,
        borderRadius: tokens.borderRadiusXLarge
    },
    icon: {
        color: tokens.colorBrandForeground1
    }
});

export const InfoAnnouncement = () => {
    const { t } = useTranslation();
    const styles = useStyles();
    const { info } = useAnnouncements();

    if (!info) return null;

    return (
        <AnnouncementBar
            announcement={info}
            intent="info"
            className={styles.root}
            icon={{ className: styles.icon }}
            storageKey={STORAGE_KEYS.DISMISSED_INFO_ANNOUNCEMENT}
            label={t("components.announcements.info")}
            dismissLabel={t("components.announcements.dismiss_info")}
        />
    );
};
