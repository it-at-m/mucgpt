/**
 * Validation for the assistant info link, mirroring the assistant-service
 * backend rule: empty (optional) or an absolute http(s) URL. Any other
 * scheme (javascript:, data:, ftp:, scheme-less hostnames, ...) is invalid.
 */
export const isValidInfoLink = (value: string | undefined | null): boolean => {
    const trimmed = (value ?? "").trim();
    if (trimmed === "") return true;
    let url: URL;
    try {
        url = new URL(trimmed);
    } catch {
        return false;
    }
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname !== "";
};

/** Normalized save value: trims and drops empty strings so unset links are stored as undefined. */
export const normalizeInfoLink = (value: string | undefined | null): string | undefined => {
    const trimmed = (value ?? "").trim();
    return trimmed === "" ? undefined : trimmed;
};
