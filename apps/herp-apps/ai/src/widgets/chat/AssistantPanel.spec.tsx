/**
 * @jest-environment jsdom
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PalettePanelProps } from "herp-widget";
import { CONVERSATION_KEY } from "./conversationStorage.js";

/**
 * @file Specs of the palette panel as the host renders it, in jsdom with react-dom and `act` (no
 * Testing Library). herp-widget and herp-ui are the host's modules, so they are stood in for: the
 * kit by plain elements, the runtime by `useT` and a spied `useOpenRecord`. The app answers through
 * a fake `appFetch`: a start, a stream that is not there (so the client polls) and one poll with the
 * whole answer. The panel tells the host about a finished answer only while it is hidden, a record
 * link opens the record in a new herp tab and then hides the palette, "New question" forgets the conversation and the
 * palette's row "Continue" and stays open with the caret in the field, and the follow-up field gets the focus when
 * the panel is shown again. The panel hands the host its last question for the row "Continue", and
 * an empty question opens the kept conversation without sending anything.
 */

type Props = { children?: React.ReactNode; [key: string]: unknown };

const openRecord = jest.fn<(hid: string, options?: { mode?: "modal" | "tab" | "pane" }) => void>();

jest.unstable_mockModule("herp-widget", () => ({
    useT: () => (text: string, replace?: Record<string, string>) => Object.entries(replace ?? {}).reduce((result, [key, value]) => result.replace(key, () => value), text),
    useOpenRecord: () => openRecord,
}));

/** A kit part as a plain element that keeps the props a spec looks for. */
function plain(tag: "div" | "span") {
    return ({ children }: Props) => React.createElement(tag, null, children);
}

jest.unstable_mockModule("herp-ui", () => ({
    Stack: plain("div"),
    Text: plain("span"),
    Tooltip: ({ children }: Props) => React.createElement(React.Fragment, null, children),
    CircularProgress: () => null,
    Collapse: () => null,
    Icon: ({ name }: Props & { name?: string }) => React.createElement("span", { "data-icon": name }),
    Alert: ({ children, action }: Props & { action?: React.ReactNode }) => React.createElement("div", { role: "alert" }, children, action),
    Button: ({ children, onClick }: Props & { onClick?: () => void }) => React.createElement("button", { type: "button", onClick }, children),
    IconButton: ({ onClick, disabled, children, ...rest }: Props & { onClick?: () => void; disabled?: boolean }) =>
        React.createElement("button", { type: "button", onClick, disabled, "aria-label": rest["aria-label"] }, children),
    Link: ({ children, onClick, title }: Props & { onClick?: () => void; title?: string }) => React.createElement("button", { type: "button", onClick, title }, children),
    TextField: React.forwardRef<HTMLTextAreaElement, Props & { value: string; onValueChange(text: string): void; placeholder?: string }>(
        function TextField({ value, onValueChange, placeholder }, ref) {
            return React.createElement("textarea", { ref, value, placeholder, onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => onValueChange(event.target.value) });
        },
    ),
}));

const { default: AssistantPanel } = await import("./AssistantPanel.js");

const TURN = "0b0e7c5e-3f0a-4c0e-9d57-0d6c1f1f2a10";
const HID = "Content__crm__customer.65ab12cd34ef56ab78cd90ef";
const RUNNING = "7d1b6f0a-52a4-4b53-8f2e-6a55f0f6b9a1";

/** The slice of a fetch Response the panel reads. */
interface IFakeAnswer {
    status: number;
    ok: boolean;
    headers: { get(name: string): string | null };
    body: null;
    json(): Promise<unknown>;
}

function answer(status: number, body: unknown): IFakeAnswer {
    return { status, ok: status >= 200 && status < 300, headers: { get: () => "application/json" }, body: null, json: async () => body };
}

