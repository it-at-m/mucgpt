import { useEffect, useRef, useState } from "react";
import { Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, makeStyles, tokens } from "@fluentui/react-components";
import { Info16Regular } from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";

import { Button } from "./Button";

const useStyles = makeStyles({
    detailsButton: {
        marginTop: tokens.spacingVerticalXXS
    },
    detailsContent: {
        overflow: "hidden"
    },
    details: {
        fontSize: tokens.fontSizeBase300,
        lineHeight: 1.4,
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere",
        maxHeight: "50vh",
        overflow: "auto",
        margin: 0
    }
});

interface ErrorDetailsProps {
    /** Technical error text shown inside the collapsed details view. */
    details: string;
}

/** Collapsed technical error details: a button that opens a dialog with the
 * raw error text and a copy action. Reuses the chat error-details pattern. */
export const ErrorDetails = ({ details }: ErrorDetailsProps) => {
    const { t } = useTranslation();
    const styles = useStyles();
    const [open, setOpen] = useState(false);
    const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
    const copyResetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const clearCopyResetTimer = () => {
        if (copyResetTimer.current) {
            clearTimeout(copyResetTimer.current);
            copyResetTimer.current = null;
        }
    };

    useEffect(() => clearCopyResetTimer, []);

    const close = () => {
        clearCopyResetTimer();
        setCopyStatus("idle");
        setOpen(false);
    };

    const copyDetails = async () => {
        clearCopyResetTimer();
        try {
            await navigator.clipboard.writeText(details);
            setCopyStatus("copied");
            copyResetTimer.current = setTimeout(() => {
                copyResetTimer.current = null;
                setCopyStatus("idle");
            }, 1000);
        } catch {
            // Clipboard unavailable (e.g. insecure context); keep the dialog open.
            setCopyStatus("failed");
        }
    };

    return (
        <>
            <Button appearance="subtle" size="small" icon={<Info16Regular aria-hidden />} className={styles.detailsButton} onClick={() => setOpen(true)}>
                {t("common.errors.provider.details")}
            </Button>
            <Dialog
                open={open}
                onOpenChange={(_, data) => {
                    setOpen(data.open);
                    if (!data.open) {
                        close();
                    }
                }}
            >
                <DialogSurface>
                    <DialogBody>
                        <DialogTitle>{t("common.errors.provider.details_title")}</DialogTitle>
                        <DialogContent className={styles.detailsContent}>
                            <pre className={styles.details}>{details}</pre>
                        </DialogContent>
                        <DialogActions>
                            <Button appearance="primary" aria-live="polite" onClick={copyDetails}>
                                {copyStatus === "copied"
                                    ? t("common.errors.provider.details_copied")
                                    : copyStatus === "failed"
                                      ? t("common.errors.provider.details_copy_failed")
                                      : t("common.errors.provider.copy_details")}
                            </Button>
                            <Button appearance="secondary" onClick={close}>
                                {t("common.errors.provider.close_details")}
                            </Button>
                        </DialogActions>
                    </DialogBody>
                </DialogSurface>
            </Dialog>
        </>
    );
};
