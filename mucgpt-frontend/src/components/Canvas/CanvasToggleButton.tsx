import { Tooltip } from "@fluentui/react-components";
import { PanelRight24Regular } from "@fluentui/react-icons";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import type { CanvasControllerInstance } from "../../hooks/useCanvasController";
import { Button } from "../../ui/Button";

interface Props {
    controller: CanvasControllerInstance;
}

/**
 * Header action that opens the canvas. Always offered while the panel is
 * closed: it is the discoverable entry point for the canvas — including
 * starting from an empty draft (the pre-chat draft machinery persists typed
 * content until the chat's first turn adopts it).
 */
export const CanvasToggleButton = ({ controller }: Props) => {
    const { t } = useTranslation();
    const buttonRef = useRef<HTMLButtonElement>(null);
    const wasOpenRef = useRef(controller.isOpen);

    // Closing the canvas unmounts the focused control inside it while this button
    // was not mounted, so no focus-restore target survives; reclaim the lost focus.
    // Only on the close transition: the button also mounts on fresh page loads,
    // where focus must stay where the browser put it.
    useEffect(() => {
        const wasOpen = wasOpenRef.current;
        wasOpenRef.current = controller.isOpen;
        if (wasOpen && !controller.isOpen && document.activeElement === document.body) buttonRef.current?.focus();
    }, [controller.isOpen]);

    const isVisible = !controller.isOpen;
    if (!isVisible) return null;

    return (
        <Tooltip content={t("canvas.toggle")} relationship="label" positioning="below">
            <Button ref={buttonRef} appearance="subtle" icon={<PanelRight24Regular />} onClick={() => controller.setIsOpen(true)} />
        </Tooltip>
    );
};
