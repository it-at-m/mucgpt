// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { QuestionInput } from "./QuestionInput";
import { requestComposerFocus } from "./composerFocus";
import { GlobalToastProvider } from "../GlobalToastHandler/GlobalToastContext";
import { TranscriptionContext, type ITranscription, type TranscriptionModelState, type TranscriptionStatus } from "../Transcription/TranscriptionContext";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const baseTranscription: ITranscription = {
    enabled: true,
    model: null,
    modelState: "ready" as TranscriptionModelState,
    status: "idle",
    modelProgress: 100,
    downloadedBytes: 0,
    totalBytes: 0,
    transcript: "",
    error: null,
    language: undefined,
    setLanguage: () => {},
    downloadModel: vi.fn(),
    retryModelLoad: () => {},
    redownloadModel: vi.fn(),
    cancelDownload: () => {},
    deleteModel: vi.fn(),
    startRecording: vi.fn().mockResolvedValue(undefined),
    cancelPendingStart: () => {},
    stopAndTranscribe: vi.fn().mockResolvedValue(undefined)
};

interface HarnessProps {
    /** Partial context overriding {@link baseTranscription}. */
    transcription?: Partial<ITranscription>;
    /** Passthrough prop for the opt-out. */
    transcriptionDisabled?: boolean;
    disabled?: boolean;
    sendDisabled?: boolean;
    onSend?: (question: string) => void;
}

/** Stateful harness: question lives in real state so transcript merges can be asserted on the textarea. */
const Harness = ({ transcription = {}, transcriptionDisabled = false, disabled = false, sendDisabled = false, onSend = () => {} }: HarnessProps) => {
    const [question, setQuestion] = useState("");
    return (
        <GlobalToastProvider>
            <TranscriptionContext.Provider value={{ ...baseTranscription, ...transcription }}>
                <QuestionInput
                    onSend={onSend}
                    disabled={disabled}
                    sendDisabled={sendDisabled}
                    question={question}
                    setQuestion={setQuestion}
                    selectedTools={[]}
                    transcriptionDisabled={transcriptionDisabled}
                    hideDisclaimer
                />
            </TranscriptionContext.Provider>
        </GlobalToastProvider>
    );
};

const micButton = () => screen.getByRole("button", { name: "components.microphonebutton.record" });

describe("QuestionInput transcription", () => {
    it("renders the microphone without any onTranscription prop when transcription is enabled", () => {
        render(<Harness />);

        expect(micButton()).toBeInTheDocument();
    });

    it("hides the microphone when transcriptionDisabled is set", () => {
        render(<Harness transcriptionDisabled />);

        expect(screen.queryByRole("button", { name: "components.microphonebutton.record" })).not.toBeInTheDocument();
    });

    it("merges live and final transcripts into the question without requiring onTranscription", async () => {
        const view = render(<Harness />);
        await act(async () => {
            fireEvent.click(micButton());
        });

        // Live transcript while recording is forwarded from the owned instance.
        await act(async () => {
            view.rerender(<Harness transcription={{ status: "recording" as TranscriptionStatus, transcript: "Hallo" }} />);
        });
        expect(screen.getByRole("textbox")).toHaveValue("Hallo");

        // Completion (status back to idle) forwards the final transcript once.
        await act(async () => {
            view.rerender(<Harness transcription={{ status: "idle" as TranscriptionStatus, transcript: "Hallo Welt" }} />);
        });
        await waitFor(() => {
            expect(screen.getByRole("textbox")).toHaveValue("Hallo Welt");
        });
    });
});

