import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";

import { UserContext } from "../pages/layout/UserContextProvider";
import { getGreetingTranslationKey, resolveSessionGreeting } from "../utils/chatGreeting";

export function useChatGreeting(): string {
    const { t } = useTranslation();
    const { user } = useContext(UserContext);
    const [selection] = useState(() => resolveSessionGreeting());

    const username = (user?.given_name || user?.name || "").trim();
    return t(getGreetingTranslationKey(selection, Boolean(username)), { user: username });
}
