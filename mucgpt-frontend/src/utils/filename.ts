/** Characters forbidden in a file base name (incl. dots, so no stray extensions). */
const ILLEGAL_FILENAME_CHARS = /[./\\:*?"<>|]/g;

/** Sanitizes a file base name; returns "" when nothing usable remains. */
export const sanitizeFilenamePart = (name: string): string => {
    const cleaned = name.replace(ILLEGAL_FILENAME_CHARS, "_").trim();
    if (!cleaned || /^_+$/.test(cleaned) || !/[\p{L}\p{N}]/u.test(cleaned)) {
        return "";
    }
    return cleaned;
};

export const sanitizeFilename = (name: string, fallback: string): string => sanitizeFilenamePart(name) || fallback;
