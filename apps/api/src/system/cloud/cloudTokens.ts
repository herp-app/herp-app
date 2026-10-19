import { createHash, randomUUID } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { CLOUD_INSTANCE_TOKEN_TTL_SECONDS, CLOUD_JWT_ALGORITHM, CLOUD_TOKEN_TYPES } from 'herp-types/cloud';
import type { CloudInstanceId, CloudInstanceTokenAudience, ICloudFingerprint, ICloudInstanceTokenClaims } from 'herp-types/cloud';

/**
 * @file Instance tokens: the core speaking for itself to herp Cloud (plan §8.1). Only the core mints
 * them, with the instance key, and the cloud verifies them against the contract in `herp-types/cloud`
 * (`ICloudInstanceTokenClaims`). Every rule of that contract is met here on purpose, not by library
 * defaults:
 *
 * - header `alg` ES256, `typ` `herp-instance+jwt`, and `kid` the thumbprint of the instance key;
 * - `aud` a single string, never a list;
 * - `iat` and `exp` set explicitly, `exp - iat` exactly the five-minute lifetime;
 * - `jti` a fresh lowercase UUID, so no token is ever presented twice;
 * - `ver` the core version, which the core keeps to 1 to 64 characters, and `fpr` two lowercase hex
 *   SHA-256 digests;
 * - `cth` on the claim proof only, and never `act`, which marks a token minted for a user.
 */

/** What signs: the instance id the token speaks for and its key. */
export interface ICloudInstanceSigner {
    instanceId: CloudInstanceId;
    /** The RFC 7638 thumbprint of the key's public half. */
    kid: string;
    privateKey: KeyObject;
}

export interface IMintInstanceTokenOptions {
    signer: ICloudInstanceSigner;
    audience: CloudInstanceTokenAudience;
    /** `iat` in seconds on the audience's clock as the core knows it (`CloudClock.nowSeconds`). */
    issuedAt: number;
    /** The core version, `CoreIdentityService.version`. */
    version: string;
    fingerprint: ICloudFingerprint;
    /** The claim proof's `cloudCodeHash` of the pairing code; nothing else carries one. */
    codeHash?: string;
}

const SHA256_HEX = /^[0-9a-f]{64}$/;

/** The `cth` of a claim proof: the base64url SHA-256 of the exact code string the claim body carries. */
export function cloudCodeHash(code: string): string {
    return createHash('sha256').update(code, 'utf8').digest('base64url');
}

/**
 * Mints an instance token. Throws when the token would break the contract or the core's own bounds
 * (a version outside 1 to 64 characters, a malformed fingerprint, an `iat` that is no whole number
 * of seconds), so the mistake shows here instead of as a refused request.
 */
export function mintInstanceToken(options: IMintInstanceTokenOptions): string {
    const { signer, audience, issuedAt, version, fingerprint, codeHash } = options;
    if (!Number.isSafeInteger(issuedAt) || issuedAt <= 0) {
        throw new Error('An instance token needs iat in whole seconds.');
    }
    if (version.length < 1 || version.length > 64) {
        throw new Error('An instance token needs the core version, 1 to 64 characters.');
    }
    if (!SHA256_HEX.test(fingerprint.db) || !SHA256_HEX.test(fingerprint.host)) {
        throw new Error('An instance token needs a fingerprint of two lowercase hex SHA-256 digests.');
    }
    const claims: ICloudInstanceTokenClaims = {
        sub: signer.instanceId,
        aud: audience,
        iat: issuedAt,
        exp: issuedAt + CLOUD_INSTANCE_TOKEN_TTL_SECONDS,
        jti: randomUUID(),
        ver: version,
        fpr: { db: fingerprint.db, host: fingerprint.host },
        ...(codeHash !== undefined ? { cth: codeHash } : {}),
    };
    return jwt.sign(claims, signer.privateKey, {
        algorithm: CLOUD_JWT_ALGORITHM,
        header: { alg: CLOUD_JWT_ALGORITHM, typ: CLOUD_TOKEN_TYPES.instance, kid: signer.kid },
    });
}

/** How far ahead of the relay's clock a remembered handshake `iat` may lie before it is taken for a mistake. */
export const HANDSHAKE_IAT_LEEWAY_SECONDS = 30;

/**
 * The `iat` of the next tunnel handshake. The tunnel belongs to the handshake with the newest `iat`
 * (`ICloudSocketNotice` in `herp-types/cloud`), so a handshake must never carry a lower one than the
 * last that connected, even when the relay's clock offset moves backwards: it then reuses the last
 * `iat`. A remembered `iat` further ahead than `HANDSHAKE_IAT_LEEWAY_SECONDS` came from a clock the
 * core no longer believes, and keeping it would mint tokens the relay refuses as from the future,
 * again and again; it is dropped. The caller remembers an `iat` only after its handshake connected.
 */
export function nextHandshakeIat(relayNowSeconds: number, lastHandshakeIat?: number): number {
    if (lastHandshakeIat === undefined || lastHandshakeIat > relayNowSeconds + HANDSHAKE_IAT_LEEWAY_SECONDS) {
        return relayNowSeconds;
    }
    return Math.max(relayNowSeconds, lastHandshakeIat);
}
