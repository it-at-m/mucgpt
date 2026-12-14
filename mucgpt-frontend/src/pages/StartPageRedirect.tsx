import { useState } from "react";
import { Navigate, useLocation } from "react-router-dom";

/**
 * The start page is a new empty free chat. The `new` token makes this work from inside a running chat as well,
 * and replacing keeps a single history entry while forwarding links like `/?q=…`.
 */
const StartPageRedirect = () => {
    const { search } = useLocation();
    const [target] = useState(() => {
        const params = new URLSearchParams(search);
        params.set("new", String(Date.now()));
        return { pathname: "/chat", search: `?${params.toString()}` };
    });
    return <Navigate to={target} replace />;
};

export default StartPageRedirect;
