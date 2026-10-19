import { createHash, createPublicKey } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { cloudJwkThumbprintInput, isCloudPublicJwk } from 'herp-types/cloud';
import type { CloudPublicJwk } from 'herp-types/cloud';

/**
 * @file The key arithmetic Cloud Connect shares between the instance identity and the trust anchor:
 * the public JWK of a key and its RFC 7638 thumbprint. The cloud computes the same thumbprint with
 * jose; both sides hash `cloudJwkThumbprintInput`, and both test it against
 * `CLOUD_JWK_THUMBPRINT_VECTOR`.
 */

/** The RFC 7638 thumbprint of a key: the `kid` of every token signed with it. */
export function cloudJwkThumbprint(jwk: CloudPublicJwk): string {
    return createHash('sha256').update(cloudJwkThumbprintInput(jwk), 'utf8').digest('base64url');
}

/**
 * The public half of an EC P-256 key as exactly the four members the protocol allows. Node exports
 * a private key's JWK with `d`, so the members are picked rather than copied; anything but a P-256
 * key throws.
 */
export function cloudPublicJwkOf(key: KeyObject): CloudPublicJwk {
    const exported = createPublicKey(key).export({ format: 'jwk' });
    const jwk = { kty: exported.kty, crv: exported.crv, x: exported.x, y: exported.y };
    if (!isCloudPublicJwk(jwk)) {
        throw new Error('The key is not an EC P-256 key.');
    }
    return jwk;
}

/** Lowercase hex SHA-256, the form of both fingerprint digests. */
export function sha256Hex(value: string): string {
    return createHash('sha256').update(value, 'utf8').digest('hex');
}
