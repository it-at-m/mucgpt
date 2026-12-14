import { isAllowedForSession, openExternalUrl, paramsWereStripped, requestExternalLink } from "./externalLinkGuard";
import type { UrlPolicyKind } from "./markdownLinkPolicy";

interface LinkActivationEvent {
    type: string;
    button: number;
    preventDefault(): void;
}

/** Guard ordinary and middle-click activation; leave other auxiliary clicks to the browser. */
export const handleLinkActivation = (
    event: LinkActivationEvent,
    kind: UrlPolicyKind,
    url: string,
    options: { rawUrl: string; openExplicitly?: boolean }
): boolean => {
    if (kind === "blocked" || (event.type === "auxclick" && event.button !== 1)) return false;
    if (kind === "sanitized" && !isAllowedForSession(url)) {
        event.preventDefault();
        requestExternalLink(url, { strippedParams: paramsWereStripped(options.rawUrl, url) });
        return true;
    }
    if (options.openExplicitly) {
        event.preventDefault();
        openExternalUrl(url);
        return true;
    }
    return false;
};
