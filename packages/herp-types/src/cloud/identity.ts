/**
 * @file Who an instance is: its id, its public key and thumbprint, its fingerprint, the claim that
 * pairs it with an account, and its slug.
 */

/** An instance id: a herp hid of type `Instance`, minted by the core with `new HerpId('Instance')`. */
export type CloudInstanceId = `Instance.${string}`;

/** Its exact shape, as a JSON-schema `pattern` (and for `new RegExp`). */
export const CLOUD_INSTANCE_ID_PATTERN = '^Instance[.][0-9a-f]{24}$';
const INSTANCE_ID = new RegExp(CLOUD_INSTANCE_ID_PATTERN);

export function isCloudInstanceId(value: unknown): value is CloudInstanceId {
    return typeof value === 'string' && INSTANCE_ID.test(value);
}

/**
 * The public half of an EC P-256 key as a JWK: exactly the four members
 * `KeyObject.export({ format: 'jwk' })` returns. The instance key and the cloud's anchor keys share it.
 *
 * A JWK, not PEM: the type pins key type and curve, so neither an RSA key nor an HMAC secret can be
 * submitted in its place; it travels as plain JSON; and its RFC 7638 thumbprint is a canonical key id
 * (`kid`). A type alias, not an interface, so it is assignable to Node's `JsonWebKey` (which carries
 * an index signature) in `createPublicKey({ key, format: 'jwk' })`.
 */
export type CloudPublicJwk = {
    kty: 'EC';
    crv: 'P-256';
    /** Canonical base64url, 32 bytes. */
    x: string;
    /** Canonical base64url, 32 bytes. */
    y: string;
};

const PUBLIC_JWK_MEMBERS = 'crv,kty,x,y';
/**
 * 32 bytes in canonical base64url. 43 characters hold 258 bits, so the last character carries 4 bits
 * of the value and 2 that must be zero: one of 16 characters. Decoders ignore those 2 bits, so without
 * the check each coordinate would have four spellings, and one key sixteen thumbprints.
 */
const BASE64URL_32_BYTES = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

/**
 * The trust-boundary check for a submitted key: exactly the four public members, with coordinates in
 * canonical base64url, as `KeyObject.export` writes them, so one key has one thumbprint.
 * `createPublicKey` also accepts a PRIVATE JWK and quietly derives the public key from it, so a leaked
 * `d` must be refused here rather than used.
 */
export function isCloudPublicJwk(value: unknown): value is CloudPublicJwk {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false;
    }
    const jwk = value as Record<string, unknown>;
    return Object.keys(jwk).sort().join(',') === PUBLIC_JWK_MEMBERS
        && jwk.kty === 'EC'
        && jwk.crv === 'P-256'
        && typeof jwk.x === 'string' && BASE64URL_32_BYTES.test(jwk.x)
        && typeof jwk.y === 'string' && BASE64URL_32_BYTES.test(jwk.y);
}

/**
 * The RFC 7638 thumbprint input of a key: its required members in lexicographic order, without
 * whitespace. The SHA-256 of its UTF-8 bytes, base64url-encoded, is the key's `kid`. The core hashes it
 * with node:crypto and the cloud with jose (`calculateJwkThumbprint`); one shared input keeps the two
 * identical, and both test it against `CLOUD_JWK_THUMBPRINT_VECTOR`.
 */
export function cloudJwkThumbprintInput(jwk: CloudPublicJwk): string {
    return JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y });
}

/** The P-256 key of RFC 7517 Appendix A.1 with its RFC 7638 thumbprint: the conformance vector of both repos. */
export const CLOUD_JWK_THUMBPRINT_VECTOR = {
    jwk: {
        kty: 'EC',
        crv: 'P-256',
        x: 'MKBCTNIcKUSDii11ySs3526iDZ8AiTo7Tu6KPAqv7D4',
        y: '4Etl6SRW2YiLUrN5vfvVHuhp7x8PxltmWWlbbM4IFyM',
    },
    thumbprint: 'cn-I_WNMClehiVp51i_0VpOENW1upEerA8sEam5hn-s',
} as const satisfies { jwk: CloudPublicJwk; thumbprint: string };

