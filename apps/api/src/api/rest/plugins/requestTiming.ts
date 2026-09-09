import type { FastifyInstance } from "fastify";
import { currentRequestTiming, runWithRequestTiming } from "../../../system/utils/requestTiming.js";

/**
 * Opens the per-request timing store (system/utils/requestTiming.ts) for every
 * request and writes it as the `Server-Timing` header on the way out.
 *
 * Must be the FIRST plugin registered: the store only reaches the later hooks
 * and the handler because they are invoked from inside its `run`.
 */
export function pluginRequestTiming(fastify: FastifyInstance): void {
    fastify.addHook("onRequest", (_request, _reply, done) => {
        runWithRequestTiming(done);
    });

    fastify.addHook("onSend", (_request, reply, payload, done) => {
        const timing = currentRequestTiming();
        if (timing) {
            reply.header("server-timing", timing.toHeader());
        }
        done(null, payload);
    });
}
