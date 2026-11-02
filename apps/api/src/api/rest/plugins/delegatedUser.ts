import type { FastifyReply, FastifyRequest } from "fastify";
import { APP_USER_TOKEN_HEADER } from "herp-types/utils";
import { delegatedUser } from "../../../system/apps/delegation/userDelegation.js";
import { timed } from "../../../system/utils/requestTiming.js";

/**
 * @file The step after the authentication chain: a request signed by an app's api key that also
 * carries x-herp-user-token becomes a request of that user (credential `delegated`). The token is
 * never a credential alone, and only counts when the signature covered it.
 */

/**
 * The header names a `Signature` authorization covers. Mirrors fastify-api-key@1.0.2 index.js:57-83
 * (split on ",", key = text before the first `="`, lowercased, not trimmed, value without the
 * closing quote, default ["date"]), so the list judged here is the list the HMAC covered. A
 * parameter named twice (the library keeps the last) is refused outright: [].
 */
export function signedHeadersOf(authorization: string | undefined): Array<string> {
    if (!authorization || authorization.substring(0, 9).toLowerCase() !== "signature") {
        return [];
    }
    const params = new Map<string, string>();
    for (const part of authorization.substring(9).trim().split(",")) {
        const index = part.indexOf('="');
        const key = part.substring(0, index).toLowerCase();
        if (params.has(key)) {
            return [];
        }
        params.set(key, part.substring(index + 2, part.length - 1));
    }
    const headers = params.get("headers");
    return headers ? headers.toLowerCase().split(" ") : ["date"];
}

/**
 * Runs once the authentication chain passed (plugins/auth.ts): without x-herp-user-token nothing
 * changes; with it, only an api-key signature that covered the token may turn the request into one
 * of the token's user (userDelegation.delegatedUser). Every refusal answers itself (401 or 403 with
 * `reason: "delegated-…"`) and never falls back to the app's own identity.
 */
export function applyDelegatedUser(request: FastifyRequest, reply: FastifyReply, done: (error?: Error) => void): void {
    const token = request.headers[APP_USER_TOKEN_HEADER];
    if (token === undefined) {
        done();
        return;
    }
    // Bearer, media cookie, …: the token is never a credential alone.
    if (request.credential?.kind !== "apiKey") {
        reply.code(401).send({ reason: "delegated-token-needs-signature" });
        return; // callback-style hook: reply sent, done not called
    }
    // Exactly one value, as the signature covered it: a repeated header is refused, never skipped.
    if (typeof token !== "string" || token === "") {
        reply.code(401).send({ reason: "delegated-invalid" });
        return;
    }
    timed("auth", () => delegatedUser({ appUser: request.User, token, signedHeaders: signedHeadersOf(request.headers.authorization) }))
        .then((result) => {
            if ("refusal" in result) {
                reply.code(result.status).send({ reason: `delegated-${result.refusal}` });
                return;
            }
            request.User = result.user;
            request.credential = { kind: "delegated", app: result.app, expiresAt: result.expiresAt };
            done();
        }, (error: Error) => done(error));
}
