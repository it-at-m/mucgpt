import { useId, useState } from "react";
import { Body1, Checkbox, Tooltip } from "@fluentui/react-components";
import { ChevronDownRegular, ChevronUpRegular, DismissRegular } from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";

import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import styles from "./McpTools.module.css";

interface McpToolRowProps {
    name: string;
    description?: string;
    checked: boolean;
    disabled: boolean;
    /** Why the tool cannot be switched on here. Such tools have no checkbox. */
    badge?: string;
    onChange?: (checked: boolean) => void;
    onRemove?: () => void;
}

export const McpToolRow = ({ name, description, checked, disabled, badge, onChange, onRemove }: McpToolRowProps) => {
    const { t } = useTranslation();
    const descriptionId = useId();
    const [isOpen, setIsOpen] = useState(false);

    return (
        <li className={styles.row}>
            <div className={styles.rowMain}>
                <div className={onChange ? styles.rowName : styles.rowNameStatic}>
                    {onChange ? (
                        <Checkbox checked={checked} disabled={disabled} label={name} onChange={(_, data) => onChange(data.checked === true)} />
                    ) : (
                        <Body1>{name}</Body1>
                    )}
                </div>
                {badge && <Badge tone="neutral">{badge}</Badge>}
                {onRemove && (
                    <Tooltip content={t("admin.mcp_tools.remove", { name })} relationship="label">
                        <Button appearance="subtle" icon={<DismissRegular />} disabled={disabled} onClick={onRemove} />
                    </Tooltip>
                )}
                {description && (
                    <Tooltip content={t("admin.mcp_tools.description", { name })} relationship="label">
                        <Button
                            appearance="subtle"
                            icon={isOpen ? <ChevronUpRegular /> : <ChevronDownRegular />}
                            aria-expanded={isOpen}
                            aria-controls={isOpen ? descriptionId : undefined}
                            onClick={() => setIsOpen(current => !current)}
                        />
                    </Tooltip>
                )}
            </div>
            {isOpen && (
                <div id={descriptionId} className={styles.rowDescription}>
                    <Body1>{description}</Body1>
                </div>
            )}
        </li>
    );
};
