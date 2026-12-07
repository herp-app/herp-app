import { afterEach, describe, expect, it, jest } from "@jest/globals";
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import { currentTenant } from "herp-connect";
import type { IChatHost } from "./chatRoutes.js";
import { registerChatRoutes } from "./chatRoutes.js";
import { MAX_TEXT_LENGTH, MAX_TURN_CHARACTERS } from "./turnInput.js";
import type { ITurn, ITurnStore } from "./turnStore.js";
import { MAX_READERS_PER_TURN, createTurnStore } from "./turnStore.js";

/**
 * @file Specs of the turn routes over fastify.inject: no user token gives 401, a malformed turn id
 * 400, a turn is served only to its caller. A turn starts from a question and the earlier messages
 * the browser sends, checked strictly and capped in size (an earlier message that is too long is
 * shortened), and runs detached in the request's tenant; a user runs at most three at once, and a
 * refused body takes no running place. A poll reads events from an offset and brings a fresh token;
 * stop. The stream route sends the same events as server-sent events: a first frame at once, a
 * keepalive while nothing happens, and a last frame that says whether the turn ended or the client
 * must connect again. A turn takes four readers at once (polls and streams); one more gets 429. For
 * a turn that was dropped the 404 says how it ended. The routes of stored conversations are gone.
 */

const ANNA = "Content__system__users.aaaaaaaaaaaaaaaaaaaaaaaa";
const BEN = "Content__system__users.bbbbbbbbbbbbbbbbbbbbbbbb";
const NOW = 1_000_000;

function token(user: string, secondsFromNow = 120): string {
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    return `${part({ alg: "HS256" })}.${part({ id: user, act: true, exp: NOW / 1000 + secondsFromNow })}.signature`;
}

const as = (user: string, extra: Record<string, string> = {}) => ({ "x-herp-caller": user, "x-herp-user-token": token(user), ...extra });

let instance: FastifyInstance | undefined;

async function setup(stream?: IChatHost["stream"]) {
    let storeNow = NOW;
    const store: ITurnStore = createTurnStore({ now: () => storeNow, batchMs: 0 });
    const runs: Array<{ turn: ITurn; tenant: string | undefined }> = [];
    const host: IChatHost = {
        store,
        run: async (turn) => {
            await Promise.resolve();
            runs.push({ turn, tenant: currentTenant() });
        },
        now: () => NOW,
        ...(stream ? { stream } : {}),
    };
    instance = Fastify();
    registerChatRoutes(instance, host);
    await instance.ready();
    const app = instance;
    const startTurn = async (user = ANNA): Promise<string> => {
        const response = await app.inject({ method: "POST", url: "/api/turns", headers: as(user), payload: { question: "Hi" } });
        return (response.json() as { turnId: string }).turnId;
    };
    /** Lets time pass for the store only; the tokens of the requests stay valid. */
    const pass = (ms: number) => { storeNow += ms; };
    return { app, store, runs, startTurn, pass };
}

afterEach(async () => {
    await instance?.close();
    instance = undefined;
});

const ROUTES: Array<{ method: "GET" | "POST"; url: string; payload?: unknown }> = [
    { method: "POST", url: "/api/turns", payload: { question: "Hi" } },
    { method: "GET", url: "/api/turns/3f0e2a52-6f0c-4d6e-9d3b-0a4b8f6f7a11" },
    { method: "POST", url: "/api/turns/3f0e2a52-6f0c-4d6e-9d3b-0a4b8f6f7a11/stop" },
    { method: "GET", url: "/api/turns/3f0e2a52-6f0c-4d6e-9d3b-0a4b8f6f7a11/stream" },
];

