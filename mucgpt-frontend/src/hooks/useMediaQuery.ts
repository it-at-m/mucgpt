import { useEffect, useState } from "react";

/** Whether the viewport currently matches the media query; updates when it changes. */
export const useMediaQuery = (query: string) => {
    const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
    useEffect(() => {
        const media = window.matchMedia(query);
        setMatches(media.matches);
        const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);
        media.addEventListener("change", onChange);
        return () => media.removeEventListener("change", onChange);
    }, [query]);
    return matches;
};