/**
 * What tells one installation from a copy of it: two lowercase hex SHA-256 digests the
 * cloud compares and never interprets. It flags a clone (one instance id, two fingerprints at once)
 * in its audit log; the core blocks nothing.
 */
export interface ICloudFingerprint {
    /** Digest of a marker in the instance's database. */
    db: string;
    /** Digest of a marker of the host the core runs on. */
    host: string;
}

/**
 * Body of `POST /v1/instances/claim`, sent when an operator enters a pairing code in the System
 * Manager. It travels with `Authorization: Bearer <instance token, aud api>` signed by the key in
 * `publicKey`, and cloud-api verifies that token against this very key. That is proof of possession:
 * nobody claims an instance id with a key they do not hold. The token's `cth` binds it to `code`.
 * Instance id, core version and fingerprint are read from the verified token (`sub`, `ver`, `fpr`),
 * not from this body.
 *
 * A core keeps its instance id for good. After a disconnect or a lost key it claims again under the
 * same id with a new key, and cloud-api, finding a disconnected instance of the same account, takes
 * the key and keeps the slug.
 */
export interface ICloudClaimRequest {
    /**
     * The code from the console, trimmed, 1 to `CLOUD_PAIRING_CODE_MAX_LENGTH` characters. Opaque to
     * the core, so cloud-api may change its format.
     */
    code: string;
    publicKey: CloudPublicJwk;
    /** The operator's name for the instance, shown in the console: 1 to `CLOUD_CLAIM_LABEL_MAX_LENGTH` characters. */
    label: string;
    /** `CLOUD_PROTOCOL_VERSION` of the core. */
    protocol: number;
}

/**
 * The longest pairing code cloud-api takes, in characters: Unicode code points, the way its JSON
 * schema counts a string's length, so the core counts with `[...code].length`, not `code.length`.
 */
export const CLOUD_PAIRING_CODE_MAX_LENGTH = 64;

/** The longest instance label cloud-api takes, in characters counted like `CLOUD_PAIRING_CODE_MAX_LENGTH`. */
export const CLOUD_CLAIM_LABEL_MAX_LENGTH = 80;

/** cloud-api's answer to a claim; the core stores it locally and shows it in the System card. */
export interface ICloudClaimResponse {
    /** The public address `<slug>.cloud.herp.app`; assigned by the cloud, renamable there, kept across re-pairing. */
    slug: string;
    accountId: string;
    /** The account's display name. */
    accountName: string;
}

/**
 * A slug is one DNS label: lowercase letters, digits and single hyphens, 3 to 32 characters, neither
 * starting nor ending with a hyphen. No `--`, which also keeps punycode look-alikes (`xn--...`) out.
 * A JSON-schema `pattern`.
 */
export const CLOUD_SLUG_PATTERN = '^[a-z0-9](?:[a-z0-9]|-(?!-)){1,30}[a-z0-9]$';

/**
 * Slugs no instance gets: the hosts the cloud itself serves under `cloud.herp.app`, names
 * a consumer would trust as ours, and hostnames clients probe by convention.
 */
export const CLOUD_RESERVED_SLUGS = [
    // hosts the cloud itself serves
    'admin', 'api', 'app', 'console', 'docs', 'mail', 'relay', 'status', 'www',
    // names a consumer would take for ours
    'account', 'auth', 'billing', 'cdn', 'cloud', 'help', 'herp', 'login', 'registry', 'static', 'support',
    // hostnames clients probe by convention
    'autoconfig', 'autodiscover', 'imap', 'mta-sts', 'pop', 'smtp', 'wpad',
] as const;

const SLUG = new RegExp(CLOUD_SLUG_PATTERN);

/**
 * Whether `value` may name an instance: well-formed and not reserved. A boolean, not a type
 * predicate: a predicate would narrow a reserved but well-formed string to `never` in the false branch.
 */
export function isCloudSlug(value: string): boolean {
    return SLUG.test(value) && !(CLOUD_RESERVED_SLUGS as ReadonlyArray<string>).includes(value);
}
