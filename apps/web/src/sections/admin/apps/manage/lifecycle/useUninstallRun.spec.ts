import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosError, AxiosHeaders } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import useUninstallRun from "./useUninstallRun";

/**
 * @file Spec of the uninstall run of the lifecycle card. A start opens the progress window, posts
 * the uninstall and remembers the time, so the progress shows only this run. A finished run tells
 * the page. A refused start keeps its reason and forgets the time. Closing forgets both.
 */

const APP_ID = "App.6af985b88aca89115f880039";

const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
const respond = (data: unknown, status = 200): AxiosResponse<unknown> => ({ data, status, statusText: "", headers: {}, config });

const posts: Array<string> = [];
let refusal: string | undefined;
/** Set to hold the answer of the POST back until the spec lets it go. */
let release: (() => void) | undefined;
let held: Promise<void> | undefined;

beforeEach(() => {
    posts.length = 0;
    refusal = undefined;
    held = undefined;
    release = undefined;
    vi.spyOn(Axios, "post").mockImplementation((async (url: string) => {
        posts.push(url);
        await held;
        if (refusal) {
            throw new AxiosError("Request failed with status code 400", AxiosError.ERR_BAD_REQUEST, config, undefined, respond({ message: refusal }, 400));
        }
        return respond({});
    }) as unknown as typeof Axios.post);
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("useUninstallRun", () => {
    it("is closed and idle before a start", () => {
        const { result } = renderHook(() => useUninstallRun(APP_ID, () => undefined));

        expect(result.current.open).toBe(false);
        expect(result.current.running).toBe(false);
        expect(result.current.done).toBe(false);
        expect(result.current.error).toBeUndefined();
        expect(result.current.runSince).toBeUndefined();
    });

    it("opens, posts the uninstall and remembers when the run started", async () => {
        held = new Promise<void>((resolve) => { release = resolve; });
        const onChanged = vi.fn<() => void>();
        const before = Date.now();
        const { result } = renderHook(() => useUninstallRun(APP_ID, onChanged));

        act(() => { void result.current.start(); });

        expect(result.current.open).toBe(true);
        expect(result.current.running).toBe(true);
        expect(result.current.runSince).toBeGreaterThanOrEqual(before);
        expect(posts).toHaveLength(1);
        expect(posts[0]).toMatch(new RegExp(`/apps/${APP_ID}/uninstall$`));
        expect(onChanged).not.toHaveBeenCalled();

        await act(async () => { release?.(); });

        await waitFor(() => expect(result.current.running).toBe(false));
        expect(result.current.done).toBe(true);
        expect(result.current.error).toBeUndefined();
        expect(result.current.runSince).toBeGreaterThanOrEqual(before);
        expect(onChanged).toHaveBeenCalledTimes(1);
    });

    it("keeps the reason of a refused start and forgets the time of the run", async () => {
        refusal = "An update runs.";
        const onChanged = vi.fn<() => void>();
        const { result } = renderHook(() => useUninstallRun(APP_ID, onChanged));

        await act(async () => { await result.current.start(); });

        expect(result.current.open).toBe(true);
        expect(result.current.running).toBe(false);
        expect(result.current.done).toBe(false);
        expect(result.current.error).toBe("An update runs.");
        expect(result.current.runSince).toBeUndefined();
        expect(onChanged).not.toHaveBeenCalled();
    });

    it("forgets the time and the reason when it closes", async () => {
        const { result } = renderHook(() => useUninstallRun(APP_ID, () => undefined));
        await act(async () => { await result.current.start(); });
        expect(result.current.runSince).toBeDefined();

        act(() => result.current.close());

        expect(result.current.open).toBe(false);
        expect(result.current.runSince).toBeUndefined();
        expect(result.current.error).toBeUndefined();
    });

    it("forgets the result of the last run with a new start", async () => {
        const { result } = renderHook(() => useUninstallRun(APP_ID, () => undefined));
        await act(async () => { await result.current.start(); });
        expect(result.current.done).toBe(true);

        refusal = "An update runs.";
        await act(async () => { await result.current.start(); });

        expect(result.current.done).toBe(false);
        expect(result.current.error).toBe("An update runs.");
    });

    it("returns the same callbacks on every render", () => {
        const onChanged = () => undefined;
        const { result, rerender } = renderHook(() => useUninstallRun(APP_ID, onChanged));
        const { start, close } = result.current;

        rerender();

        expect(result.current.start).toBe(start);
        expect(result.current.close).toBe(close);
    });
});
