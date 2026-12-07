/**
 * Validation for the assistant info link, mirroring the assistant-service
 * backend rule: empty (optional) or an absolute https URL (the explicit
 * `https://` separator is required — `https:example.com` is rejected, as is
 * anything over the backend's 2048-character limit, counted in Unicode code
 * points like Python's len()). Any other scheme (http:, javascript:, data:,
 * ftp:, scheme-less hostnames, ...) is invalid.
 */
export const INFO_LINK_MAX_LENGTH = 2048;

export const isValidInfoLink = (value: string | undefined | null): boolean => {
    const trimmed = (value ?? "").trim();
    if (trimmed === "") return true;
    if (!trimmed.startsWith("https://")) return false;
    // Mirrors the backend rule: no whitespace or control characters anywhere.
    if ([...trimmed].some(ch => /\s/.test(ch) || ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f)) return false;
    if ([...trimmed].length > INFO_LINK_MAX_LENGTH) return false;
    let url: URL;
    try {
        url = new URL(trimmed);
    } catch {
        return false;
    }
    return url.protocol === "https:" && url.hostname !== "";
};

/** Normalized save value: trims and drops empty strings so unset links are stored as undefined. */
export const normalizeInfoLink = (value: string | undefined | null): string | undefined => {
    const trimmed = (value ?? "").trim();
    return trimmed === "" ? undefined : trimmed;
};
