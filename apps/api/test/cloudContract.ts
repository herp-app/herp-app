import { createHash, createPublicKey } from 'node:crypto';
import jwt from 'jsonwebtoken';
import {
    CLOUD_CLAIM_LABEL_MAX_LENGTH,
    CLOUD_INSTANCE_TOKEN_TTL_SECONDS,
    CLOUD_JWT_ALGORITHM,
    CLOUD_PAIRING_CODE_MAX_LENGTH,
    CLOUD_PROTOCOL_VERSION,
    CLOUD_RESPONSE_HEADERS,
    CLOUD_TOKEN_TYPES,
    CLOUD_TUNNEL_LIMITS,
    cloudJwkThumbprintInput,
    isCloudInstanceId,
    isCloudPublicJwk,
} from 'herp-types/cloud';
import type { CloudInstanceTokenAudience, CloudPublicJwk } from 'herp-types/cloud';

/**
 * @file What the core sends herp Cloud, held against the public contract in `herp-types/cloud` and
 * nothing else: the token types and claims (`ICloudInstanceTokenClaims`), the claim body
 * (`ICloudClaimRequest`), the answer an envelope gets (`ICloudResponse`) and the tunnel limits.
 *
 * Each check lists every way a value departs from the contract, as sentences for a failing spec; an
 * empty list means it conforms. None of them says how the cloud would answer such a value: which of
 * its checks comes first, which refusal code it picks, or what it remembers between requests is the
 * cloud's own business, and the cloud's conformance tests run the real core against the real
 * services. The stubs in this folder record what the core sent, so a spec can run these checks on it.
 */

