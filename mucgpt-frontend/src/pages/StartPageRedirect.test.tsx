// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, RouterProvider, Routes, createHashRouter, useLocation } from "react-router-dom";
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

it("keeps parameters from the query in front of the hash", () => {
    window.history.replaceState(null, "", "/?q=Hallo#/");
    const router = createHashRouter([
        { index: true, element: <StartPageRedirect /> },
        { path: "chat", element: <CurrentLocation /> }
    ]);

    render(<RouterProvider router={router} />);

    expect(screen.getByTestId("location").textContent).toMatch(/^\/chat\?q=Hallo&new=\d+$/);
});
