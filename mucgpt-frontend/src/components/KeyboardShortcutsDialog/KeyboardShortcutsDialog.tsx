import { Dialog, DialogBody, DialogContent, DialogSurface, DialogTitle } from "@fluentui/react-components";
import { Dismiss24Regular } from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";

import { getKeyboardShortcutKeys, KEYBOARD_SHORTCUTS } from "../../hooks/useKeyboardShortcut";
import { Button } from "../../ui/Button";
import styles from "./KeyboardShortcutsDialog.module.css";

const ENTRIES = [
    { shortcut: KEYBOARD_SHORTCUTS.newChat, label: "keyboard_shortcuts.new_chat" },
    { shortcut: KEYBOARD_SHORTCUTS.assistantSwitcher, label: "keyboard_shortcuts.assistant_switcher" },
    { shortcut: KEYBOARD_SHORTCUTS.modelSelector, label: "keyboard_shortcuts.model_selector" },
    { shortcut: KEYBOARD_SHORTCUTS.focusComposer, label: "keyboard_shortcuts.focus_composer" },
    { shortcut: KEYBOARD_SHORTCUTS.toggleSidebar, label: "keyboard_shortcuts.toggle_sidebar" },
    { shortcut: KEYBOARD_SHORTCUTS.shortcutOverview, label: "keyboard_shortcuts.show_overview" }
];

interface Props {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

/** Lists the app's keyboard shortcuts. */
export const KeyboardShortcutsDialog = ({ open, onOpenChange }: Props) => {
    const { t } = useTranslation();

    return (
        <Dialog open={open} onOpenChange={(_, data) => onOpenChange(data.open)}>
            <DialogSurface className={styles.surface} aria-describedby={undefined}>
                <DialogBody>
                    <DialogTitle
                        action={<Button appearance="subtle" aria-label={t("common.close")} icon={<Dismiss24Regular />} onClick={() => onOpenChange(false)} />}
                    >
                        {t("keyboard_shortcuts.title")}
                    </DialogTitle>
                    <DialogContent>
                        <dl className={styles.list}>
                            {ENTRIES.map(({ shortcut, label }) => {
                                const keys = getKeyboardShortcutKeys(shortcut, t);
                                return (
                                    <div key={label} className={styles.row}>
                                        <dt>{t(label)}</dt>
                                        {/* Read as one combination instead of separate keys. */}
                                        <dd className={styles.keys} aria-label={keys.join("+")}>
                                            {keys.map(key => (
                                                <kbd key={key} className={styles.key} aria-hidden>
                                                    {key}
                                                </kbd>
                                            ))}
                                        </dd>
                                    </div>
                                );
                            })}
                        </dl>
                    </DialogContent>
                </DialogBody>
            </DialogSurface>
        </Dialog>
    );
};
