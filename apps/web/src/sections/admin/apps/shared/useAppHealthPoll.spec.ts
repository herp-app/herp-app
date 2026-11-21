import type { IApp, IEventLog } from "herp-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import useAppHealthPoll from "./useAppHealthPoll";
import { APP_HEALTH_POLL_WINDOW } from "./appQueries";

/**
 * @file Spec of the app page's short health poll. An `app:state` event for the page's own app
 * starts it, an event for another app does not. It only runs while the app should come up: an app
 * that is not installed, or a managed app whose container does not run, gets no poll.
 */

type LogListener = (event: IEventLog) => void;

const socket = vi.hoisted(() => {
    const listeners = new Set<LogListener>();
    return {
        listeners,
        on: (_type: string, listener: LogListener) => { listeners.add(listener); },
        off: (_type: string, listener: LogListener) => { listeners.delete(listener); },
    };
});
vi.mock("../../../../utils/socket/useSocketConnection", () => ({ default: () => [socket] }));

const APP_ID = "App.6af985b81eb7d45c726fd41e";
const OTHER_ID = "App.6af985b84011bd1a51b19fca";
const NOW = 1_700_000_000_000;

function deliver(appId: string, action: string): void {
    const event: IEventLog = {
        _hid: "EventLog.6af985b84011bd1a51b19fca",
        type: "eventLog",
        name: `app:${action}`,
        action,
        source: ["app", appId],
        payload: { content: appId },
        createdAt: new Date(),
    };
    act(() => { socket.listeners.forEach((listener) => listener(event)); });
}

function app(values: Partial<IApp> = {}): IApp {
    return { _hid: APP_ID, name: "shipping", label: "Shipping", installed: true, managed: true, containerStatus: "running", ...values } as IApp;
}

describe("useAppHealthPoll", () => {
    beforeEach(() => {
        vi.spyOn(Date, "now").mockReturnValue(NOW);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        socket.listeners.clear();
    });

    it("starts the poll on an app:state event for its own app", () => {
        const { result } = renderHook(() => useAppHealthPoll(app()));
        expect(result.current).toBeUndefined();

        deliver(APP_ID, "state");

        expect(result.current).toBe(NOW + APP_HEALTH_POLL_WINDOW);
    });

    it("starts nothing for another app or another action", () => {
        const { result } = renderHook(() => useAppHealthPoll(app()));

        deliver(OTHER_ID, "state");
        deliver(APP_ID, "update");

        expect(result.current).toBeUndefined();
    });

    it.each<[string, Partial<IApp>]>([
        ["an app that is not installed", { installed: false }],
        ["a managed app whose container was stopped", { containerStatus: "exited" }],
        ["a managed app whose container is gone", { containerStatus: "removed" }],
    ])("does not poll for %s", (_label, values) => {
        const { result } = renderHook(() => useAppHealthPoll(app(values)));

        deliver(APP_ID, "state");

        expect(result.current).toBeUndefined();
    });

    it("polls for an installed external app, which has no container", () => {
        const { result } = renderHook(() => useAppHealthPoll(app({ managed: false, containerStatus: undefined })));

        deliver(APP_ID, "state");

        expect(result.current).toBe(NOW + APP_HEALTH_POLL_WINDOW);
    });

    it("drops the poll when the reloaded record says the app stopped", () => {
        const { result, rerender } = renderHook(({ record }) => useAppHealthPoll(record), { initialProps: { record: app() } });
        deliver(APP_ID, "state");

        rerender({ record: app({ containerStatus: "exited" }) });

        expect(result.current).toBeUndefined();
    });

    it("listens to nothing while the record is not loaded", () => {
        const { result } = renderHook(() => useAppHealthPoll(undefined));

        deliver(APP_ID, "state");

        expect(result.current).toBeUndefined();
    });
});
