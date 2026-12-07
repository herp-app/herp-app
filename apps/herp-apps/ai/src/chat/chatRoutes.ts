import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { runInTenant } from "herp-connect";
import { callerOf, tenantOf, userTokenOf } from "herp-types/utils";
import { errorText } from "./turnEvents.js";
import { readTurnInput } from "./turnInput.js";
import type { ITurn, ITurnStore } from "./turnStore.js";
import { TURN_ID } from "./turnStore.js";
import { STREAM_HEADERS, streamTurn } from "./turnStream.js";
import { tokenExpiry } from "./userToken.js";

/**
 * @file The turn routes, the app's internal API for the assistant, reached through the core's proxy
 * as `/apps/ai-herp-app/api/...`. They start a turn from a question and the earlier messages the
 * browser holds, hand out a turn's events to a polling client or as a server-sent event stream, and
 * stop a turn. Nothing is stored: the browser keeps the conversation.
 *
 * Every route needs the user the core authenticated and that user's delegated token; without them
 * it answers 401. A turn is served only to the caller who started it, and runs in the tenant of the
 * request that started it. Each request of a turn's caller hands the turn its fresh token, which is
 * what keeps a long turn able to act as the user. A user runs three turns at once and gets 429 for
 * one more. A turn serves four polls and streams at once and answers 429 to one more. For a turn
 * that was dropped the 404 says how it ended.
 */

/** The longest a poll is held, in seconds. */
export const MAX_WAIT_SECONDS = 20;

/** What the routes need (mockable in specs). */
export interface IChatHost {
    store: ITurnStore;
    /** Runs a turn to its end; called detached, inside the turn's tenant. */
    run(turn: ITurn): Promise<void>;
    now(): number;
    /** The stream's timing, when it is not the default (15 s keepalive, 45 s per stream). */
    stream?: { keepAliveMs?: number; reconnectMs?: number };
}

interface ICaller {
    hid: string;
    token: string;
}

const refuse = (reply: FastifyReply, status: number, message: string, reason?: string, more: Record<string, unknown> = {}) =>
    reply.status(status).send({ message, ...(reason ? { reason } : {}), ...more });

/** The user of a request and the token to act as them, or nothing: no user, no token, or one that ran out. */
function callerOfRequest(request: FastifyRequest, now: number): ICaller | undefined {
    const hid = callerOf(request.headers);
    const token = userTokenOf(request.headers);
    if (!hid || !token) return undefined;
    const expiresAt = tokenExpiry(token);
    return expiresAt !== undefined && expiresAt > now ? { hid, token } : undefined;
}

const WHOLE_NUMBER = /^\d+$/;
const SECONDS = /^\d+(\.\d+)?$/;

/** A query value as a number inside its range; `fallback` when absent, nothing when it is no such number. */
function numberOf(value: unknown, shape: RegExp, fallback: number, max: number): number | undefined {
    if (value === undefined) return fallback;
    if (typeof value !== "string" || !shape.test(value)) return undefined;
    const number = Number(value);
    return number <= max ? number : undefined;
}

