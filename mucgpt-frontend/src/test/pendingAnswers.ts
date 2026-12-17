import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect } from "vitest";

type RunHandlers = {
    onTextMessageContentEvent: (params: unknown) => void;
    onRunFinishedEvent: (params: unknown) => void;
    onRunErrorEvent: (params: unknown) => void;
};

let finishers: Array<(answer: string) => void> = [];
let failers: Array<() => void> = [];

/** Stands in for MucgptAgUiAgent: each sent question waits until the test finishes or fails its answer. */
export class PendingAnswerAgent {
    pendingInterrupts = [];

    subscribe() {
        return { unsubscribe: () => undefined };
    }

    runAgent(_input: unknown, handlers: RunHandlers): Promise<void> {
        return new Promise(resolve => {
            finishers.push(answer => {
                handlers.onTextMessageContentEvent({ event: { delta: answer } });
                handlers.onRunFinishedEvent({ event: { usage: [] } });
                resolve();
            });
            failers.push(() => {
                handlers.onRunErrorEvent({ event: { message: "Provider failure", code: "server_error" } });
                resolve();
            });
        });
    }
}

export const resetPendingAnswers = () => {
    finishers = [];
    failers = [];
};

export const composer = () => screen.getByPlaceholderText(/^chat\.prompt/);

export const send = async (question: string) => {
    await userEvent.type(composer(), `${question}{Enter}`);
    await waitFor(() => expect(finishers).toHaveLength(1));
};

export const finishAnswer = (answer: string) =>
    act(() => {
        failers.shift();
        finishers.shift()!(answer);
    });

export const failAnswer = () =>
    act(() => {
        finishers.shift();
        failers.shift()!();
    });
