import axios from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appFetch } from "./appClient.js";

/**
 * @file Specs of `appFetch`: a fetch against an app's own api for answers that arrive in pieces. It
 * mints the embedded token once per call, sends it as a Bearer header, mints again once on a 401,
 * passes the caller's options (signal, headers, body) on and returns the Response untouched.
 */

type FetchCall = { url: string; init: RequestInit };

/** A fetch that gives the prepared answers in order and records the calls. */
function stubFetch(answers: Response[]): FetchCall[] {
    const calls: FetchCall[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
        calls.push({ url, init });
        const answer = answers.shift();
        if (!answer) throw new Error(`no answer left for ${url}`);
        return answer;
    });
    return calls;
}

/** The mint route answering one token per call: token-1, token-2, … */
function stubMint() {
    let count = 0;
    return vi.spyOn(axios, "post").mockImplementation(async () => {
        count += 1;
        return { data: { token: `token-${count}` } };
    });
}

const bearerOf = (call: FetchCall) => new Headers(call.init.headers).get("authorization");

describe("appFetch", () => {
    let mint: ReturnType<typeof stubMint>;

    beforeEach(() => {
        mint = stubMint();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it("mints the embedded token once and sends it as a Bearer header to the app's api", async () => {
        const calls = stubFetch([new Response("ok")]);

        await appFetch("ai.herp.app", "/turns/1/stream?after=0");

        expect(mint).toHaveBeenCalledTimes(1);
        expect(mint).toHaveBeenCalledWith("/api/apps/ai-herp-app/embedded-token", {}, { withCredentials: true });
        expect(calls).toHaveLength(1);
        expect(calls[0].url).toBe("/apps/ai-herp-app/api/turns/1/stream?after=0");
        expect(bearerOf(calls[0])).toBe("Bearer token-1");
    });

    it("takes a path without a leading slash and a name that is already url-safe", async () => {
        const calls = stubFetch([new Response("ok")]);

        await appFetch("ai-herp-app", "turns");

        expect(calls[0].url).toBe("/apps/ai-herp-app/api/turns");
    });

    it("returns the Response untouched, with its body unread", async () => {
        const answer = new Response("first");
        stubFetch([answer]);

        const response = await appFetch("ai.herp.app", "/stream");

        expect(response).toBe(answer);
        expect(response.bodyUsed).toBe(false);
    });

    it("passes the signal, the method, the body and the caller's headers on", async () => {
        const calls = stubFetch([new Response("ok")]);
        const controller = new AbortController();

        await appFetch("ai.herp.app", "/turns", {
            method: "POST",
            body: "{}",
            signal: controller.signal,
            headers: { Accept: "text/event-stream", "x-tenant": "t1" },
        });

        const { init } = calls[0];
        expect(init.signal).toBe(controller.signal);
        expect(init.method).toBe("POST");
        expect(init.body).toBe("{}");
        const headers = new Headers(init.headers);
        expect(headers.get("accept")).toBe("text/event-stream");
        expect(headers.get("x-tenant")).toBe("t1");
        expect(headers.get("authorization")).toBe("Bearer token-1");
    });

    it("never sends an Authorization header the caller set", async () => {
        const calls = stubFetch([new Response("ok")]);

        await appFetch("ai.herp.app", "/turns", { headers: { Authorization: "Bearer made-up" } });

        expect(bearerOf(calls[0])).toBe("Bearer token-1");
    });

    it("mints again once on a 401 and sends the request again", async () => {
        const second = new Response("ok");
        const calls = stubFetch([new Response("no", { status: 401 }), second]);

        const response = await appFetch("ai.herp.app", "/stream");

        expect(response).toBe(second);
        expect(mint).toHaveBeenCalledTimes(2);
        expect(calls.map(bearerOf)).toEqual(["Bearer token-1", "Bearer token-2"]);
    });

    it("returns a second 401 as it is, without a third try", async () => {
        const second = new Response("no", { status: 401 });
        const calls = stubFetch([new Response("no", { status: 401 }), second]);

        const response = await appFetch("ai.herp.app", "/stream");

        expect(response).toBe(second);
        expect(mint).toHaveBeenCalledTimes(2);
        expect(calls).toHaveLength(2);
    });

    it("returns every other status as it is, without a second try", async () => {
        const answer = new Response("gone", { status: 404 });
        const calls = stubFetch([answer]);

        await expect(appFetch("ai.herp.app", "/stream")).resolves.toBe(answer);
        expect(calls).toHaveLength(1);
        expect(mint).toHaveBeenCalledTimes(1);
    });

    it("fails without a request when no token can be minted", async () => {
        mint.mockRejectedValueOnce(new Error("Request failed with status code 401"));
        const calls = stubFetch([new Response("ok")]);

        await expect(appFetch("ai.herp.app", "/stream")).rejects.toThrow("401");
        expect(calls).toEqual([]);
    });
});
