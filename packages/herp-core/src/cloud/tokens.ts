import type { ICloudFeatures } from './entitlement.js';
import type { CloudInstanceId, ICloudFingerprint } from './identity.js';

/**
 * @file The tokens of the herp Cloud protocol: the signature algorithm, the token types and their
 * lifetimes, and the claims of instance, instance-user, entitlement and instance-context tokens.
 */

/**
 * The protocol's one signature algorithm. ES256 is what the core's `jsonwebtoken` and every JOSE
 * library share (`jsonwebtoken` has no EdDSA). Verifiers pass it as the only entry of
 * `algorithms`; without that list `jsonwebtoken` derives the algorithms from the key type.
 */
export const CLOUD_JWT_ALGORITHM = 'ES256';

/** The `typ` header per token kind (explicit typing, RFC 8725 §3.11). Verifiers check it. */
export const CLOUD_TOKEN_TYPES = {
    /** Minted by the core with the instance key, speaking for itself. */
    instance: 'herp-instance+jwt',
    /** Minted by the core with the instance key on behalf of one of its users; see `ICloudInstanceUserTokenClaims`. */
    instanceUser: 'herp-instance-user+jwt',
    /** Signed by cloud-api with a key from the core's anchor. */
    entitlement: 'herp-entitlement+jwt',
    /** Signed by the relay for each request it forwards to a central app. */
    instanceContext: 'herp-instance-context+jwt',
} as const;

/** An instance token lives five minutes. */
export const CLOUD_INSTANCE_TOKEN_TTL_SECONDS = 300;

/** Clock drift every verifier tolerates (`clockTolerance`). */
export const CLOUD_CLOCK_TOLERANCE_SECONDS = 60;

/**
 * The largest offset a core takes over from a cloud clock (the relay's `serverTime`, cloud-api's
 * `Date` header) to mint its tokens on. A larger one is ignored and shown to the operator instead:
 * a compromised or impersonated peer could otherwise move the core's clock by days and collect
 * future-dated tokens to replay later, because a verifier checks only the time window and spends a
 * `jti` on its first use.
 */
export const CLOUD_MAX_CLOCK_OFFSET_MS = 10 * 60 * 1000;

/** What an instance token is for: the tunnel handshake or cloud-api. */
export type CloudInstanceTokenAudience = 'relay' | 'api';

/**
 * Claims of an instance token: `typ` `herp-instance+jwt`, signed with the instance key. It is the core
 * speaking for itself (tunnel handshake, claim proof, disconnect, entitlement refresh), so only the
 * core mints it, and it never carries `act`.
 *
 * Its header must carry `kid`, the RFC 7638 thumbprint of the instance key
 * (`cloudJwkThumbprintInput`); verifiers refuse a token without it. Verifiers check `typ` and `aud`
 * and, because `jsonwebtoken` checks neither, `iat <= now + tolerance` and
 * `exp - iat <= CLOUD_INSTANCE_TOKEN_TTL_SECONDS`; a core whose clock runs ahead would otherwise mint
 * tokens that outlive five minutes. Every failing time claim (`exp` passed, `nbf` or `iat` ahead by
 * more than `CLOUD_CLOCK_TOLERANCE_SECONDS`, `iat` older than the lifetime) is refused as
 * `token-expired`, never as `token-invalid`, so the core knows to correct its clock. The relay accepts
 * each handshake `jti` once.
 */
export interface ICloudInstanceTokenClaims {
    sub: CloudInstanceId;
    aud: CloudInstanceTokenAudience;
    /** Seconds since the epoch, like every time claim here. */
    iat: number;
    exp: number;
    /** A UUID. */
    jti: string;
    /** The minting core's version; a core without a readable version does not take part. */
    ver: string;
    fpr: ICloudFingerprint;
    /**
     * On the claim proof only: the base64url SHA-256 of the exact `code` in the claim body, which
     * binds the proof to that code. cloud-api refuses a claim without it or with another hash.
     */
    cth?: string;
}

/**
 * Claims of an instance-user token: `typ` `herp-instance-user+jwt`, signed with the instance key on
 * behalf of a herp user. A type of its own, so every verifier that checks `typ` refuses it wherever
 * only the core itself may speak: the relay's handshake, and cloud-api's claim, disconnect and
 * entitlement routes, accept `herp-instance+jwt` only. It is reserved. No route mints one yet, and
 * no route accepts one.
 */
export interface ICloudInstanceUserTokenClaims extends Omit<ICloudInstanceTokenClaims, 'aud' | 'cth'> {
    /** A user token is for cloud-api only, never for the relay. */
    aud: 'api';
    /** The herp user (hid) the token was minted for. */
    act: { sub: string };
}

/**
 * Claims of an entitlement token: `typ` `herp-entitlement+jwt`, signed by cloud-api, `kid` naming the
 * key in the core's anchor. The core verifies it offline with `subject` set to its own instance id
 * and refreshes it hourly. While cloud-api is unreachable it keeps the last token until `exp`, which
 * is the grace period (seven days). After that the cloud functions stop, and the local installation
 * runs on. The claims use the registered JWT names, which JWT libraries check on their own. The
 * instance id is `sub`, the issue time is `iat` and the end of validity is `exp`.
 */
export interface ICloudEntitlementClaims {
    sub: CloudInstanceId;
    accountId: string;
    /** The instance's current slug, so a rename in the console reaches the System card. */
    slug: string;
    iat: number;
    exp: number;
    features: ICloudFeatures;
}

/** The header that carries an instance context from the relay to a central app. */
export const CLOUD_INSTANCE_CONTEXT_HEADER = 'x-herp-instance-context';

/**
 * Claims of an instance context: `typ` `herp-instance-context+jwt`, signed by the relay for each
 * request it forwards to a central app. It is the app's only source of which instance it serves,
 * never the request itself, and the app keys every cache entry with `sub`. Cloud-internal:
 * the core neither mints nor reads it.
 */
export interface ICloudInstanceContextClaims {
    sub: CloudInstanceId;
    /** The central app it is for (`cloud.herp.app`); an app refuses a context meant for another. */
    aud: string;
    slug: string;
    accountId: string;
    features: ICloudFeatures;
    /** The api client the relay matched the Bearer to. */
    keyId?: string;
    iat: number;
    /** `iat` plus the request timeout. */
    exp: number;
}
