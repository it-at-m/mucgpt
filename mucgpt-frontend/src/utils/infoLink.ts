/**
 * Validation for the assistant info link, mirroring the assistant-service
 * backend rule: empty (optional) or an absolute https URL (the explicit
 * `https://` separator is required — `https:example.com` is rejected, as is
 * anything over the backend's 2048-character limit, counted in Unicode code
 * points like Python's len()). Any other scheme (http:, javascript:, data:,
 * ftp:, scheme-less hostnames, ...) is invalid.
 */
export const INFO_LINK_MAX_LENGTH = 2048;

// Python's str.strip/isspace includes U+0085 and U+001C–U+001F, unlike JS trim/\s.
const isBackendWhitespace = (ch: string): boolean => /\p{White_Space}/u.test(ch) || (ch.charCodeAt(0) >= 0x1c && ch.charCodeAt(0) <= 0x1f);
const trimBackendWhitespace = (value: string): string => {
    let start = 0;
    let end = value.length;
    while (start < end && isBackendWhitespace(value[start])) start++;
    while (end > start && isBackendWhitespace(value[end - 1])) end--;
    return value.slice(start, end);
};

export const isValidInfoLink = (value: string | undefined | null): boolean => {
    const trimmed = trimBackendWhitespace(value ?? "");
    if (trimmed === "") return true;
    if (!/^https:\/\//i.test(trimmed)) return false;
    // WHATWG URL parsing normalizes extra slashes, but the backend requires
    // urlparse() to find a non-empty authority in the original input.
    const authority = /^https:\/\/([^/?#]+)/i.exec(trimmed)?.[1];
    if (!authority) return false;
    // Mirrors the backend rule: no whitespace or control characters anywhere.
    if ([...trimmed].some(ch => isBackendWhitespace(ch) || ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f)) return false;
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
    const trimmed = trimBackendWhitespace(value ?? "");
    return trimmed === "" ? undefined : trimmed;
};
