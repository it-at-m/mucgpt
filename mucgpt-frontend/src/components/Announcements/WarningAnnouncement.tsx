import { makeStyles, shorthands, tokens } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";

import { STORAGE_KEYS } from "../../pages/layout/LayoutHelper";
import { AnnouncementBar } from "./AnnouncementBar";
import { useAnnouncements } from "./AnnouncementsProvider";

const useStyles = makeStyles({
    root: {
        flexShrink: 0,
        // An expanded message must not push the app out of view.
        maxHeight: "50dvh",
        overflowY: "auto"
    },
    bar: {
        ...shorthands.borderWidth(0, 0, tokens.strokeWidthThin)
    }
});

export const WarningAnnouncement = () => {
    const { t } = useTranslation();
    const styles = useStyles();
    const { warning } = useAnnouncements();

    return (
        // Always rendered, so screen readers announce a warning that appears later.
        <div className={styles.root} aria-live="polite">
            {warning && (
                <AnnouncementBar
                    announcement={warning}
                    closable={warning.closable}
                    intent="warning"
                    shape="square"
                    className={styles.bar}
                    role="region"
                    storageKey={STORAGE_KEYS.DISMISSED_WARNING_ANNOUNCEMENT}
                    label={t("components.announcements.warning")}
                    dismissLabel={t("components.announcements.dismiss_warning")}
                />
            )}
        </div>
    );
};
