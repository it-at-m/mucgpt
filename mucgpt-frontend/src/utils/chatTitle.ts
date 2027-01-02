/** Stored as the chat name until a title exists, so it must stay recognizable after a language change. */
export const UNNAMED_CHAT_TITLES = {
    DE: "Unbenannter Chat",
    EN: "Unnamed chat",
    BA: "Unbenannter Chat",
    FR: "Chat sans nom",
    UK: "Чат без назви"
} as const;

/** The last two are reported by the backend until a title has been generated. */
const PLACEHOLDER_TITLES = new Set<string>([...Object.values(UNNAMED_CHAT_TITLES), "New Chat", "Neuer Chat"]);

export const isPlaceholderChatTitle = (title: string | undefined): boolean => !title || PLACEHOLDER_TITLES.has(title);
