// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { expect, it } from "vitest";

import StartPageRedirect from "./StartPageRedirect";

const CurrentLocation = () => {
    const location = useLocation();
    return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
};

it.each([
    ["/", /^\/chat\?new=\d+$/],
    ["/?q=Hallo&tools=search&documents=a%2Cb", /^\/chat\?q=Hallo&tools=search&documents=a%2Cb&new=\d+$/]
])("opens a new empty free chat from %s", (start, expected) => {
    render(
        <MemoryRouter initialEntries={[start]}>
            <Routes>
                <Route index element={<StartPageRedirect />} />
                <Route path="chat" element={<CurrentLocation />} />
            </Routes>
        </MemoryRouter>
    );

    expect(screen.getByTestId("location").textContent).toMatch(expected);
});
