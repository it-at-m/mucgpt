import { useState } from "react";
import { Link, MessageBar, MessageBarActions, MessageBarBody, makeStyles, tokens, type MessageBarProps } from "@fluentui/react-components";
import { Dismiss16Regular } from "@fluentui/react-icons";
import Markdown, { type Components } from "react-markdown";

import type { Announcement } from "../../api/models";
import type { STORAGE_KEYS } from "../../pages/layout/LayoutHelper";
import { Button } from "../../ui/Button";
import { ExpandableContent } from "../ExpandableContent";

const useStyles = makeStyles({
    message: {
        gap: tokens.spacingVerticalXXS,
        overflowWrap: "anywhere"
    },
    collapsed: {
        display: "-webkit-box",
        overflow: "hidden",
        WebkitBoxOrient: "vertical",
        WebkitLineClamp: 3
    },
    // Centers the button on the first text line.
    dismiss: {
        marginTop: `calc(-1 * ${tokens.spacingVerticalXXS})`
    }
});

const ALLOWED_ELEMENTS = ["strong", "em", "a"];

const markdownComponents: Components = {
    a: ({ href, children }) => (
        <Link inline href={href} {...(!href?.startsWith("#/") && { target: "_blank", rel: "noopener noreferrer" })}>
            {children}
        </Link>
    )
};

interface AnnouncementBarProps extends Pick<MessageBarProps, "intent" | "shape" | "className" | "icon" | "role"> {
    announcement: Announcement;
    closable?: boolean;
    storageKey: STORAGE_KEYS;
    label: string;
    dismissLabel: string;
}

export const AnnouncementBar = ({ announcement, closable = true, storageKey, label, dismissLabel, ...messageBarProps }: AnnouncementBarProps) => {
    const styles = useStyles();
    const { id, message } = announcement;
    const [dismissedId, setDismissedId] = useState(() => localStorage.getItem(storageKey));

    const dismiss = () => {
        setDismissedId(id);
        try {
            localStorage.setItem(storageKey, id);
        } catch (error) {
            // Full storage only means the announcement returns after a reload.
            console.error("Failed to store the dismissed announcement:", error);
        }
    };

    if (closable && dismissedId === id) return null;

    return (
        <MessageBar {...messageBarProps} layout="multiline" aria-label={label} aria-labelledby={undefined}>
            <MessageBarBody>
                <ExpandableContent key={id} className={styles.message} collapsedClassName={styles.collapsed}>
                    <Markdown allowedElements={ALLOWED_ELEMENTS} unwrapDisallowed components={markdownComponents}>
                        {message}
                    </Markdown>
                </ExpandableContent>
            </MessageBarBody>
            {closable && (
                <MessageBarActions
                    containerAction={{
                        className: styles.dismiss,
                        children: <Button appearance="transparent" size="small" icon={<Dismiss16Regular />} aria-label={dismissLabel} onClick={dismiss} />
                    }}
                />
            )}
        </MessageBar>
    );
};
