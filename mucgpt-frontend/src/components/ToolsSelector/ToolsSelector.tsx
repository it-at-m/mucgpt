import * as React from "react";
import { ToolListResponse, ToolInfo } from "../../api/models";
import { Dialog, DialogSurface, DialogTitle, DialogBody, DialogContent, Button, Text, Checkbox } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import styles from "./ToolsSelector.module.css";
import { buildToolEntries, ToolEntry } from "../../utils/toolGroups";

interface ToolsSelectorContentProps {
    tools?: ToolListResponse;
    selectedTools?: ToolInfo[];
    onSelectionChange: (selectedTools: ToolInfo[]) => void;
    showActions?: boolean;
    onApply?: () => void;
    onCancel?: () => void;
}

export const ToolsSelectorContent: React.FC<ToolsSelectorContentProps> = ({
    tools,
    selectedTools,
    onSelectionChange,
    showActions = true,
    onApply,
    onCancel
}) => {
    const { t } = useTranslation();
    const [selected, setSelected] = React.useState<Set<string>>(new Set());

    React.useEffect(() => {
        if (selectedTools) {
            setSelected(new Set(selectedTools.map(t => t.id)));
        }
    }, [selectedTools]);

    const toolEntries = React.useMemo(() => buildToolEntries(tools?.tools ?? []), [tools]);

    const handleToggle = (entry: ToolEntry) => {
        setSelected(prev => {
            const next = new Set(prev);
            if (entry.toolIds.some(id => next.has(id))) {
                entry.toolIds.forEach(id => next.delete(id));
            } else {
                entry.toolIds.forEach(id => next.add(id));
            }

            // Notify parent of change
            if (tools) {
                const availableIds = new Set(tools.tools.map(tool => tool.id));
                const unavailableSelections = selectedTools?.filter(tool => !availableIds.has(tool.id)) ?? [];
                const updatedAvailableTools = tools.tools.filter(tool => next.has(tool.id));
                onSelectionChange([...updatedAvailableTools, ...unavailableSelections]);
            }

            return next;
        });
    };

    const handleSelectAll = () => {
        if (tools) {
            const allIds = new Set(tools.tools.map(t => t.id));
            setSelected(allIds);
            const availableIds = new Set(tools.tools.map(tool => tool.id));
            const unavailableSelections = selectedTools?.filter(tool => !availableIds.has(tool.id)) ?? [];
            onSelectionChange([...tools.tools, ...unavailableSelections]);
        }
    };

    return (
        <>
            {tools && tools.tools.length > 0 ? (
                <>
                    {showActions && (
                        <div className={styles.actionsContainer} style={{ justifyContent: "flex-start", marginBottom: 8 }}>
                            <Button size="small" appearance="secondary" onClick={handleSelectAll}>
                                {t("components.toolsselector.select_all")}
                            </Button>
                        </div>
                    )}
                    <div className={styles.toolCardsContainer}>
                        {toolEntries.map(entry => (
                            <div key={entry.id} className={styles.toolCard}>
                                <span className={styles.toolCardHeader}>
                                    <span className={styles.toolName}>{entry.name}</span>
                                    {entry.description && <span className={styles.toolDescription}>{entry.description}</span>}
                                </span>
                                <Checkbox
                                    checked={entry.toolIds.some(id => selected.has(id))}
                                    onChange={() => handleToggle(entry)}
                                    className={styles.toolCardCheckbox}
                                    aria-label={entry.name}
                                />
                            </div>
                        ))}
                    </div>
                </>
            ) : (
                <Text className={styles.noTools}>{t("components.toolsselector.none")}</Text>
            )}
            {showActions && (
                <div className={styles.actionsContainer}>
                    <Button appearance="primary" onClick={onApply}>
                        {t("components.toolsselector.apply")}
                    </Button>
                    <Button appearance="secondary" onClick={onCancel} style={{ marginLeft: 8 }}>
                        {t("components.toolsselector.cancel")}
                    </Button>
                </div>
            )}
        </>
    );
};

interface ToolsSelectorProps {
    open: boolean;
    onClose: (selectedTools?: ToolInfo[]) => void;
    tools?: ToolListResponse;
    selectedTools?: ToolInfo[];
}

export const ToolsSelector: React.FC<ToolsSelectorProps> = ({ open, onClose, tools, selectedTools }) => {
    const { t } = useTranslation();
    const [currentSelection, setCurrentSelection] = React.useState<ToolInfo[]>(selectedTools || []);

    React.useEffect(() => {
        if (open && selectedTools) {
            setCurrentSelection(selectedTools);
        }
    }, [open, selectedTools]);

    if (!open) {
        return null;
    }

    const handleClose = () => {
        onClose(currentSelection);
    };

    const handleCancel = () => {
        onClose();
    };

    return (
        <Dialog open={open} modalType="non-modal">
            <DialogSurface>
                <DialogBody>
                    <DialogTitle>{t("components.toolsselector.title")}</DialogTitle>
                    <DialogContent className={styles.dialogContent}>
                        <ToolsSelectorContent
                            tools={tools}
                            selectedTools={currentSelection}
                            onSelectionChange={setCurrentSelection}
                            showActions={true}
                            onApply={handleClose}
                            onCancel={handleCancel}
                        />
                    </DialogContent>
                </DialogBody>
            </DialogSurface>
        </Dialog>
    );
};
