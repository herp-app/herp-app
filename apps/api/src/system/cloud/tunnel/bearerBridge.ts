import { createHmac } from 'node:crypto';
import { CLOUD_TUNNEL_HOST, parseCloudBearer } from 'herp-types/cloud';
import type { CloudMethod } from 'herp-types/cloud';

/**
 * @file The Bearer bridge: turns an internet consumer's `Authorization: Bearer <keyId>.<secret>` into
 * the api-key signature the core's REST auth checks, for exactly one injected request. The secret is
 * used once and never kept, so the core's own, unchanged auth decides who the caller is.
 */

/** The headers of one injected request, signed in place of the consumer's Bearer. */
export interface ICloudBridgedAuthorization {
    /** The api key the request authenticates with; not secret, so the audit keeps it. */
    keyId: string;
    /** `Signature keyId=...,algorithm="hmac-sha256",headers="(request-target) host date",signature=...` */
    authorization: string;
    /** The `date` the signature covers, which the injected request carries. */
    date: string;
}

/** What the bridged signature covers, in the order fastify-api-key rebuilds it. */
const SIGNED_HEADERS = '(request-target) host date';

/**
 * The Bearer bridge (plan §8.1): a consumer of the public API sends its herp api key as
 * `Authorization: Bearer <keyId>.<secret>`, and the core's api-key plugin (fastify-api-key) expects
 * an HMAC signature. For exactly one injected request this computes that signature with the
 * consumer's secret over the request's target, the tunnel's fixed host and a fresh date.
 *
 * The secret lives in this function's locals only: it is never stored, logged or echoed, and an
 * error never carries the header. Whether it is right is decided by the core's own, unchanged auth
 * chain, which answers 401 for a wrong secret or an unknown key as it does for any other caller.
 *
 * The date is the local clock's, not the cloud-corrected one, because fastify-api-key compares it
 * with this process's `Date.now` (±300 s). A date the consumer sent is never used: the signature
 * covers this one, so a replayed envelope expires on the core's terms.
 *
 * Only `Bearer` passes in M1: anything else, a finished `Signature` from a central app included,
 * yields `undefined` and is refused with `bearer-invalid`.
 */
export function bridgeCloudBearer(method: CloudMethod, target: string, authorization: string | undefined, now: number = Date.now()): ICloudBridgedAuthorization | undefined {
    const bearer = parseCloudBearer(authorization);
    if (!bearer) {
        return undefined;
    }
    const date = new Date(now).toUTCString();
    const signingString = `(request-target): ${method.toLowerCase()} ${target}\nhost: ${CLOUD_TUNNEL_HOST}\ndate: ${date}`;
    const signature = createHmac('sha256', bearer.secret).update(signingString).digest('base64');
    return {
        keyId: bearer.keyId,
        authorization: `Signature keyId="${bearer.keyId}",algorithm="hmac-sha256",headers="${SIGNED_HEADERS}",signature="${signature}"`,
        date,
    };
}