/** A JWT's two JSON parts, decoded without any check; undefined when the token has no such parts. */
export interface IDecodedJwt {
    header: Record<string, unknown>;
    payload: Record<string, unknown>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const INSTANCE_TOKEN_CLAIMS = ['aud', 'exp', 'fpr', 'iat', 'jti', 'sub', 'ver'];
const CLAIM_REQUEST_MEMBERS = 'code,label,protocol,publicKey';
const RESPONSE_MEMBERS = new Set(['id', 'status', 'headers', 'body']);

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decodeSegment(segment: string): unknown {
    try {
        return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
    } catch {
        return undefined;
    }
}

/** The header and payload of a compact JWT, read without verifying anything. */
export function decodeJwt(token: unknown): IDecodedJwt | undefined {
    if (typeof token !== 'string') {
        return undefined;
    }
    const parts = token.split('.');
    if (parts.length !== 3) {
        return undefined;
    }
    const header = decodeSegment(parts[0]);
    const payload = decodeSegment(parts[1]);
    return isRecord(header) && isRecord(payload) ? { header, payload } : undefined;
}

/** The RFC 7638 thumbprint of `jwk`, hashed from the contract's own input. */
export function thumbprintOf(jwk: CloudPublicJwk): string {
    return createHash('sha256').update(cloudJwkThumbprintInput(jwk), 'utf8').digest('base64url');
}

/** Code points, the way the contract counts the length of a code or a label. */
function codePoints(value: string): number {
    return [...value].length;
}

export interface IInstanceTokenExpectation {
    audience: CloudInstanceTokenAudience;
    /** The public half of the key the token must be signed with. */
    publicJwk: CloudPublicJwk;
    /** On a claim proof: the `cth` the token must carry. Any other token carries none. */
    codeHash?: string;
}

/**
 * How an instance token departs from `ICloudInstanceTokenClaims`: the header must name ES256,
 * `herp-instance+jwt` and the key's thumbprint as `kid`; the signature must be the key's; the claims
 * are exactly those of the type, `aud` a single string, a lifetime of at most
 * `CLOUD_INSTANCE_TOKEN_TTL_SECONDS`, `jti` a UUID, `fpr` two lowercase hex SHA-256 digests, `cth`
 * only on a claim proof, and never `act`. The time window against a clock is the spec's to check,
 * since only the spec knows which clock the token was minted on.
 */
export function instanceTokenProblems(token: unknown, expected: IInstanceTokenExpectation): Array<string> {
    const decoded = decodeJwt(token);
    if (!decoded || typeof token !== 'string') {
        return ['The token is no compact JWT with JSON header and payload.'];
    }
    const problems: Array<string> = [];
    const { header, payload } = decoded;
    if (header.alg !== CLOUD_JWT_ALGORITHM) {
        problems.push(`The header names alg ${String(header.alg)}, not ${CLOUD_JWT_ALGORITHM}.`);
    }
    if (header.typ !== CLOUD_TOKEN_TYPES.instance) {
        problems.push(`The header names typ ${String(header.typ)}, not ${CLOUD_TOKEN_TYPES.instance}.`);
    }
    if (header.kid !== thumbprintOf(expected.publicJwk)) {
        problems.push('The header kid is not the thumbprint of the instance key.');
    }
    try {
        jwt.verify(token, createPublicKey({ key: expected.publicJwk, format: 'jwk' }), {
            algorithms: [CLOUD_JWT_ALGORITHM],
            ignoreExpiration: true,
            ignoreNotBefore: true,
        });
    } catch (error) {
        problems.push(`The signature is not the instance key's (${(error as Error).message}).`);
    }

    const wanted = expected.codeHash === undefined ? INSTANCE_TOKEN_CLAIMS : [...INSTANCE_TOKEN_CLAIMS, 'cth'].sort();
    const present = Object.keys(payload).sort();
    if (present.join(',') !== wanted.join(',')) {
        problems.push(`The claims are ${present.join(', ')}, where the contract has ${wanted.join(', ')}.`);
    }
    if (!isCloudInstanceId(payload.sub)) {
        problems.push('sub is no instance id.');
    }
    if (payload.aud !== expected.audience) {
        problems.push(`aud is ${JSON.stringify(payload.aud)}, not the single audience ${expected.audience}.`);
    }
    const { iat, exp } = payload;
    if (!Number.isSafeInteger(iat) || !Number.isSafeInteger(exp)) {
        problems.push('iat and exp are not whole seconds.');
    } else if ((exp as number) <= (iat as number) || (exp as number) - (iat as number) > CLOUD_INSTANCE_TOKEN_TTL_SECONDS) {
        problems.push(`The token lives ${(exp as number) - (iat as number)} seconds, outside 1 to ${CLOUD_INSTANCE_TOKEN_TTL_SECONDS}.`);
    }
    if (typeof payload.jti !== 'string' || !UUID.test(payload.jti)) {
        problems.push('jti is no UUID.');
    }
    if (typeof payload.ver !== 'string' || payload.ver === '') {
        problems.push('ver names no core version.');
    }
    const fpr = payload.fpr;
    if (!isRecord(fpr) || Object.keys(fpr).sort().join(',') !== 'db,host'
        || typeof fpr.db !== 'string' || !SHA256_HEX.test(fpr.db)
        || typeof fpr.host !== 'string' || !SHA256_HEX.test(fpr.host)) {
        problems.push('fpr is not two lowercase hex SHA-256 digests.');
    }
    if (expected.codeHash !== undefined && payload.cth !== expected.codeHash) {
        problems.push('cth is not the hash of the claimed code.');
    }
    return problems;
}

/**
 * How a claim body departs from `ICloudClaimRequest`: exactly `code`, `publicKey`, `label` and
 * `protocol`; code and label within their lengths in code points; the public JWK's four members;
 * the core's protocol generation.
 */
export function claimRequestProblems(body: unknown): Array<string> {
    if (!isRecord(body)) {
        return ['The claim body is no JSON object.'];
    }
    const problems: Array<string> = [];
    if (Object.keys(body).sort().join(',') !== CLAIM_REQUEST_MEMBERS) {
        problems.push(`The claim body has ${Object.keys(body).sort().join(', ')}, where the contract has ${CLAIM_REQUEST_MEMBERS}.`);
    }
    if (typeof body.code !== 'string' || codePoints(body.code) < 1 || codePoints(body.code) > CLOUD_PAIRING_CODE_MAX_LENGTH) {
        problems.push(`code is no string of 1 to ${CLOUD_PAIRING_CODE_MAX_LENGTH} characters.`);
    }
    if (typeof body.label !== 'string' || codePoints(body.label) < 1 || codePoints(body.label) > CLOUD_CLAIM_LABEL_MAX_LENGTH) {
        problems.push(`label is no string of 1 to ${CLOUD_CLAIM_LABEL_MAX_LENGTH} characters.`);
    }
    if (!isCloudPublicJwk(body.publicKey)) {
        problems.push('publicKey is not the four public members of an EC P-256 JWK.');
    }
    if (body.protocol !== CLOUD_PROTOCOL_VERSION) {
        problems.push(`protocol is ${JSON.stringify(body.protocol)}, not ${CLOUD_PROTOCOL_VERSION}.`);
    }
    return problems;
}

/**
 * How an answer to an envelope departs from `ICloudResponse`: the request's `id`, an HTTP status,
 * only the response headers the contract lets travel (`CLOUD_RESPONSE_HEADERS`, lowercase) with
 * string values within `maxHeaderBytes`, and a body of bytes within `maxBodyBytes`.
 */
export function cloudResponseProblems(raw: unknown, expectedId: string): Array<string> {
    if (!isRecord(raw)) {
        return ['The answer is no object.'];
    }
    const problems: Array<string> = [];
    const extra = Object.keys(raw).filter((member) => !RESPONSE_MEMBERS.has(member));
    if (extra.length > 0) {
        problems.push(`The answer carries ${extra.join(', ')}, which ICloudResponse has not.`);
    }
    if (raw.id !== expectedId) {
        problems.push('The answer carries another request id.');
    }
    if (typeof raw.status !== 'number' || !Number.isInteger(raw.status) || raw.status < 100 || raw.status > 599) {
        problems.push(`The status ${JSON.stringify(raw.status)} is no HTTP status.`);
    }
    if (!isRecord(raw.headers)) {
        problems.push('The answer has no headers object.');
    } else {
        let headerBytes = 0;
        for (const [name, value] of Object.entries(raw.headers)) {
            if (!(CLOUD_RESPONSE_HEADERS as ReadonlyArray<string>).includes(name)) {
                problems.push(`The header ${name} is not one that travels back.`);
            }
            if (typeof value !== 'string') {
                problems.push(`The header ${name} is no string.`);
                continue;
            }
            headerBytes += Buffer.byteLength(name) + Buffer.byteLength(value);
        }
        if (headerBytes > CLOUD_TUNNEL_LIMITS.maxHeaderBytes) {
            problems.push(`The headers take ${headerBytes} bytes, above ${CLOUD_TUNNEL_LIMITS.maxHeaderBytes}.`);
        }
    }
    if (raw.body !== undefined) {
        if (!(raw.body instanceof Uint8Array)) {
            problems.push('The body is not bytes.');
        } else if (raw.body.byteLength > CLOUD_TUNNEL_LIMITS.maxBodyBytes) {
            problems.push(`The body has ${raw.body.byteLength} bytes, above ${CLOUD_TUNNEL_LIMITS.maxBodyBytes}.`);
        }
    }
    return problems;
}