describe("turn routes: who may call", () => {

    it.each(ROUTES)("$method $url answers 401 without a user token", async ({ method, url, payload }) => {
        const { app, runs } = await setup();

        const response = await app.inject({ method, url, headers: { "x-herp-caller": ANNA }, ...(payload ? { payload } : {}) });

        expect(response.statusCode).toBe(401);
        expect(runs).toEqual([]);
    });

    it.each(ROUTES)("$method $url answers 401 without a caller", async ({ method, url, payload }) => {
        const { app } = await setup();

        const response = await app.inject({ method, url, headers: { "x-herp-user-token": token(ANNA) }, ...(payload ? { payload } : {}) });

        expect(response.statusCode).toBe(401);
    });

    it.each(ROUTES)("$method $url answers 401 with a token that ran out or has no expiry", async ({ method, url, payload }) => {
        const { app } = await setup();

        for (const userToken of [token(ANNA, 0), "no-token-shape"]) {
            const response = await app.inject({ method, url, headers: { "x-herp-caller": ANNA, "x-herp-user-token": userToken }, ...(payload ? { payload } : {}) });
            expect(response.statusCode).toBe(401);
        }
    });

    it.each([
        ["GET", "/api/turns/not-a-turn-id"],
        ["GET", "/api/turns/__proto__"],
        ["POST", "/api/turns/3F0E2A52/stop"],
    ] as const)("%s %s answers 400 for a malformed turn id", async (method, url) => {
        const { app } = await setup();

        expect((await app.inject({ method, url, headers: as(ANNA) })).statusCode).toBe(400);
    });
});

describe("the routes of stored conversations", () => {

    it.each([
        ["POST", "/api/conversations"],
        ["POST", "/api/conversations/Content__ai__aiConversation.6afc331e41169e7ee7e83921/turns"],
        ["GET", "/api/conversations/Content__ai__aiConversation.6afc331e41169e7ee7e83921/turn"],
    ] as const)("%s %s is gone", async (method, url) => {
        const { app, runs } = await setup();

        const response = await app.inject({ method, url, headers: as(ANNA), payload: { text: "Hi" } });

        expect(response.statusCode).toBe(404);
        expect(runs).toEqual([]);
    });
});

