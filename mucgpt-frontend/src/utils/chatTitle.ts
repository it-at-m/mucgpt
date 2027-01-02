import type { TFunction } from "i18next";

/** Titles the backend reports for a conversation until a title has been generated. */
const SERVER_PLACEHOLDER_TITLES = new Set(["New Chat", "Neuer Chat"]);

export const isPlaceholderChatTitle = (title: string | undefined, t: TFunction): boolean =>
    !title || SERVER_PLACEHOLDER_TITLES.has(title) || title === t("components.history.unnamed_chat");
