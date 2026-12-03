import { describe, expect, it } from "@jest/globals";
import type { TurnEvent } from "../../chat/turnEvents.js";
import type { IChatApi, IChatRequest, IStreamAnswer, IStreamRequest, ITransportMemory } from "./turnClient.js";
import { createTurnClient, hostStream, TRANSPORT_KEY } from "./turnClient.js";

/**
 * @file Specs of the chat's turn client: it starts a turn with the question and the earlier
 * messages, stops a turn and reads a turn's events by offset until the turn is done. A turn that is
 * gone (404) and a lost connection are told apart, a 404 that says how the turn ended is handed on,
 * and every request names the tenant it is given. It knows no conversation. With a stream function
 * the client reads the turn as a server-sent event stream first and goes on by polling, at the
 * offset it reached, when the stream does not work.
 */

const TURN = "0b0e7c5e-3f0a-4c0e-9d57-0d6c1f1f2a10";
const TENANT = "Content__system__tenants.cccccccccccccccccccccccc";

interface ICall {
    method: "get" | "post";
    url: string;
    data?: unknown;
    config?: IChatRequest;
}

type Answer = { data: unknown } | { status: number; data?: unknown } | { network: true };

/** What axios throws for an answer that is no success. */
function failure(answer: { status: number; data?: unknown } | { network: true }): Error {
    const error = new Error("Request failed");
    if ("status" in answer) Object.assign(error, { response: { status: answer.status, data: answer.data } });
    return error;
}

/** An api that gives the prepared answers in order and records the calls. */
function fakeApi(answers: Answer[]) {
    const calls: ICall[] = [];
    const next = async <T>(call: ICall): Promise<{ data: T }> => {
        calls.push(call);
        const answer = answers.shift();
        if (!answer) throw new Error(`no answer left for ${call.method} ${call.url}`);
        if ("data" in answer && !("status" in answer)) return { data: answer.data as T };
        throw failure(answer as { status: number; data?: unknown } | { network: true });
    };
    const api: IChatApi = {
        get: <T>(url: string, config?: IChatRequest) => next<T>({ method: "get", url, config }),
        post: <T>(url: string, data?: unknown, config?: IChatRequest) => next<T>({ method: "post", url, data, config }),
    };
    return { api, calls };
}

const text = (seq: number, value: string): TurnEvent => ({ seq, type: "text", text: value });
const done = (seq: number): TurnEvent => ({ seq, type: "done", state: "done" });

/** A client that never really waits between two tries. */
function setup(answers: Answer[], tenant?: string) {
    const { api, calls } = fakeApi(answers);
    const waits: number[] = [];
    const client = createTurnClient(api, { tenant, sleep: async (ms) => { waits.push(ms); } });
    return { client, calls, waits };
}