/** The app: it starts the turn, has no stream, and answers the first poll with the whole answer. */
function fakeApp(text: string) {
    const paths: string[] = [];
    const appFetch = async (path: string, init?: RequestInit): Promise<Response> => {
        paths.push(path);
        if (path.startsWith(`/turns/${RUNNING}?`)) {
            // The running answer: its poll waits until the panel stops reading.
            return new Promise<Response>((_resolve, reject) => {
                init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
            });
        }
        const reply = path === "/turns" ? answer(202, { turnId: TURN })
            : path.includes("/stream") ? answer(503, {})
                : answer(200, { events: [{ seq: 0, type: "text", text }, { seq: 1, type: "done", state: "done" }], next: 2, done: true });
        // The fake has every part of a Response the panel reads.
        return reply as unknown as Response;
    };
    return { appFetch, paths };
}

/** Lets the panel's requests and renders settle. */
async function settle(): Promise<void> {
    for (let round = 0; round < 5; round += 1) {
        await act(async () => { await new Promise<void>((resolve) => setTimeout(resolve, 0)); });
    }
}

let container: HTMLDivElement;
let root: Root;

function host(text: string, visible: boolean, question = "Who is ACME?", via: PalettePanelProps["via"] = "search") {
    const app = fakeApp(text);
    const props: PalettePanelProps = {
        question,
        via,
        openedAt: 1,
        appFetch: app.appFetch,
        notify: jest.fn<() => void>(),
        close: jest.fn<() => void>(),
        hide: jest.fn<() => void>(),
        setResume: jest.fn<(label: string | null) => void>(),
        visible,
    };
    return { props, app };
}

async function render(props: PalettePanelProps): Promise<void> {
    await act(async () => { root.render(React.createElement(AssistantPanel, props)); });
    await settle();
}

beforeAll(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
    window.sessionStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => { root.unmount(); });
    container.remove();
});

