import type { IApp, IAppLogLine, IListResponse } from "herp-types";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import type { QuietRequestConfig } from "../../../../../utils/quietStatuses";
import Axios, { AxiosError, AxiosHeaders } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "../../../../../../test/util/test-utils";
import AppManageLogs from "./AppManageLogs";

/**
 * @file Spec of the container log tab with the real <Form>. It reads the last 200 lines when it
 * opens and shows each line, stderr lines marked. While a full read runs it says so, and it says
 * the log is empty only after a read landed. A refusal shows one line and stays out of the
 * system-log bar. Lines, Live and the filter are form fields: a new tail reads again, live asks
 * every 3 seconds for the lines since the last one and adds only the newer ones, without building
 * the lines it already shows again, and the filter works in the browser. Live is a herp-ui Switch
 * and the tail a herp-ui Select, which opens on a full press.
 */

vi.mock("../../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const APP_ID = "App.6af996f45027d69db53dfe52";
const APP: IApp = {
    _hid: APP_ID, type: "app", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "pdf", label: "PDF",
    host: "pdf", port: 6100, version: "1.0.0", installed: true, managed: true, containerId: "pdf-herp-app",
};

const STARTED: IAppLogLine = { stream: "stdout", time: "2026-11-15T10:00:00.100000000Z", line: "started on port 6100" };
const BOOM: IAppLogLine = { stream: "stderr", time: "2026-11-15T10:00:01.000000000Z", line: "boom: no gotenberg" };
const LATER: IAppLogLine = { stream: "stdout", time: "2026-11-15T10:00:05.000000000Z", line: "rendered invoice" };

const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
const respond = <T,>(data: T, status = 200): AxiosResponse<T> => ({ data, status, statusText: "", headers: {}, config });
const list = (data: Array<IAppLogLine>): IListResponse<IAppLogLine> => ({ data, length: data.length });

type LogCall = { url: string; params: Record<string, unknown>; quietStatuses?: Array<number> };
const calls: Array<LogCall> = [];
let answer: (params: Record<string, unknown>) => Promise<AxiosResponse<IListResponse<IAppLogLine>>>;

beforeEach(() => {
    calls.length = 0;
    answer = async () => respond(list([STARTED, BOOM]));
    vi.spyOn(Axios, "get").mockImplementation((async (url: string, request?: QuietRequestConfig) => {
        const params = (request?.params ?? {}) as Record<string, unknown>;
        calls.push({ url, params, quietStatuses: request?.quietStatuses });
        return answer(params);
    }) as unknown as typeof Axios.get);
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

const logCalls = () => calls.filter((call) => call.url.endsWith(`/apps/${APP_ID}/logs`));

/** A full press: the herp-ui Select (Base UI) opens and picks on it, not on a mousedown or click alone as MUI did. */
const press = async (element: HTMLElement): Promise<void> => {
    await act(async () => {
        fireEvent.pointerDown(element);
        fireEvent.mouseDown(element);
        fireEvent.pointerUp(element);
        fireEvent.mouseUp(element);
        fireEvent.click(element);
    });
};

/** The Live switch (a herp-ui Switch, named by the field's label). */
const liveSwitch = () => screen.getByRole("switch", { name: /Live/ });

describe("AppManageLogs", () => {
    it("reads the last 200 lines when it opens and marks the stderr lines", async () => {
        render(<AppManageLogs app={APP} />);

        expect(await screen.findByText(/started on port 6100/)).toBeTruthy();
        expect(screen.getByText(/boom: no gotenberg/).closest("[data-stream]")?.getAttribute("data-stream")).toBe("stderr");
        expect(screen.getByText(/started on port 6100/).closest("[data-stream]")?.getAttribute("data-stream")).toBe("stdout");
        expect(logCalls().map((call) => call.params)).toEqual([{ tail: 200 }]);
    });

    it("says it is reading until the first read lands, and only then that the log is empty", async () => {
        let land: (value: AxiosResponse<IListResponse<IAppLogLine>>) => void = () => undefined;
        answer = () => new Promise((resolve) => { land = resolve; });
        render(<AppManageLogs app={APP} />);

        expect(await screen.findByText("Loading…")).toBeTruthy();
        expect(screen.queryByText("The log is empty.")).toBeNull();

        await act(async () => {
            land(respond(list([])));
        });

        expect(await screen.findByText("The log is empty.")).toBeTruthy();
        expect(screen.queryByText("Loading…")).toBeNull();
    });

    it("keeps the old lines and says it is reading while a new tail is read", async () => {
        render(<AppManageLogs app={APP} />);
        await screen.findByText(/started on port 6100/);
        let land: (value: AxiosResponse<IListResponse<IAppLogLine>>) => void = () => undefined;
        answer = () => new Promise((resolve) => { land = resolve; });

        await press(screen.getByRole("combobox"));
        await press(within(await screen.findByRole("listbox")).getByRole("option", { name: "1000" }));

        expect(await screen.findByText("Loading…")).toBeTruthy();
        expect(screen.getByText(/started on port 6100/)).toBeTruthy();

        await act(async () => {
            land(respond(list([STARTED, BOOM, LATER])));
        });

        expect(await screen.findByText(/rendered invoice/)).toBeTruthy();
        expect(screen.queryByText("Loading…")).toBeNull();
    });

    it("keeps the lines it shows when a live poll pushes the oldest one out of the tail", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const many = Array.from({ length: 200 }, (_, index): IAppLogLine => ({
            stream: "stdout", time: `2026-11-15T10:00:${String(Math.floor(index / 10)).padStart(2, "0")}.${String(index % 10)}00000000Z`, line: `line ${index}`,
        }));
        answer = async () => respond(list(many));
        render(<AppManageLogs app={APP} />);
        const kept = (await screen.findByText(/line 150$/)).closest("[data-stream]");
        const newest: IAppLogLine = { stream: "stdout", time: "2026-11-15T10:01:00.000000000Z", line: "rendered invoice" };
        answer = async (params) => respond(list(params.since ? [many[199], newest] : many));

        fireEvent.click(liveSwitch());
        await act(async () => {
            await vi.advanceTimersByTimeAsync(3000);
        });

        expect(await screen.findByText(/rendered invoice/)).toBeTruthy();
        expect(screen.queryByText(/line 0$/)).toBeNull();
        // The same element, not a new one: the key of a line does not depend on its place in the list.
        expect(screen.getByText(/line 150$/).closest("[data-stream]")).toBe(kept);
    });

    it("says when the log is empty", async () => {
        answer = async () => respond(list([]));
        render(<AppManageLogs app={APP} />);

        expect(await screen.findByText("The log is empty.")).toBeTruthy();
    });

    it("shows why the log could not be read, and keeps that answer out of the log bar", async () => {
        answer = async () => {
            throw new AxiosError("Request failed with status code 503", AxiosError.ERR_BAD_RESPONSE, config, undefined,
                respond({ message: "Could not read logs of pdf-herp-app: configured logging driver does not support reading" }, 503));
        };
        render(<AppManageLogs app={APP} />);

        expect(await screen.findByText(/configured logging driver does not support reading/)).toBeTruthy();
        expect(logCalls()[0].quietStatuses).toEqual(expect.arrayContaining([400, 403, 503]));
    });

    it("reads again with the tail the viewer picks", async () => {
        render(<AppManageLogs app={APP} />);
        await screen.findByText(/started on port 6100/);

        await press(screen.getByRole("combobox"));
        await press(within(await screen.findByRole("listbox")).getByRole("option", { name: "1000" }));

        await waitFor(() => expect(logCalls().map((call) => call.params)).toEqual([{ tail: 200 }, { tail: 1000 }]));
    });

    it("reads again on Reload", async () => {
        render(<AppManageLogs app={APP} />);
        await screen.findByText(/started on port 6100/);

        fireEvent.click(screen.getByRole("button", { name: /Reload/ }));

        await waitFor(() => expect(logCalls()).toHaveLength(2));
    });

    it("asks every 3 seconds for the lines since the last one while live is on, and adds only the newer ones", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        render(<AppManageLogs app={APP} />);
        await screen.findByText(/started on port 6100/);
        // Docker sends the line of the since time again.
        answer = async (params) => respond(list(params.since ? [BOOM, LATER] : [STARTED, BOOM]));

        fireEvent.click(liveSwitch());
        await act(async () => {
            await vi.advanceTimersByTimeAsync(3000);
        });

        expect(await screen.findByText(/rendered invoice/)).toBeTruthy();
        expect(screen.getAllByText(/boom: no gotenberg/)).toHaveLength(1);
        expect(logCalls()[1].params).toEqual({ tail: 200, since: BOOM.time });

        // Live off: no more polls.
        fireEvent.click(liveSwitch());
        const asked = logCalls().length;
        await act(async () => {
            await vi.advanceTimersByTimeAsync(6000);
        });
        expect(logCalls()).toHaveLength(asked);
    });

    it("filters the lines in the browser", async () => {
        render(<AppManageLogs app={APP} />);
        await screen.findByText(/started on port 6100/);

        fireEvent.change(screen.getByLabelText(/Filter lines/), { target: { value: "BOOM" } });

        await waitFor(() => expect(screen.queryByText(/started on port 6100/)).toBeNull());
        expect(screen.getByText(/boom: no gotenberg/)).toBeTruthy();
        expect(logCalls()).toHaveLength(1);
    });
});
