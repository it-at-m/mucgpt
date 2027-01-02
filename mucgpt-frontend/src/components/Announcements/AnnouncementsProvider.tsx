import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { announcementsApi } from "../../api/core-client";
import type { Announcements } from "../../api/models";

const REFRESH_INTERVAL_MS = 5 * 60 * 1000;
const NO_ANNOUNCEMENTS: Announcements = { info: null, warning: null };

const AnnouncementsContext = createContext<Announcements>(NO_ANNOUNCEMENTS);

export const useAnnouncements = () => useContext(AnnouncementsContext);

export const AnnouncementsProvider = ({ children }: { children: ReactNode }) => {
    const [announcements, setAnnouncements] = useState(NO_ANNOUNCEMENTS);

    useEffect(() => {
        const refresh = () => {
            if (document.visibilityState !== "visible") return;
            // A failed refresh keeps the last state, so a warning stays visible while the backend is down.
            announcementsApi()
                .then(setAnnouncements)
                .catch(error => console.error("Failed to load announcements:", error));
        };

        refresh();
        const intervalId = window.setInterval(refresh, REFRESH_INTERVAL_MS);
        document.addEventListener("visibilitychange", refresh);

        return () => {
            window.clearInterval(intervalId);
            document.removeEventListener("visibilitychange", refresh);
        };
    }, []);

    return <AnnouncementsContext.Provider value={announcements}>{children}</AnnouncementsContext.Provider>;
};
