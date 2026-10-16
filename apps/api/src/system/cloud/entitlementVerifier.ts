import { createPublicKey } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { JwtPayload } from 'jsonwebtoken';
import { CLOUD_CLOCK_TOLERANCE_SECONDS, CLOUD_JWT_ALGORITHM, CLOUD_TOKEN_TYPES, isCloudSlug } from 'herp-types/cloud';
import type { CloudAppFeature, CloudInstanceId, ICloudFeatures } from 'herp-types/cloud';
import type { ICloudAnchor } from './cloudAnchor.js';

/**
 * @file The offline check of an entitlement: what herp Cloud grants this instance, signed by
 * cloud-api with a key of the core's anchor (`ICloudEntitlementClaims` in `herp-types/cloud`).
 * Only what passes here is ever read: features, slug and account come from the verified payload,
 * never from anything beside the token.
 */

/** A verified entitlement. */
export interface ICloudVerifiedEntitlement {
    accountId: string;
    slug: string;
    /** Seconds since the epoch, on cloud-api's clock. */
    iat: number;
    /** The end of the grace period: cloud functions stop here unless a refresh succeeds. */
    exp: number;
    features: ICloudFeatures;
}

export interface IVerifyCloudEntitlementOptions {
    anchor: Pick<ICloudAnchor, 'keys'>;
    /** The token must be issued to this instance (`sub`). */
    instanceId: CloudInstanceId;
    /** Now in seconds on cloud-api's clock as the core knows it (`CloudClock.nowSeconds('api')`). */
    nowSeconds: number;
    /**
     * Refuse a token issued further ahead than the clock tolerance: for a token fresh from cloud-api,
     * whose answer has just corrected the clock. A stored token is read without it, because after a
     * restart the correction is gone until the next answer.
     */
    rejectFutureIat?: boolean;
}

/** Far above an entitlement; caps the work an oversized token can cause before verification. */
const MAX_TOKEN_LENGTH = 8 * 1024;

const BOOLEAN_FEATURES = ['relay', 'remoteUi'] as const;
const COUNT_FEATURES = ['relay.requestsPerDay', 'seats'] as const;

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The features this core knows, each of its own type. A key a newer cloud adds is left out, and so
 * is a known key of the wrong type, rather than read as granted.
 */
function readFeatures(value: Record<string, unknown>): ICloudFeatures {
    const features: ICloudFeatures = {};
    for (const key of BOOLEAN_FEATURES) {
        if (typeof value[key] === 'boolean') {
            features[key] = value[key];
        }
    }
    for (const key of COUNT_FEATURES) {
        const count = value[key];
        if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0) {
            features[key] = count;
        }
    }
    for (const [key, granted] of Object.entries(value)) {
        if (key.startsWith('apps:') && key.length > 'apps:'.length && typeof granted === 'boolean') {
            features[key as CloudAppFeature] = granted;
        }
    }
    return features;
}

/**
 * Verifies an entitlement token. Answers its content, or why it is refused:
 *
 * - the header names `typ` `herp-entitlement+jwt`, `alg` ES256 and a `kid` of the anchor, so the
 *   key is chosen by the anchor alone and no other algorithm is ever tried;
 * - the ES256 signature by that key, with `sub` this instance (jsonwebtoken, `algorithms` given);
 * - `iat` and `exp` whole seconds with `exp` after `iat`, `accountId`, a valid `slug`, `features`.
 *
 * `exp` is deliberately not checked here: an expired grant still tells what was granted, and the
 * caller compares `exp` with the corrected clock to tell `expired` from `valid` and `grace`. No
 * `aud` or `iss` is expected; cloud-api sets neither.
 */
export function verifyCloudEntitlement(token: string, options: IVerifyCloudEntitlementOptions): ICloudVerifiedEntitlement | { reason: string } {
    if (token.length > MAX_TOKEN_LENGTH) {
        return { reason: 'the token is too long' };
    }
    const decoded = jwt.decode(token, { complete: true });
    if (!decoded || !isObject(decoded.header)) {
        return { reason: 'it is not a JWT' };
    }
    const { typ, alg, kid } = decoded.header;
    if (typ !== CLOUD_TOKEN_TYPES.entitlement) {
        return { reason: `its type is ${JSON.stringify(typ)}, not ${CLOUD_TOKEN_TYPES.entitlement}` };
    }
    if (alg !== CLOUD_JWT_ALGORITHM) {
        return { reason: `it is signed with ${JSON.stringify(alg)}, not ${CLOUD_JWT_ALGORITHM}` };
    }
    if (typeof kid !== 'string' || !Object.hasOwn(options.anchor.keys, kid)) {
        return { reason: 'it is signed with a key this core does not know' };
    }

    let payload: string | JwtPayload;
    try {
        payload = jwt.verify(token, createPublicKey({ key: options.anchor.keys[kid], format: 'jwk' }), {
            algorithms: [CLOUD_JWT_ALGORITHM],
            subject: options.instanceId,
            clockTolerance: CLOUD_CLOCK_TOLERANCE_SECONDS,
            clockTimestamp: options.nowSeconds,
            ignoreExpiration: true,
        });
    } catch (error) {
        return { reason: `it does not verify (${(error as Error).message})` };
    }
    if (!isObject(payload)) {
        return { reason: 'its payload is not an object' };
    }

    const { accountId, slug, iat, exp, features } = payload;
    if (!Number.isSafeInteger(iat) || !Number.isSafeInteger(exp) || (exp as number) <= (iat as number)) {
        return { reason: 'its iat or exp is missing or out of order' };
    }
    if (options.rejectFutureIat && (iat as number) > options.nowSeconds + CLOUD_CLOCK_TOLERANCE_SECONDS) {
        return { reason: 'it is issued in the future' };
    }
    if (typeof accountId !== 'string' || accountId === '') {
        return { reason: 'it names no account' };
    }
    if (typeof slug !== 'string' || !isCloudSlug(slug)) {
        return { reason: 'it names no valid address' };
    }
    if (!isObject(features)) {
        return { reason: 'it carries no features' };
    }
    return { accountId, slug, iat: iat as number, exp: exp as number, features: readFeatures(features) };
}
