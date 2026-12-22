import { useEffect } from "react";
import { DialogContent, Field, Spinner } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import { ToolBase, ToolInfo, ToolListResponse } from "../../../../api";
import { ToolsSelectorContent } from "../../../ToolsSelector/ToolsSelector";
import { useToolsContext } from "../../../ToolsProvider";

import sharedStyles from "../AssistantDialog.module.css";

interface ToolsSectionProps {
    selectedTools: ToolInfo[];
    selectedToolAssociations: ToolBase[];
    availableTools?: ToolListResponse;
    onToolsChange: (tools: ToolBase[]) => void;
    onHasChanged?: (hasChanged: boolean) => void;
}

export const ToolsSection = ({ selectedTools, selectedToolAssociations, availableTools, onToolsChange, onHasChanged }: ToolsSectionProps) => {
    const { isLoading, refreshTools } = useToolsContext();
    const { t } = useTranslation();

    useEffect(() => {
        void refreshTools();
    }, [refreshTools]);

    const handleSelectionChange = (newSelectedTools: ToolInfo[]) => {
        const existingTools = new Map(selectedToolAssociations.map(tool => [tool.id, tool]));
        const newTools: ToolBase[] = newSelectedTools.map(tool => existingTools.get(tool.id) ?? { id: tool.id, config: {} });
        onToolsChange(newTools);
        onHasChanged?.(true);
    };

    return (
        <DialogContent>
            <Field size="large" className={sharedStyles.formField}>
                <div className={sharedStyles.dynamicFieldContainer}>
                    <div className={sharedStyles.toolSelectorContainer}>
                        {isLoading && <Spinner size="tiny" label={t("common.loading")} />}
                        {(!isLoading || availableTools) && (
                            <ToolsSelectorContent
                                tools={availableTools}
                                selectedTools={selectedTools}
                                onSelectionChange={handleSelectionChange}
                                showActions={false}
                            />
                        )}
                    </div>
                </div>
            </Field>
        </DialogContent>
    );
};
