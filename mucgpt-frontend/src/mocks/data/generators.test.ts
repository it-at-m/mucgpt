import { afterEach, describe, expect, it, vi } from "vitest";

import { buildAssistant, buildAssistantCreateResponse } from "./generators";

const hasBrainstorming = (assistant: ReturnType<typeof buildAssistant>): boolean =>
    assistant.latest_version.tools?.some(tool => tool.id === "Brainstorming") ?? false;

afterEach(() => {
    vi.restoreAllMocks();
});

describe("assistant generators", () => {
    it.each([
        ["buildAssistant", buildAssistant, 0.99, true],
        ["buildAssistant", buildAssistant, 0, false],
        ["buildAssistantCreateResponse", buildAssistantCreateResponse, 0.99, true],
        ["buildAssistantCreateResponse", buildAssistantCreateResponse, 0, false]
    ])("%s only includes Brainstorming when randomly selected", (_name, build, random, expected) => {
        vi.spyOn(Math, "random").mockReturnValue(random);

        expect(hasBrainstorming(build())).toBe(expected);
    });

    it("preserves an explicit empty tool selection", () => {
        vi.spyOn(Math, "random").mockReturnValue(0.99);

        const generated = buildAssistantCreateResponse({
            latest_version: {
                ...buildAssistantCreateResponse().latest_version,
                tools: []
            }
        });

        expect(generated.latest_version.tools).toEqual([]);
    });
});
