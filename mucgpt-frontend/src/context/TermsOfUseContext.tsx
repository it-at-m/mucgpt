import { createContext } from "react";

/** Whether the user accepted the terms of use for today; until then the terms dialog covers the app. */
export const TermsOfUseContext = createContext<boolean>(true);
