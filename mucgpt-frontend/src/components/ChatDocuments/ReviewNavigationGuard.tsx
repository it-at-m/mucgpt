import { useContext, type ReactNode } from "react";
import { UNSAFE_DataRouterContext, useBlocker } from "react-router-dom";

type Blocker = ReturnType<typeof useBlocker>;
type Props = { when: boolean; children: (blocker: Blocker | null) => ReactNode };

function DataRouterGuard({ when, children }: Props) {
    const blocker = useBlocker(when);
    return children(blocker);
}

/** The app uses a data router; isolated component tests may not have one. */
export function ReviewNavigationGuard({ when, children }: Props) {
    const dataRouter = useContext(UNSAFE_DataRouterContext);
    return dataRouter ? <DataRouterGuard when={when}>{children}</DataRouterGuard> : children(null);
}