export function registerChatRoutes(instance: FastifyInstance, host: IChatHost): void {
    const { store } = host;

    /** Runs `handle` for an authenticated caller inside the request's tenant. */
    const asCaller = (handle: (caller: ICaller, request: FastifyRequest, reply: FastifyReply) => Promise<unknown>) =>
        async (request: FastifyRequest, reply: FastifyReply) => {
            const caller = callerOfRequest(request, host.now());
            if (!caller) return refuse(reply, 401, "No user token: update the AI app so it may act as the user.");
            return runInTenant(tenantOf(request.headers), () => handle(caller, request, reply));
        };

    /** The turn a route names, for its caller, with the request's fresh token handed over. */
    const turnOf = (request: FastifyRequest, reply: FastifyReply, caller: ICaller): ITurn | undefined => {
        const { turnId } = request.params as { turnId?: unknown };
        if (typeof turnId !== "string" || !TURN_ID.test(turnId)) {
            void refuse(reply, 400, "This is no turn id.");
            return undefined;
        }
        const turn = store.get(turnId, caller.hid);
        if (!turn) {
            // A client that comes back late learns that the turn ended, and how.
            const ended = store.ended(turnId, caller.hid);
            if (ended) void refuse(reply, 404, "This turn ended more than a minute ago.", "ended", { state: ended.state });
            else void refuse(reply, 404, "This turn does not exist, or it ended more than a minute ago.");
            return undefined;
        }
        turn.tokens.offer(caller.hid, caller.token);
        return turn;
    };

    /** A place among the turn's readers, or nothing with a 429: each reader holds a connection here and on the core's proxy. */
    const readerOf = (reply: FastifyReply, turn: ITurn): (() => void) | undefined => {
        const leave = store.enter(turn);
        if (!leave) void refuse(reply, 429, "Too many readers of this answer. Close other windows that show it.", "readers");
        return leave;
    };

    instance.post("/api/turns", asCaller(async (caller, request, reply) => {
        const check = readTurnInput(request.body);
        if (!("input" in check)) return refuse(reply, check.status, check.message, check.reason);

        const turn = store.start({ caller: caller.hid, tenant: tenantOf(request.headers), ...check.input });
        if ("refused" in turn) return refuse(reply, 429, "Too many answers are running. Wait for one to end.", "limit");
        turn.tokens.offer(caller.hid, caller.token);

        // Detached: the answer outlives this request, and the client reads it by polling or streaming.
        void runInTenant(turn.tenant, async () => host.run(turn)).catch((error: unknown) => {
            console.error("chat turn failed:", errorText(error));
            store.append(turn, { type: "error", message: "The turn failed." });
            store.append(turn, { type: "done", state: "error" });
        });
        return reply.status(202).send({ turnId: turn.id });
    }));

    instance.get("/api/turns/:turnId", asCaller(async (caller, request, reply) => {
        const turn = turnOf(request, reply, caller);
        if (!turn) return reply;
        const query = request.query as { after?: unknown; wait?: unknown };
        const after = numberOf(query.after, WHOLE_NUMBER, 0, Number.MAX_SAFE_INTEGER);
        const wait = numberOf(query.wait, SECONDS, MAX_WAIT_SECONDS, MAX_WAIT_SECONDS);
        if (after === undefined) return refuse(reply, 400, "after is the number of events already read.");
        if (wait === undefined) return refuse(reply, 400, `wait is a number of seconds from 0 to ${MAX_WAIT_SECONDS}.`);
        const leave = readerOf(reply, turn);
        if (!leave) return reply;
        try {
            return reply.send(await store.read(turn, after, wait * 1000));
        } finally {
            leave();
        }
    }));

    instance.get("/api/turns/:turnId/stream", asCaller(async (caller, request, reply) => {
        const turn = turnOf(request, reply, caller);
        if (!turn) return reply;
        const after = numberOf((request.query as { after?: unknown }).after, WHOLE_NUMBER, 0, Number.MAX_SAFE_INTEGER);
        if (after === undefined) return refuse(reply, 400, "after is the number of events already read.");
        const leave = readerOf(reply, turn);
        if (!leave) return reply;

        // The answer is written piece by piece on the raw response, past fastify's reply.
        reply.hijack();
        const raw = reply.raw;
        let open = true;
        raw.on("close", () => { open = false; });
        raw.writeHead(200, STREAM_HEADERS);
        try {
            await streamTurn({
                store,
                turn,
                after,
                write: (frame) => { raw.write(frame); },
                isOpen: () => open && !raw.destroyed,
                ...host.stream,
            });
        } catch (error) {
            console.error("chat stream failed:", errorText(error));
        } finally {
            leave();
        }
        raw.end();
        return reply;
    }));

    instance.post("/api/turns/:turnId/stop", asCaller(async (caller, request, reply) => {
        const turn = turnOf(request, reply, caller);
        if (!turn) return reply;
        store.stop(turn);
        return reply.send({ stopped: true });
    }));
}