describe("QuestionInput keyboard shortcut", () => {
    it("jumps to the message field with Shift+Escape", async () => {
        render(
            <>
                <button>elsewhere</button>
                <Harness />
            </>
        );
        await userEvent.click(screen.getByRole("button", { name: "elsewhere" }));

        await userEvent.keyboard("{Shift>}{Escape}{/Shift}");

        expect(screen.getByRole("textbox")).toHaveFocus();
    });

    it("leaves Shift+Escape alone on the mobile layout", async () => {
        const matchMedia = vi
            .spyOn(window, "matchMedia")
            .mockImplementation(
                query => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList
            );
        try {
            render(
                <>
                    <button>elsewhere</button>
                    <Harness />
                </>
            );
            const elsewhere = screen.getByRole("button", { name: "elsewhere" });
            elsewhere.focus();
            const event = new KeyboardEvent("keydown", { key: "Escape", code: "Escape", shiftKey: true, bubbles: true, cancelable: true });
            expect(elsewhere.dispatchEvent(event)).toBe(true);
            expect(elsewhere).toHaveFocus();
        } finally {
            matchMedia.mockRestore();
        }
    });

    it.each([
        ["streaming", { disabled: true }],
        ["transcribing", { transcription: { status: "transcribing" as TranscriptionStatus } }]
    ])("retries a pending focus request after %s ends", (_reason, props) => {
        const view = render(
            <>
                <button>elsewhere</button>
                <Harness {...props} />
            </>
        );
        const elsewhere = screen.getByRole("button", { name: "elsewhere" });
        elsewhere.focus();
        act(() => requestComposerFocus());
        expect(elsewhere).toHaveFocus();

        view.rerender(
            <>
                <button>elsewhere</button>
                <Harness />
            </>
        );
        expect(screen.getByRole("textbox")).toHaveFocus();
        fireEvent.keyDown(document.body, { key: "Tab" });
    });

    it("defers a desktop focus request while the layout is mobile", () => {
        let mobile = false;
        const listeners = new Set<(event: MediaQueryListEvent) => void>();
        const matchMedia = vi.spyOn(window, "matchMedia").mockImplementation(
            query =>
                ({
                    get matches() {
                        return mobile;
                    },
                    media: query,
                    addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => listeners.add(listener),
                    removeEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => listeners.delete(listener)
                }) as unknown as MediaQueryList
        );
        const resize = (matches: boolean) => {
            mobile = matches;
            act(() => listeners.forEach(listener => listener({ matches } as MediaQueryListEvent)));
        };
        try {
            const view = render(
                <>
                    <button>elsewhere</button>
                    <Harness transcription={{ status: "transcribing" }} />
                </>
            );
            const elsewhere = screen.getByRole("button", { name: "elsewhere" });
            elsewhere.focus();
            act(() => requestComposerFocus());

            resize(true);
            view.rerender(
                <>
                    <button>elsewhere</button>
                    <Harness />
                </>
            );
            expect(elsewhere).toHaveFocus();

            resize(false);
            expect(screen.getByRole("textbox")).toHaveFocus();
        } finally {
            fireEvent.keyDown(document.body, { key: "Tab" });
            matchMedia.mockRestore();
        }
    });
});

describe("QuestionInput send blocking", () => {
    const sendButton = () => screen.getByRole("button", { name: "components.questioninput.send_question" });

    it("keeps the composer editable but blocks button and Enter while sendDisabled", async () => {
        const onSend = vi.fn();
        render(<Harness sendDisabled onSend={onSend} />);

        const textbox = screen.getByRole("textbox");
        await userEvent.type(textbox, "Next question");

        expect(textbox).toBeEnabled();
        expect(textbox).toHaveValue("Next question");
        expect(sendButton()).toBeDisabled();

        await userEvent.type(textbox, "{Enter}");

        expect(onSend).not.toHaveBeenCalled();
        expect(textbox).toHaveValue("Next question");
    });

    it("sends via button and Enter once sendDisabled ends", async () => {
        const onSend = vi.fn();
        const view = render(<Harness sendDisabled onSend={onSend} />);
        await userEvent.type(screen.getByRole("textbox"), "Next question");

        view.rerender(
            <Harness
                onSend={question => {
                    onSend(question);
                }}
            />
        );

        await userEvent.click(sendButton());
        expect(onSend).toHaveBeenCalledWith("Next question");

        const textbox = screen.getByRole("textbox");
        await userEvent.clear(textbox);
        await userEvent.type(textbox, "And again{Enter}");
        expect(onSend).toHaveBeenCalledWith("And again");
    });
});