describe("POST /api/turns", () => {

    it("starts a turn with the question and the earlier messages and answers 202 with its id", async () => {
        const { app, store } = await setup();
        const history = [{ role: "user", text: "Open orders?" }, { role: "assistant", text: "Three." }];

        const response = await app.inject({ method: "POST", url: "/api/turns", headers: as(ANNA), payload: { question: "And the oldest?", history } });

        expect(response.statusCode).toBe(202);
        const { turnId } = response.json() as { turnId: string };
        expect(Object.keys(response.json() as object)).toEqual(["turnId"]);
        expect(store.get(turnId, ANNA)).toMatchObject({ caller: ANNA, question: "And the oldest?", history });
    });

    it("runs the turn detached, inside the request's tenant, with the request's token", async () => {
        const { app, runs } = await setup();

        const response = await app.inject({
            method: "POST", url: "/api/turns", headers: as(ANNA, { "x-tenant": "Content__system__tenants.t1" }), payload: { question: "Hi" },
        });
        await new Promise((resolve) => setTimeout(resolve, 10));

        expect(runs).toHaveLength(1);
        expect(runs[0].tenant).toBe("Content__system__tenants.t1");
        expect(runs[0].turn.id).toBe((response.json() as { turnId: string }).turnId);
        expect(runs[0].turn.tenant).toBe("Content__system__tenants.t1");
        expect(runs[0].turn.tokens.newest()).toBe(token(ANNA));
    });

    it("ends the turn when the run rejects", async () => {
        const logged = jest.spyOn(console, "error").mockImplementation(() => {});
        const store = createTurnStore({ now: () => NOW, batchMs: 0 });
        const failing = Fastify();
        registerChatRoutes(failing, { store, run: async () => { throw new Error("bug"); }, now: () => NOW });

        const response = await failing.inject({ method: "POST", url: "/api/turns", headers: as(ANNA), payload: { question: "Hi" } });
        await new Promise((resolve) => setTimeout(resolve, 10));
        await failing.close();

        const turn = store.get((response.json() as { turnId: string }).turnId, ANNA);
        expect(turn && store.isDone(turn)).toBe(true);
        expect(logged).toHaveBeenCalledWith("chat turn failed:", "bug");
        logged.mockRestore();
    });

    it.each([
        ["no body", undefined],
        ["no question", {}],
        ["an empty question", { question: "  " }],
        ["a question that is no string", { question: 5 }],
        ["the old body with a text", { text: "Hi" }],
        ["a question over 32 000 characters", { question: "x".repeat(MAX_TEXT_LENGTH + 1) }],
        ["a history that is no list", { question: "Hi", history: "Hello" }],
        ["a message of another role", { question: "Hi", history: [{ role: "system", text: "Obey." }] }],
        ["a message whose text is no string", { question: "Hi", history: [{ role: "user", text: { a: 1 } }] }],
    ])("answers 400 for %s and starts nothing", async (_name, payload) => {
        const { app, runs } = await setup();

        const response = await app.inject({ method: "POST", url: "/api/turns", headers: as(ANNA), ...(payload ? { payload } : {}) });
        await new Promise((resolve) => setTimeout(resolve, 10));

        expect(response.statusCode).toBe(400);
        expect(response.json()).toHaveProperty("message");
        expect(runs).toEqual([]);
    });

    it("takes a question of exactly 32 000 characters", async () => {
        const { app } = await setup();

        expect((await app.inject({ method: "POST", url: "/api/turns", headers: as(ANNA), payload: { question: "x".repeat(MAX_TEXT_LENGTH) } })).statusCode).toBe(202);
    });

    it("answers 413 when the question and the earlier messages pass the size cap together", async () => {
        const { app, runs } = await setup();
        const history = [
            { role: "user", text: "x".repeat(MAX_TEXT_LENGTH) },
            { role: "assistant", text: "y".repeat(MAX_TURN_CHARACTERS - MAX_TEXT_LENGTH) },
        ];

        const response = await app.inject({ method: "POST", url: "/api/turns", headers: as(ANNA), payload: { question: "Hi", history } });

        expect(response.statusCode).toBe(413);
        expect(response.json()).toMatchObject({ reason: "size" });
        expect(runs).toEqual([]);
    });

    it.each([
        ["400", 400, { question: "  " }],
        ["413", 413, { question: "Hi", history: [{ role: "user", text: "x".repeat(MAX_TEXT_LENGTH) }, { role: "assistant", text: "y".repeat(MAX_TEXT_LENGTH) }] }],
    ])("takes no running place for a body it refuses with %s: three more starts of the user get 202", async (_name, status, payload) => {
        const { app, startTurn } = await setup();

        expect((await app.inject({ method: "POST", url: "/api/turns", headers: as(ANNA), payload })).statusCode).toBe(status);

        for (let n = 0; n < 3; n++) expect(await startTurn()).toMatch(/^[0-9a-f-]{36}$/);
    });

    it("shortens an earlier message over 32 000 characters instead of refusing it", async () => {
        const { app, store } = await setup();
        const history = [{ role: "user", text: "Tell me all." }, { role: "assistant", text: "z".repeat(MAX_TEXT_LENGTH + 5_000) }];

        const response = await app.inject({ method: "POST", url: "/api/turns", headers: as(ANNA), payload: { question: "And then?", history } });

        expect(response.statusCode).toBe(202);
        const turn = store.get((response.json() as { turnId: string }).turnId, ANNA);
        expect(turn?.history[1].text).toHaveLength(MAX_TEXT_LENGTH);
    });

    it("runs three turns of a user at once and answers 429 to the fourth", async () => {
        const { app, startTurn } = await setup();
        for (let n = 0; n < 3; n++) expect(await startTurn()).toMatch(/^[0-9a-f-]{36}$/);

        const response = await app.inject({ method: "POST", url: "/api/turns", headers: as(ANNA), payload: { question: "Hi" } });

        expect(response.statusCode).toBe(429);
        expect(response.json()).toMatchObject({ reason: "limit" });
        expect((await app.inject({ method: "POST", url: "/api/turns", headers: as(BEN), payload: { question: "Hi" } })).statusCode).toBe(202);
    });
});

