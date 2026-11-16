import type { IAppHealthStatus } from "herp-types";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosHeaders } from "axios";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, waitFor } from "../../../../../test/util/test-utils";
import { queryClient } from "../../../../utils/queryClient";
import AppHealthIndicator from "./AppHealthIndicator";

/**
 * @file Spec of the health lamp of an app. It asks `/apps/:id/health` once and never polls on its
 * own, so a table full of lamps costs one request per app. Only with `pollUntil` (set by the app
 * page after the app's state changed) does it ask again every few seconds, until the app is online
 * or the deadline is over.
 */

vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const APP_ID = "App.6af985b88aca89115f880039";
const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
const respond = (data: unknown): AxiosResponse<unknown> => ({ data, status: 200, statusText: "", headers: {}, config });

let online = false;
let probes = 0;

beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    online = false;
    probes = 0;
    vi.spyOn(Axios, "get").mockImplementation((async (url: string) => {
        if (url.endsWith(`/apps/${APP_ID}/health`)) {
            probes += 1;
            const status: IAppHealthStatus = { online, checkedAt: new Date().toISOString() };
            return respond(status);
        }
        return respond({});
    }) as unknown as typeof Axios.get);
});

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

const renderLamp = (pollUntil?: number) => render(
    <QueryClientProvider client={queryClient}>
        <AppHealthIndicator appId={APP_ID} compact pollUntil={pollUntil} />
    </QueryClientProvider>,
);

const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe("AppHealthIndicator", () => {
    it("asks once and never polls without pollUntil, even while offline", async () => {
        renderLamp();
        await waitFor(() => expect(probes).toBe(1));

        await wait(20_000);

        expect(probes).toBe(1);
    });

    it("polls with pollUntil until the app is online", async () => {
        renderLamp(Date.now() + 60_000);
        await waitFor(() => expect(probes).toBe(1));

        await wait(2_100);
        expect(probes).toBe(2);

        online = true;
        await wait(2_100);
        expect(probes).toBe(3);

        await wait(20_000);
        expect(probes).toBe(3);
    });

    it("stops polling when the deadline is over, though still offline", async () => {
        renderLamp(Date.now() + 5_000);
        await waitFor(() => expect(probes).toBe(1));

        await wait(10_000);
        const atDeadline = probes;
        await wait(20_000);

        expect(atDeadline).toBeGreaterThan(1);
        expect(probes).toBe(atDeadline);
    });
});
