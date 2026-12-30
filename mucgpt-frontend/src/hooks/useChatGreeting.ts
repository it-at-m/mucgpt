import { useCallback, useContext, useState } from "react";
import { useTranslation } from "react-i18next";

import { UserContext } from "../pages/layout/UserContextProvider";
import { getGreetingTranslationKey, resolveSessionGreeting } from "../utils/chatGreeting";

export function useChatGreeting() {
    const { t } = useTranslation();
    const { user } = useContext(UserContext);
    const [selection, setSelection] = useState(() => resolveSessionGreeting());

    const refreshGreeting = useCallback(() => setSelection(resolveSessionGreeting()), []);

    const username = user?.given_name?.trim() || user?.name?.trim() || "";
    const greeting = t(getGreetingTranslationKey(selection, Boolean(username)), { user: username });

    return { greeting, refreshGreeting };
}
