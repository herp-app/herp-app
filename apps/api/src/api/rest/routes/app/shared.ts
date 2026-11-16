import type { FastifyReply } from 'fastify';
import AppError from '../../../../system/apps/AppError.js';

/**
 * @file Helpers and schema parts that several app route files use: the reply for an app's refusal
 * (AppError), a wrapper that sends this reply for a handler, and the schema parts that repeat on
 * almost every route (the `:id` param and the Authorization entry).
 */

/** Schema part of a route that needs credentials. */
export const authorizedSecurity = [
    {
        Authorization: [],
    },
];

/** Schema of the params of a route with only `:id` in its url. */
export const idParamsSchema = {
    type: 'object',
    properties: {
        id: { type: 'string' },
    },
    additionalProperties: false,
};

/**
 * Answer a AppError with the status its cause deserves.
 *
 * A reachability problem is the server's (503); everything else is a condition of the request — no
 * newer version, not reviewed, review gone stale. Both go out with `readableOnUi: false` because the
 * update card renders the reason in place, the way the installation card does.
 */
export function replyServiceError(reply: FastifyReply, error: AppError): void {
    const unreachable = ['noConnection', 'runtimeUnavailable', 'runtimeError'].includes(error.status);
    const status = error.status === 'unauthorized' ? 401 : unreachable ? 503 : 400;
    reply.status(status).send({ message: error.message, readableOnUi: false });
}

/**
 * Run a handler body and answer an app's refusal (AppError) with its reason through
 * {@link replyServiceError}, not as a 500. Every other error is thrown on.
 */
export async function withAppError(reply: FastifyReply, run: () => Promise<unknown>): Promise<void> {
    try {
        await run();
    } catch (e) {
        if (e instanceof AppError) {
            replyServiceError(reply, e);
            return;
        }
        throw e;
    }
}
