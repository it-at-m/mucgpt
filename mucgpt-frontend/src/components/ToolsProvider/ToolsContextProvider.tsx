import { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from "react";
import { ToolListResponse } from "../../api/models";
import { getTools } from "../../api/core-client";
import { mapContextToBackendLang } from "../../utils/language-utils";
import { LanguageContext } from "../LanguageSelector/LanguageContextProvider";
import { CANVAS_TOOL_IDS } from "../../utils/canvasStream";

interface ToolsContextType {
    tools: ToolListResponse | undefined;
    isLoading: boolean;
    refreshTools: () => Promise<void>;
}

const ToolsContext = createContext<ToolsContextType>({
    tools: undefined,
    isLoading: true,
    refreshTools: async () => undefined
});

export const useToolsContext = () => useContext(ToolsContext);

interface ToolsProviderProps {
    children: ReactNode;
}

// The canvas is a base capability, always active and hidden from user-facing
// tool selection (chat selector and assistant editor alike).
export const ToolsProvider = ({ children }: ToolsProviderProps) => {
    const { language } = useContext(LanguageContext);
    const [tools, setTools] = useState<ToolListResponse | undefined>(undefined);
    const [isLoading, setIsLoading] = useState<boolean>(true);
    const requestId = useRef(0);
    const hasLoadedInventory = useRef(false);
    const inFlightRequest = useRef<{ language: string; promise: Promise<void> } | null>(null);

    const refreshTools = useCallback(() => {
        if (inFlightRequest.current?.language === language) return inFlightRequest.current.promise;

        const currentRequestId = ++requestId.current;
        setIsLoading(true);
        const promise = getTools(mapContextToBackendLang(language))
            .then(result => {
                if (currentRequestId !== requestId.current) return;
                hasLoadedInventory.current = true;
                setTools({
                    ...result,
                    tools: result.tools.filter(tool => !(CANVAS_TOOL_IDS as readonly string[]).includes(tool.id))
                });
            })
            .catch(error => {
                // Keep the last known inventory: a transient refresh failure is not
                // evidence that every tool has become unavailable.
                console.error("Failed to fetch tools:", error);
                if (currentRequestId !== requestId.current) return;
                // Let consumers proceed after a failed first load, while preserving
                // the last successful inventory for failures on later refreshes.
                if (!hasLoadedInventory.current) setTools({ tools: [] });
            })
            .finally(() => {
                if (currentRequestId !== requestId.current) return;
                inFlightRequest.current = null;
                setIsLoading(false);
            });

        inFlightRequest.current = { language, promise };
        return promise;
    }, [language]);

    useEffect(() => {
        void refreshTools();
    }, [refreshTools]);

    useEffect(() => {
        const refreshOnFocus = () => void refreshTools();
        const refreshOnVisible = () => {
            if (document.visibilityState === "visible") void refreshTools();
        };
        window.addEventListener("focus", refreshOnFocus);
        document.addEventListener("visibilitychange", refreshOnVisible);
        return () => {
            window.removeEventListener("focus", refreshOnFocus);
            document.removeEventListener("visibilitychange", refreshOnVisible);
        };
    }, [refreshTools]);

    return <ToolsContext.Provider value={{ tools, isLoading, refreshTools }}>{children}</ToolsContext.Provider>;
};
