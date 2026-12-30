// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import type { User } from "../api/models";
import { UserContext } from "../pages/layout/UserContextProvider";
import { useChatGreeting } from "./useChatGreeting";

vi.mock("react-i18next", () => ({
    useTranslation: () => ({ t: (key: string, options: { user: string }) => `${key.split(".")[2]}:${options.user}` })
}));

beforeEach(() => sessionStorage.clear());

it.each<[string, User | null, string]>([
    ["the given name", { given_name: " Max ", name: "Max Mustermann" }, "named:Max"],
    ["the full name when the given name is blank", { given_name: "  ", name: "Max Mustermann" }, "named:Max Mustermann"],
    ["no name when all names are blank", { given_name: " ", name: " " }, "nameless:"],
    ["no name when the user is unknown", null, "nameless:"]
])("greets with %s", (_name, user, expected) => {
    const wrapper = ({ children }: { children: ReactNode }) => (
        <UserContext.Provider value={{ user, isAdmin: false, isLoading: false, error: null }}>{children}</UserContext.Provider>
    );

    const { result } = renderHook(() => useChatGreeting(), { wrapper });

    expect(result.current.greeting).toBe(expected);
});