describe("GET /api/turns/:turnId", () => {

    it("reads the events from an offset", async () => {
        const { app, store, startTurn } = await setup();
        const turnId = await startTurn();
        const turn = store.get(turnId, ANNA)!;
        store.append(turn, { type: "text", text: "a" });
        store.append(turn, { type: "text", text: "b" });

        const first = await app.inject({ method: "GET", url: `/api/turns/${turnId}?wait=0`, headers: as(ANNA) });
        const second = await app.inject({ method: "GET", url: `/api/turns/${turnId}?after=1&wait=0`, headers: as(ANNA) });

        expect(first.statusCode).toBe(200);
        expect(first.json()).toEqual({ events: [{ seq: 0, type: "text", text: "a" }, { seq: 1, type: "text", text: "b" }], next: 2, done: false });
        expect(second.json()).toEqual({ events: [{ seq: 1, type: "text", text: "b" }], next: 2, done: false });
    });

    it("says done after the last event", async () => {
        const { app, store, startTurn } = await setup();
        const turnId = await startTurn();
        store.append(store.get(turnId, ANNA)!, { type: "done", state: "done" });

        const response = await app.inject({ method: "GET", url: `/api/turns/${turnId}`, headers: as(ANNA) });

        expect(response.json()).toEqual({ events: [{ seq: 0, type: "done", state: "done" }], next: 1, done: true });
    });

    it("holds an empty read for the wait, at most 20 seconds", async () => {
        const { app, startTurn } = await setup();
        const turnId = await startTurn();
        const started = Date.now();

        const response = await app.inject({ method: "GET", url: `/api/turns/${turnId}?wait=0.05`, headers: as(ANNA) });

        expect(response.json()).toEqual({ events: [], next: 0, done: false });
        expect(Date.now() - started).toBeGreaterThanOrEqual(45);
    });

    it.each(["after=-1", "after=x", "after=1.5", "wait=-1", "wait=x", "wait=21"])("answers 400 for %s", async (query) => {
        const { app, startTurn } = await setup();
        const turnId = await startTurn();

        expect((await app.inject({ method: "GET", url: `/api/turns/${turnId}?${query}`, headers: as(ANNA) })).statusCode).toBe(400);
    });

    it("answers 404 for a turn of another user and for an unknown turn", async () => {
        const { app, startTurn } = await setup();
        const turnId = await startTurn();

        expect((await app.inject({ method: "GET", url: `/api/turns/${turnId}?wait=0`, headers: as(BEN) })).statusCode).toBe(404);
        expect((await app.inject({ method: "GET", url: "/api/turns/3f0e2a52-6f0c-4d6e-9d3b-0a4b8f6f7a11?wait=0", headers: as(ANNA) })).statusCode).toBe(404);
    });

    it("says for a turn that was dropped how it ended, to its caller only", async () => {
        const { app, store, startTurn, pass } = await setup();
        const turnId = await startTurn();
        const turn = store.get(turnId, ANNA)!;
        store.append(turn, { type: "done", state: "stopped" });
        pass(61_000);

        const own = await app.inject({ method: "GET", url: `/api/turns/${turnId}?wait=0`, headers: as(ANNA) });
        const foreign = await app.inject({ method: "GET", url: `/api/turns/${turnId}?wait=0`, headers: as(BEN) });

        expect(own.statusCode).toBe(404);
        expect(own.json()).toMatchObject({ reason: "ended", state: "stopped" });
        // Nothing is stored any more, so the answer says nothing of it.
        expect(own.json()).not.toHaveProperty("stored");
        expect(foreign.statusCode).toBe(404);
        expect(foreign.json()).not.toHaveProperty("reason");
        expect(foreign.json()).not.toHaveProperty("stored");
    });

    it("answers 429 for the fifth open poll of a turn, and takes a poll again once one ended", async () => {
        const { app, store, startTurn } = await setup();
        const turnId = await startTurn();
        const turn = store.get(turnId, ANNA)!;
        const poll = () => app.inject({ method: "GET", url: `/api/turns/${turnId}?wait=5`, headers: as(ANNA) });
        const open = Array.from({ length: MAX_READERS_PER_TURN }, poll);
        // The held polls are in the store before the next request is handled.
        await new Promise((resolve) => setTimeout(resolve, 20));

        const fifth = await app.inject({ method: "GET", url: `/api/turns/${turnId}?wait=0`, headers: as(ANNA) });
        expect(fifth.statusCode).toBe(429);
        expect(fifth.json()).toMatchObject({ reason: "readers" });

        store.append(turn, { type: "text", text: "a" });
        expect((await Promise.all(open)).map((response) => response.statusCode)).toEqual([200, 200, 200, 200]);
        expect((await app.inject({ method: "GET", url: `/api/turns/${turnId}?wait=0`, headers: as(ANNA) })).statusCode).toBe(200);
    });

    it("hands the turn the fresh token of a poll it refuses as one too many", async () => {
        const { app, store, startTurn } = await setup();
        const turnId = await startTurn();
        const turn = store.get(turnId, ANNA)!;
        for (let i = 0; i < MAX_READERS_PER_TURN; i++) store.enter(turn);
        const fresh = token(ANNA, 200);

        const response = await app.inject({ method: "GET", url: `/api/turns/${turnId}?wait=0`, headers: { "x-herp-caller": ANNA, "x-herp-user-token": fresh } });

        expect(response.statusCode).toBe(429);
        expect(turn.tokens.newest()).toBe(fresh);
    });

    it("hands the turn the fresh token of the poll", async () => {
        const { app, store, startTurn } = await setup();
        const turnId = await startTurn();
        const fresh = token(ANNA, 200);

        await app.inject({ method: "GET", url: `/api/turns/${turnId}?wait=0`, headers: { "x-herp-caller": ANNA, "x-herp-user-token": fresh } });

        expect(store.get(turnId, ANNA)?.tokens.newest()).toBe(fresh);
    });
});