describe("AssistantPanel", () => {

    it("asks the question from the palette and shows the answer", async () => {
        const { props, app } = host("A customer.", true);

        await render(props);

        expect(app.paths[0]).toBe("/turns");
        expect(container.textContent).toContain("Who is ACME?");
        expect(container.textContent).toContain("A customer.");
    });

    it("tells the host about a finished answer only while it is hidden", async () => {
        const shown = host("Done.", true);
        await render(shown.props);
        expect(shown.props.notify).not.toHaveBeenCalled();
        await act(async () => { root.unmount(); });
        window.sessionStorage.clear();
        root = createRoot(container);

        const hidden = host("Done.", false);
        await render(hidden.props);

        expect(hidden.props.notify).toHaveBeenCalledTimes(1);
    });

    it("opens a record of the answer in a new tab and then hides the palette", async () => {
        const { props } = host(`It is ACME (${HID}).`, true);
        await render(props);

        const link = container.querySelector<HTMLButtonElement>(`button[title$="${HID}"]`);
        expect(link).not.toBeNull();
        await act(async () => { link?.click(); });

        expect(openRecord).toHaveBeenCalledWith(HID, { mode: "tab" });
        expect(props.hide).toHaveBeenCalledTimes(1);
        expect(openRecord.mock.invocationCallOrder[0]).toBeLessThan(jest.mocked(props.hide).mock.invocationCallOrder[0]);
    });

    it("hands the host its last question for the row Continue", async () => {
        const { props } = host("Done.", true);

        await render(props);

        expect(jest.mocked(props.setResume).mock.calls.at(-1)).toEqual(["Who is ACME?"]);
    });

    it("shows a palette question that waits for the running answer", async () => {
        window.sessionStorage.setItem(CONVERSATION_KEY, JSON.stringify({
            version: 1,
            draft: "",
            turns: [{ key: "a", turnId: RUNNING, text: "Who is ACME?", answer: "Look", tools: [], status: "running", next: 1 }],
        }));
        const { props, app } = host("unused", true, "And since when?", "command");

        await render(props);

        expect(app.paths.filter((path) => path === "/turns")).toEqual([]);
        expect(container.textContent).toContain("Will be sent when the current answer is done: And since when?");
    });

    it("starts a new conversation when it is chosen again from a search while it is mounted", async () => {
        const first = host("A customer.", true);
        await render(first.props);
        expect(container.textContent).toContain("Who is ACME?");

        await render({ ...first.props, question: "What is new?", via: "search", openedAt: 2 });

        expect(first.app.paths.filter((path) => path === "/turns")).toHaveLength(2);
        expect(container.textContent).not.toContain("Who is ACME?");
        expect(container.textContent).toContain("What is new?");
    });

    it("follows up when it is chosen again by its command while it is mounted", async () => {
        const first = host("A customer.", true);
        await render(first.props);

        await render({ ...first.props, question: "Since when?", via: "command", openedAt: 2 });

        expect(container.textContent).toContain("Who is ACME?");
        expect(container.textContent).toContain("Since when?");
    });

    it("opens the kept conversation for an empty question and sends nothing", async () => {
        const first = host("A customer.", true);
        await render(first.props);
        await act(async () => { await new Promise<void>((resolve) => setTimeout(resolve, 400)); });
        await act(async () => { root.unmount(); });
        root = createRoot(container);

        const again = host("unused", true, "", "resume");
        await render(again.props);

        expect(again.app.paths).toEqual([]);
        expect(container.textContent).toContain("Who is ACME?");
        expect(container.textContent).toContain("A customer.");
        expect(jest.mocked(again.props.setResume).mock.calls.at(-1)).toEqual(["Who is ACME?"]);
    });

    it("forgets the conversation and its row Continue on New question, and stays open for the next question", async () => {
        const { props } = host("Done.", true);
        await render(props);
        // The panel bundles its writes to the tab's storage for a moment.
        await act(async () => { await new Promise<void>((resolve) => setTimeout(resolve, 400)); });
        expect(window.sessionStorage.getItem(CONVERSATION_KEY)).not.toBeNull();
        (document.activeElement as HTMLElement | null)?.blur();

        const button = container.querySelector<HTMLButtonElement>('button[aria-label="New question"]');
        await act(async () => { button?.click(); });
        await settle();

        expect(props.close).not.toHaveBeenCalled();
        expect(window.sessionStorage.getItem(CONVERSATION_KEY)).toBeNull();
        expect(jest.mocked(props.setResume).mock.calls.at(-1)).toEqual([null]);
        expect(container.textContent).not.toContain("Who is ACME?");
        expect(container.textContent).toContain("Ask the assistant a question.");
        expect(document.activeElement).toBe(container.querySelector("textarea"));

        // Nothing is written back later, also not when the host unmounts the panel.
        await act(async () => { await new Promise<void>((resolve) => setTimeout(resolve, 400)); });
        await act(async () => { root.unmount(); });
        root = createRoot(container);
        expect(window.sessionStorage.getItem(CONVERSATION_KEY)).toBeNull();
    });

    it("has the button New question at the top, and no buttons below the answer", async () => {
        const { props } = host("Done.", true);
        await render(props);

        const buttons = Array.from(container.querySelectorAll("button"));
        expect(buttons[0].getAttribute("aria-label")).toBe("New question");
        expect(buttons.map((button) => button.getAttribute("aria-label") ?? button.textContent)).toEqual(["New question", "Send"]);
    });

    it("has one round button at the end of the input row: Send, and Stop while an answer runs", async () => {
        window.sessionStorage.setItem(CONVERSATION_KEY, JSON.stringify({
            version: 1,
            draft: "",
            turns: [{ key: "a", turnId: RUNNING, text: "Who is ACME?", answer: "Look", tools: [], status: "running", next: 1 }],
        }));
        const { props } = host("unused", true, "", "resume");
        await render(props);

        expect(container.querySelector('button[aria-label="Send"]')).toBeNull();
        expect(container.querySelector('button[aria-label="Stop"] [data-icon="stop_circle"]')).not.toBeNull();

        await act(async () => { root.unmount(); });
        window.sessionStorage.clear();
        root = createRoot(container);
        await render(host("Done.", true).props);

        expect(container.querySelector('button[aria-label="Stop"]')).toBeNull();
        expect(container.querySelector('button[aria-label="Send"] [data-icon="arrow_circle_up"]')).not.toBeNull();
    });

    it("puts the caret into the follow-up field when it is shown again", async () => {
        const { props } = host("Done.", false);
        await render(props);
        (document.activeElement as HTMLElement | null)?.blur();
        expect(document.activeElement).not.toBe(container.querySelector("textarea"));

        await render({ ...props, visible: true });

        expect(document.activeElement).toBe(container.querySelector("textarea"));
    });
});
