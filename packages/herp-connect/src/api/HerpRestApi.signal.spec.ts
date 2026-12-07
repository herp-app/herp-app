import { describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import axios from "axios";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import HerpRestApi from "./HerpRestApi.js";

/**
 * @file Specs of the `signal` option of every REST call, against a real local server that never
 * answers: aborting the signal ends the call with a cancel and closes its HTTP request, so the
 * server sees the caller go away; a signal that has already fired sends no request at all.
 */

interface IServer {
    port: number;
    /** Resolves when the server has a request in hand. */
    received: () => Promise<void>;
    /** Resolves when the response of that request closes before it was sent. */
    callerGone: () => Promise<void>;
    requests: () => number;
    close: () => Promise<void>;
}

/** A server that takes every request and never answers it. */
async function silentServer(): Promise<IServer> {
    let count = 0;
    let onRequest: () => void = () => undefined;
    let onGone: () => void = () => undefined;
    const received = new Promise<void>((resolve) => { onRequest = resolve; });
    const gone = new Promise<void>((resolve) => { onGone = resolve; });
    const server = http.createServer((request, response) => {
        count++;
        response.on("close", () => {
            if (!response.writableEnded) onGone();
        });
        request.resume();
        onRequest();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return {
        port: (server.address() as AddressInfo).port,
        received: () => received,
        callerGone: () => gone,
        requests: () => count,
        close: () => new Promise<void>((resolve) => {
            server.closeAllConnections();
            server.close(() => resolve());
        }),
    };
}

type Call = (api: HerpRestApi, signal: AbortSignal) => Promise<unknown>;

const CALLS: Array<[string, Call]> = [
    ["get", (api, signal) => api.get("/records", undefined, { signal, cache: false })],
    ["getBinary", (api, signal) => api.getBinary("/blob", { signal })],
    ["post", (api, signal) => api.post("/records", { name: "x" }, { signal })],
    ["put", (api, signal) => api.put("/records/1", { name: "y" }, { signal })],
    ["delete", (api, signal) => api.delete("/records/1", { signal })],
];

describe("HerpRestApi signal", () => {

    let server: IServer;
    let api: HerpRestApi;

    beforeEach(async () => {
        server = await silentServer();
        api = new HerpRestApi({ apiKey: "test-key", apiSecret: "test-secret", host: "http://127.0.0.1", port: server.port, routePrefix: "" });
    });

    afterEach(async () => {
        await server.close();
    });

    it.each(CALLS)("%s: aborting the signal cancels the call and closes its request", async (_name, call) => {
        const controller = new AbortController();

        const running = call(api, controller.signal).then(() => undefined, (error: unknown) => error);
        await server.received();
        controller.abort();

        expect(axios.isCancel(await running)).toBe(true);
        await server.callerGone();
    });

    it.each(CALLS)("%s: a signal that has fired sends no request", async (_name, call) => {
        const error = await call(api, AbortSignal.abort()).then(() => undefined, (reason: unknown) => reason);

        expect(axios.isCancel(error)).toBe(true);
        expect(server.requests()).toBe(0);
    });
});