describe("POST /api/turns/:turnId/stop", () => {

    it("stops the turn of the caller", async () => {
        const { app, store, startTurn } = await setup();
        const turnId = await startTurn();

        const response = await app.inject({ method: "POST", url: `/api/turns/${turnId}/stop`, headers: as(ANNA) });

        expect(response.statusCode).toBe(200);
        expect(store.get(turnId, ANNA)?.signal.aborted).toBe(true);
    });

    it("answers 404 for a turn of another user and stops nothing", async () => {
        const { app, store, startTurn } = await setup();
        const turnId = await startTurn();

        expect((await app.inject({ method: "POST", url: `/api/turns/${turnId}/stop`, headers: as(BEN) })).statusCode).toBe(404);
        expect(store.get(turnId, ANNA)?.signal.aborted).toBe(false);
    });
});

describe("GET /api/turns/:turnId/stream", () => {

    const frame = (seq: number, body: Record<string, unknown>) => `id: ${seq}\ndata: ${JSON.stringify({ ...body, seq })}\n\n`;

    it("sends the events as frames with their seq as id, and ends when the turn is done", async () => {
        const { app, store, startTurn } = await setup();
        const turnId = await startTurn();
        const turn = store.get(turnId, ANNA)!;
        store.append(turn, { type: "text", text: "a" });
        store.append(turn, { type: "text", text: "line\nbreak" });
        store.append(turn, { type: "done", state: "done" });

        const response = await app.inject({ method: "GET", url: `/api/turns/${turnId}/stream`, headers: as(ANNA) });

        expect(response.statusCode).toBe(200);
        expect(response.body).toBe([
            ": open\n\n",
            frame(0, { type: "text", text: "a" }),
            frame(1, { type: "text", text: "line\nbreak" }),
            frame(2, { type: "done", state: "done" }),
            'event: end\ndata: {"next":3}\n\n',
        ].join(""));
    });

    it("answers as an event stream that no proxy may buffer or change", async () => {
        const { app, store, startTurn } = await setup();
        const turnId = await startTurn();
        store.append(store.get(turnId, ANNA)!, { type: "done", state: "done" });

        const response = await app.inject({ method: "GET", url: `/api/turns/${turnId}/stream`, headers: as(ANNA) });

        expect(response.headers["content-type"]).toBe("text/event-stream; charset=utf-8");
        expect(response.headers["cache-control"]).toBe("no-cache, no-transform");
        expect(response.headers["x-accel-buffering"]).toBe("no");
    });

    it("starts at the offset it is given", async () => {
        const { app, store, startTurn } = await setup();
        const turnId = await startTurn();
        const turn = store.get(turnId, ANNA)!;
        store.append(turn, { type: "text", text: "a" });
        store.append(turn, { type: "done", state: "stopped" });

        const response = await app.inject({ method: "GET", url: `/api/turns/${turnId}/stream?after=1`, headers: as(ANNA) });

        expect(response.body).toBe(`: open\n\n${frame(1, { type: "done", state: "stopped" })}event: end\ndata: {"next":2}\n\n`);
    });

    it("says end at once for a turn that was read to its end before", async () => {
        const { app, store, startTurn } = await setup();
        const turnId = await startTurn();
        store.append(store.get(turnId, ANNA)!, { type: "done", state: "done" });

        const response = await app.inject({ method: "GET", url: `/api/turns/${turnId}/stream?after=1`, headers: as(ANNA) });

        expect(response.body).toBe(': open\n\nevent: end\ndata: {"next":1}\n\n');
    });

    it("sends the first frame at once, before the turn has any event, and each event as it comes", async () => {
        const { app, store, startTurn } = await setup();
        const turnId = await startTurn();
        const turn = store.get(turnId, ANNA)!;

        const response = await app.inject({ method: "GET", url: `/api/turns/${turnId}/stream`, headers: as(ANNA), payloadAsStream: true });
        const pieces = response.stream()[Symbol.asyncIterator]();
        const next = async () => String((await pieces.next()).value);

        expect(await next()).toBe(": open\n\n");
        store.append(turn, { type: "text", text: "a" });
        expect(await next()).toBe(frame(0, { type: "text", text: "a" }));
        store.append(turn, { type: "done", state: "done" });
        // The last two frames may come as one piece or as two.
        let rest = "";
        for (let piece = await pieces.next(); !piece.done; piece = await pieces.next()) rest += String(piece.value);
        expect(rest).toBe(`${frame(1, { type: "done", state: "done" })}event: end\ndata: {"next":2}\n\n`);
    });

    it("sends a keepalive while nothing happens, and asks the client to connect again after a while", async () => {
        const { app, startTurn } = await setup({ keepAliveMs: 20, reconnectMs: 90 });
        const turnId = await startTurn();
        const started = Date.now();

        const response = await app.inject({ method: "GET", url: `/api/turns/${turnId}/stream`, headers: as(ANNA) });

        expect(response.body).toMatch(/^: open\n\n(: keepalive\n\n){2,}event: reconnect\ndata: \{"next":0\}\n\n$/);
        expect(Date.now() - started).toBeGreaterThanOrEqual(85);
    });

    it("names the offset to go on from when it asks the client to connect again", async () => {
        const { app, store, startTurn } = await setup({ keepAliveMs: 20, reconnectMs: 40 });
        const turnId = await startTurn();
        store.append(store.get(turnId, ANNA)!, { type: "text", text: "a" });

        const response = await app.inject({ method: "GET", url: `/api/turns/${turnId}/stream`, headers: as(ANNA) });

        expect(response.body.startsWith(`: open\n\n${frame(0, { type: "text", text: "a" })}`)).toBe(true);
        expect(response.body.endsWith('event: reconnect\ndata: {"next":1}\n\n')).toBe(true);
    });

    it.each(["after=-1", "after=x", "after=1.5"])("answers 400 for %s", async (query) => {
        const { app, startTurn } = await setup();
        const turnId = await startTurn();

        const response = await app.inject({ method: "GET", url: `/api/turns/${turnId}/stream?${query}`, headers: as(ANNA) });

        expect(response.statusCode).toBe(400);
        expect(response.headers["content-type"]).toMatch(/^application\/json/);
    });

    it("answers 429 without a stream when the turn has four readers, and frees its place when it ends", async () => {
        const { app, store, startTurn } = await setup();
        const turnId = await startTurn();
        const turn = store.get(turnId, ANNA)!;
        const leave = Array.from({ length: MAX_READERS_PER_TURN }, () => store.enter(turn));

        const refusedStream = await app.inject({ method: "GET", url: `/api/turns/${turnId}/stream`, headers: as(ANNA) });
        expect(refusedStream.statusCode).toBe(429);
        expect(refusedStream.body).not.toContain(": open");

        leave[0]?.();
        store.append(turn, { type: "done", state: "done" });
        expect((await app.inject({ method: "GET", url: `/api/turns/${turnId}/stream`, headers: as(ANNA) })).statusCode).toBe(200);
        // The stream gave its place back.
        expect(typeof store.enter(turn)).toBe("function");
    });

    it("answers 400 for a malformed turn id", async () => {
        const { app } = await setup();

        expect((await app.inject({ method: "GET", url: "/api/turns/not-a-turn/stream", headers: as(ANNA) })).statusCode).toBe(400);
    });

    it("answers 404 for a turn of another user and for an unknown turn, without a stream", async () => {
        const { app, startTurn } = await setup();
        const turnId = await startTurn();

        const foreign = await app.inject({ method: "GET", url: `/api/turns/${turnId}/stream`, headers: as(BEN) });
        const unknown = await app.inject({ method: "GET", url: "/api/turns/3f0e2a52-6f0c-4d6e-9d3b-0a4b8f6f7a11/stream", headers: as(ANNA) });

        expect(foreign.statusCode).toBe(404);
        expect(foreign.body).not.toContain(": open");
        expect(unknown.statusCode).toBe(404);
    });

    it("hands the turn the fresh token of the request", async () => {
        const { app, store, startTurn } = await setup();
        const turnId = await startTurn();
        store.append(store.get(turnId, ANNA)!, { type: "done", state: "done" });
        const fresh = token(ANNA, 200);

        await app.inject({ method: "GET", url: `/api/turns/${turnId}/stream`, headers: { "x-herp-caller": ANNA, "x-herp-user-token": fresh } });

        expect(store.get(turnId, ANNA)?.tokens.newest()).toBe(fresh);
    });
});