describe("createTurnClient", () => {

    describe("start", () => {

        it("starts a turn with the question and the earlier messages, and gives its id", async () => {
            const { client, calls } = setup([{ data: { turnId: TURN } }]);
            const history = [{ role: "user" as const, text: "Open orders?" }, { role: "assistant" as const, text: "Three." }];

            await expect(client.start("And the oldest?", history)).resolves.toEqual({ turnId: TURN });
            expect(calls).toEqual([{ method: "post", url: "/turns", data: { question: "And the oldest?", history }, config: {} }]);
        });

        it("sends an empty history for a first question", async () => {
            const { client, calls } = setup([{ data: { turnId: TURN } }]);

            await client.start("Hi", []);

            expect(calls[0].data).toEqual({ question: "Hi", history: [] });
        });

        it("gives the status, the reason and the message of a refusal", async () => {
            const { client } = setup([{ status: 413, data: { message: "Too long.", reason: "size" } }]);

            await expect(client.start("Hi", [])).resolves.toEqual({ refused: true, status: 413, reason: "size", message: "Too long." });
        });

        it("gives a refusal without a message when the app was not reached", async () => {
            const { client } = setup([{ network: true }]);

            await expect(client.start("Hi", [])).resolves.toEqual({ refused: true, status: undefined, reason: undefined, message: undefined });
        });

        it("refuses an answer without a turn id", async () => {
            const { client } = setup([{ data: { turnId: 7 } }]);

            await expect(client.start("Hi", [])).resolves.toEqual({ refused: true, status: undefined, reason: undefined, message: undefined });
        });
    });

    describe("what the client no longer does", () => {

        it("knows no conversation: it neither creates one nor asks one for its running turn", () => {
            const { client } = setup([]);

            expect(Object.keys(client).sort()).toEqual(["read", "start", "stop"]);
        });
    });

    describe("stop", () => {

        it("stops a turn with an empty JSON body", async () => {
            const { client, calls } = setup([{ data: { stopped: true } }]);

            await client.stop(TURN);

            expect(calls).toEqual([{ method: "post", url: `/turns/${TURN}/stop`, data: {}, config: {} }]);
        });
    });

    describe("read", () => {

        it("reads by offset until the turn is done", async () => {
            const { client, calls } = setup([
                { data: { events: [text(0, "Hel"), text(1, "lo")], next: 2, done: false } },
                { data: { events: [], next: 2, done: false } },
                { data: { events: [done(2)], next: 3, done: true } },
            ]);
            const seen: Array<[TurnEvent[], number]> = [];

            const end = await client.read(TURN, { onEvents: (events, next) => { seen.push([events, next]); } });

            expect(end).toBe("done");
            expect(calls.map((call) => [call.url, call.config?.params])).toEqual([
                [`/turns/${TURN}`, { after: 0, wait: 20 }],
                [`/turns/${TURN}`, { after: 2, wait: 20 }],
                [`/turns/${TURN}`, { after: 2, wait: 20 }],
            ]);
            // An answer without events is not handed on.
            expect(seen).toEqual([[[text(0, "Hel"), text(1, "lo")], 2], [[done(2)], 3]]);
        });

        it("resumes at the offset it is given", async () => {
            const { client, calls } = setup([{ data: { events: [done(5)], next: 6, done: true } }]);

            await client.read(TURN, { after: 5, onEvents: () => undefined });

            expect(calls[0].config?.params).toEqual({ after: 5, wait: 20 });
        });

        it("never moves the offset back", async () => {
            const { client, calls } = setup([
                { data: { events: [text(0, "a"), text(1, "b")], next: 2, done: false } },
                { data: { events: [], next: 0, done: false } },
                { data: { events: [done(2)], next: 3, done: true } },
            ]);

            await client.read(TURN, { onEvents: () => undefined });

            expect(calls.map((call) => call.config?.params?.after)).toEqual([0, 2, 2]);
        });

        it("says gone for a 404, without another try", async () => {
            const { client, calls, waits } = setup([{ status: 404, data: { message: "This turn does not exist, or it ended more than a minute ago." } }]);

            await expect(client.read(TURN, { onEvents: () => undefined })).resolves.toBe("gone");
            expect(calls).toHaveLength(1);
            expect(waits).toEqual([]);
        });

        it("hands on how a gone turn ended when the app still knows it", async () => {
            const { client } = setup([{ status: 404, data: { message: "This turn ended more than a minute ago.", reason: "ended", state: "stopped" } }]);
            const ended: unknown[] = [];

            await expect(client.read(TURN, { onEvents: () => undefined, onEnded: (end) => { ended.push(end); } })).resolves.toBe("gone");
            expect(ended).toEqual([{ state: "stopped" }]);
        });

        it.each([
            ["a turn the app does not know", { message: "This turn does not exist, or it ended more than a minute ago." }],
            ["another reason", { reason: "other", state: "done" }],
            ["a state it does not know", { reason: "ended", state: "__proto__" }],
            ["no state", { reason: "ended" }],
            ["no body", undefined],
        ])("hands on nothing for a 404 with %s", async (_case, data) => {
            const { client } = setup([{ status: 404, data }]);
            const ended: unknown[] = [];

            await expect(client.read(TURN, { onEvents: () => undefined, onEnded: (end) => { ended.push(end); } })).resolves.toBe("gone");
            expect(ended).toEqual([]);
        });

        it("tries again after a failure of the network or the server, each time a little later", async () => {
            const { client, calls, waits } = setup([
                { network: true },
                { status: 502 },
                { status: 503 },
                { data: { events: [done(0)], next: 1, done: true } },
            ]);

            await expect(client.read(TURN, { onEvents: () => undefined })).resolves.toBe("done");
            expect(calls).toHaveLength(4);
            expect(waits).toEqual([1000, 2000, 4000]);
        });

        it("counts the failures in a row only", async () => {
            const { client } = setup([
                { network: true }, { network: true }, { network: true }, { network: true }, { network: true },
                { data: { events: [text(0, "a")], next: 1, done: false } },
                { network: true }, { network: true }, { network: true }, { network: true }, { network: true },
                { data: { events: [done(1)], next: 2, done: true } },
            ]);

            await expect(client.read(TURN, { onEvents: () => undefined })).resolves.toBe("done");
        });

        it("says lost after six failures in a row", async () => {
            const { client, calls, waits } = setup([
                { network: true }, { network: true }, { network: true }, { network: true }, { network: true }, { network: true },
            ]);

            await expect(client.read(TURN, { onEvents: () => undefined })).resolves.toBe("lost");
            expect(calls).toHaveLength(6);
            expect(waits).toEqual([1000, 2000, 4000, 5000, 5000]);
        });

        it("says lost at once when the app refuses the request", async () => {
            for (const status of [400, 401, 403]) {
                const { client, calls } = setup([{ status }]);

                await expect(client.read(TURN, { onEvents: () => undefined })).resolves.toBe("lost");
                expect(calls).toHaveLength(1);
            }
        });

        it("treats an answer of another shape as a failure", async () => {
            const { client, calls } = setup([
                { data: "<html>" },
                { data: { events: [done(0)], next: 1, done: true } },
            ]);

            await expect(client.read(TURN, { onEvents: () => undefined })).resolves.toBe("done");
            expect(calls).toHaveLength(2);
        });

        it("ends as aborted when the signal fires, before and during a request", async () => {
            const before = new AbortController();
            before.abort();
            const first = setup([]);

            await expect(first.client.read(TURN, { onEvents: () => undefined, signal: before.signal })).resolves.toBe("aborted");
            expect(first.calls).toHaveLength(0);

            const during = new AbortController();
            const second = setup([{ data: { events: [text(0, "a")], next: 1, done: false } }, { network: true }]);
            const end = await second.client.read(TURN, { onEvents: () => during.abort(), signal: during.signal });

            expect(end).toBe("aborted");
            expect(second.calls).toHaveLength(1);
            expect(second.calls[0].config?.signal).toBe(during.signal);
        });
    });

    describe("the tenant", () => {

        it("names the tenant it is given on every request", async () => {
            const { client, calls } = setup([
                { data: { turnId: TURN } },
                { data: { stopped: true } },
                { data: { events: [done(0)], next: 1, done: true } },
            ], TENANT);

            await client.start("Hi", []);
            await client.stop(TURN);
            await client.read(TURN, { onEvents: () => undefined });

            expect(calls.map((call) => call.config?.headers)).toEqual(Array.from({ length: 3 }, () => ({ "x-tenant": TENANT })));
        });
    });

    describe("read over the stream", () => {

        const eventFrame = (event: TurnEvent) => `id: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`;
        const last = (kind: "end" | "reconnect", next: number) => `event: ${kind}\ndata: {"next":${next}}\n\n`;
        const OPEN = ": open\n\n";

        /** What the fake stream does for one request: an answer of chunks, a status, or a failure. */
        type Stream =
            | { chunks: string[]; hang?: boolean; contentType?: string }
            | { status: number; data?: unknown }
            | { fails: true }
            | { silent: true };

        interface IStreamCall {
            path: string;
            init: IStreamRequest;
        }

        /** The body of a stream answer: the chunks, then the end; with `hang` it stays open until the request is aborted. */
        function bodyOf(chunks: string[], hang: boolean, signal: AbortSignal): ReadableStream<Uint8Array> {
            const encoder = new TextEncoder();
            return new ReadableStream<Uint8Array>({
                start(controller) {
                    for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
                    if (!hang) return controller.close();
                    signal.addEventListener("abort", () => controller.error(new Error("aborted")));
                },
            });
        }

        function fakeStream(streams: Stream[]) {
            const calls: IStreamCall[] = [];
            const stream = async (path: string, init: IStreamRequest): Promise<IStreamAnswer> => {
                calls.push({ path, init });
                const next = streams.shift();
                if (!next) throw new Error(`no stream left for ${path}`);
                if ("fails" in next) throw new Error("Failed to fetch");
                if ("silent" in next) {
                    // No answer at all until the request is aborted.
                    return new Promise<IStreamAnswer>((_resolve, reject) => {
                        init.signal.addEventListener("abort", () => reject(new Error("aborted")));
                    });
                }
                if ("status" in next) return new Response(JSON.stringify(next.data ?? {}), { status: next.status, headers: { "content-type": "application/json" } });
                return new Response(bodyOf(next.chunks, next.hang === true, init.signal), {
                    status: 200,
                    headers: { "content-type": next.contentType ?? "text/event-stream; charset=utf-8" },
                });
            };
            return { stream, calls };
        }

        function memory(initial: Record<string, string> = {}): ITransportMemory & { values: Record<string, string> } {
            const values = { ...initial };
            return { values, getItem: (key) => values[key] ?? null, setItem: (key, value) => { values[key] = value; } };
        }

        function streamSetup(streams: Stream[], answers: Answer[] = [], extra: { tenant?: string; storage?: ITransportMemory } = {}) {
            const { api, calls } = fakeApi(answers);
            const fake = fakeStream(streams);
            const storage = extra.storage ?? memory();
            const client = createTurnClient(api, {
                tenant: extra.tenant,
                sleep: async () => undefined,
                stream: fake.stream,
                storage,
                firstByteMs: 30,
                idleMs: 60,
            });
            const seen: Array<[TurnEvent[], number]> = [];
            const read = (after?: number, signal?: AbortSignal) =>
                client.read(TURN, { ...(after !== undefined ? { after } : {}), ...(signal ? { signal } : {}), onEvents: (events, next) => { seen.push([events, next]); } });
            return { client, read, seen, polls: calls, streams: fake.calls, storage };
        }

        const POLL_DONE = (seq: number): Answer => ({ data: { events: [done(seq)], next: seq + 1, done: true } });

        it("reads the turn from the stream, without a poll", async () => {
            const { read, seen, polls, streams } = streamSetup([{ chunks: [OPEN, eventFrame(text(0, "Hel")) + eventFrame(text(1, "lo")), eventFrame(done(2)) + last("end", 3)] }]);

            await expect(read()).resolves.toBe("done");

            expect(seen).toEqual([[[text(0, "Hel"), text(1, "lo")], 2], [[done(2)], 3]]);
            expect(streams.map((call) => call.path)).toEqual([`/turns/${TURN}/stream?after=0`]);
            expect(streams[0].init.headers).toEqual({ Accept: "text/event-stream" });
            expect(polls).toEqual([]);
        });

        it("names the tenant it is given on the stream request", async () => {
            const { read, streams } = streamSetup([{ chunks: [OPEN + last("end", 0)] }], [], { tenant: TENANT });

            await read();

            expect(streams[0].init.headers).toEqual({ Accept: "text/event-stream", "x-tenant": TENANT });
        });

        it("resumes at the offset it is given", async () => {
            const { read, streams } = streamSetup([{ chunks: [OPEN, eventFrame(done(5)) + last("end", 6)] }]);

            await expect(read(5)).resolves.toBe("done");
            expect(streams[0].path).toBe(`/turns/${TURN}/stream?after=5`);
        });

        it("opens a new stream at its offset when the app asks it to connect again", async () => {
            const { read, seen, polls, streams } = streamSetup([
                { chunks: [OPEN, eventFrame(text(0, "a")), last("reconnect", 1)] },
                { chunks: [OPEN, last("reconnect", 1)] },
                { chunks: [OPEN, eventFrame(done(1)), last("end", 2)] },
            ]);

            await expect(read()).resolves.toBe("done");

            expect(streams.map((call) => call.path)).toEqual([0, 1, 1].map((after) => `/turns/${TURN}/stream?after=${after}`));
            expect(seen).toEqual([[[text(0, "a")], 1], [[done(1)], 2]]);
            expect(polls).toEqual([]);
        });

        it("goes on by polling when no first byte comes in time, and remembers it", async () => {
            const { read, polls, streams, storage, seen } = streamSetup([{ chunks: [], hang: true }], [POLL_DONE(0), POLL_DONE(0)]);

            await expect(read()).resolves.toBe("done");

            expect(streams).toHaveLength(1);
            expect(streams[0].init.signal.aborted).toBe(true);
            expect(polls.map((call) => [call.url, call.config?.params])).toEqual([[`/turns/${TURN}`, { after: 0, wait: 20 }]]);
            expect(seen).toEqual([[[done(0)], 1]]);
            expect(storage.getItem(TRANSPORT_KEY)).toBe("poll");

            // The next turn polls from the start.
            await expect(read()).resolves.toBe("done");
            expect(streams).toHaveLength(1);
        });

        it("goes on by polling when the request itself gets no answer in time", async () => {
            const { read, polls, storage } = streamSetup([{ silent: true }], [POLL_DONE(0)]);

            await expect(read()).resolves.toBe("done");

            expect(polls).toHaveLength(1);
            expect(storage.getItem(TRANSPORT_KEY)).toBe("poll");
        });

        it("polls at once when an earlier turn of this browser session had to", async () => {
            const { read, polls, streams } = streamSetup([{ chunks: [OPEN + last("end", 0)] }], [POLL_DONE(0)], { storage: memory({ [TRANSPORT_KEY]: "poll" }) });

            await expect(read()).resolves.toBe("done");

            expect(streams).toEqual([]);
            expect(polls).toHaveLength(1);
        });

        it("works without a storage it can use", async () => {
            const broken: ITransportMemory = {
                getItem: () => { throw new Error("blocked"); },
                setItem: () => { throw new Error("blocked"); },
            };
            const { read, polls, streams } = streamSetup([{ chunks: [], hang: true }], [POLL_DONE(0), POLL_DONE(0)], { storage: broken });

            await expect(read()).resolves.toBe("done");
            await expect(read()).resolves.toBe("done");

            // Without a storage the client itself remembers that it polls.
            expect(streams).toHaveLength(1);
            expect(polls).toHaveLength(2);
        });

        it("goes on by polling at the offset it reached when the stream breaks, and does not remember it", async () => {
            const { read, seen, polls, storage } = streamSetup([{ chunks: [OPEN, eventFrame(text(0, "a")) + eventFrame(text(1, "b"))] }], [POLL_DONE(2)]);

            await expect(read()).resolves.toBe("done");

            expect(polls.map((call) => call.config?.params)).toEqual([{ after: 2, wait: 20 }]);
            expect(seen).toEqual([[[text(0, "a"), text(1, "b")], 2], [[done(2)], 3]]);
            expect(storage.getItem(TRANSPORT_KEY)).toBeNull();
        });

        it("goes on by polling when the stream falls silent after its first bytes, and does not remember it", async () => {
            const { read, polls, storage } = streamSetup([{ chunks: [OPEN, eventFrame(text(0, "a"))], hang: true }], [POLL_DONE(1)]);

            await expect(read()).resolves.toBe("done");

            expect(polls.map((call) => call.config?.params)).toEqual([{ after: 1, wait: 20 }]);
            expect(storage.getItem(TRANSPORT_KEY)).toBeNull();
        });

        it.each<[string, Stream]>([
            ["the app answers with an error", { status: 500 }],
            ["the request fails", { fails: true }],
            ["the answer is no event stream", { chunks: ["<html></html>"], contentType: "text/html" }],
            ["a frame cannot be read", { chunks: [OPEN, "data: {no json\n\n"] }],
            ["a frame is no event", { chunks: [OPEN, 'data: {"seq":"0"}\n\n'] }],
        ])("goes on by polling when %s", async (_name, stream) => {
            const { read, seen, polls, storage } = streamSetup([stream], [POLL_DONE(0)]);

            await expect(read()).resolves.toBe("done");

            // Nothing of the broken stream is handed on.
            expect(seen).toEqual([[[done(0)], 1]]);
            expect(polls.map((call) => call.config?.params)).toEqual([{ after: 0, wait: 20 }]);
            expect(storage.getItem(TRANSPORT_KEY)).toBeNull();
        });

        it("says gone for a 404, without a poll", async () => {
            const { read, polls } = streamSetup([{ status: 404 }]);

            await expect(read()).resolves.toBe("gone");
            expect(polls).toEqual([]);
        });

        it("hands on how a gone turn ended from the 404 of the stream, without a poll", async () => {
            const { client, polls } = streamSetup([{ status: 404, data: { reason: "ended", state: "done" } }]);
            const ended: unknown[] = [];

            await expect(client.read(TURN, { onEvents: () => undefined, onEnded: (end) => { ended.push(end); } })).resolves.toBe("gone");
            expect(ended).toEqual([{ state: "done" }]);
            expect(polls).toEqual([]);
        });

        it("ends as aborted when the signal fires, and closes the stream", async () => {
            const { read, polls, streams, storage } = streamSetup([{ chunks: [OPEN], hang: true }]);
            const controller = new AbortController();

            const reading = read(0, controller.signal);
            await new Promise((resolve) => setTimeout(resolve, 10));
            controller.abort();

            await expect(reading).resolves.toBe("aborted");
            expect(streams[0].init.signal.aborted).toBe(true);
            expect(polls).toEqual([]);
            expect(storage.getItem(TRANSPORT_KEY)).toBeNull();
        });

        it("ends as aborted without a request when the signal fired before", async () => {
            const { read, streams } = streamSetup([{ chunks: [OPEN + last("end", 0)] }]);
            const controller = new AbortController();
            controller.abort();

            await expect(read(0, controller.signal)).resolves.toBe("aborted");
            expect(streams).toEqual([]);
        });
    });
});

describe("hostStream", () => {

    it("gives no stream on a host without appFetch, so the client polls", () => {
        expect(hostStream({}, "ai.herp.app")).toBeUndefined();
        expect(hostStream({ appFetch: undefined }, "ai.herp.app")).toBeUndefined();
        expect(hostStream({ appFetch: "1.6.0" }, "ai.herp.app")).toBeUndefined();
    });

    it("streams through the host's appFetch, bound to the app", async () => {
        const calls: unknown[][] = [];
        const answer = new Response("ok");
        const stream = hostStream({ appFetch: async (...args: unknown[]) => { calls.push(args); return answer; } }, "ai.herp.app");
        const init = { headers: { Accept: "text/event-stream" }, signal: new AbortController().signal };

        await expect(stream?.("/turns/1/stream?after=0", init)).resolves.toBe(answer);
        expect(calls).toEqual([["ai.herp.app", "/turns/1/stream?after=0", init]]);
    });
});
