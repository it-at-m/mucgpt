import { useCallback, useEffect, useState } from "react";

import { STORAGE_KEYS } from "./LayoutHelper";

const DAY_CHECK_INTERVAL_MS = 60_000;

const getToday = () => {
    const now = new Date();
    return `${now.getDate()}-${now.getMonth() + 1}-${now.getFullYear()}`;
};

/** The terms of use have to be accepted once per day, also when the app stays open overnight. */
export const useTermsOfUseAcceptance = () => {
    const [today, setToday] = useState(getToday);
    const [acceptedOn, setAcceptedOn] = useState(() => localStorage.getItem(STORAGE_KEYS.TERMS_OF_USE_READ));

    useEffect(() => {
        const interval = window.setInterval(() => setToday(getToday()), DAY_CHECK_INTERVAL_MS);
        return () => window.clearInterval(interval);
    }, []);

    const accept = useCallback(() => {
        const acceptedToday = getToday();
        localStorage.setItem(STORAGE_KEYS.TERMS_OF_USE_READ, acceptedToday);
        setToday(acceptedToday);
        setAcceptedOn(acceptedToday);
    }, []);

    return { accepted: acceptedOn === today, accept };
};
