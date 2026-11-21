import type { IncomingHttpHeaders } from "http";
import * as Crypto from "crypto";
import { CORE_SIGNATURE_ALGORITHM, CORE_SIGNATURE_MAX_AGE_MS, CORE_SIGNED_HEADERS, coreSigningString, parseSignatureHeader } from "herp-types/utils";

/**
 * @file Checking that a call on the core-facing port was signed with the api key the app holds now.
 * The core signs it with that key (herp-types/utils coreSignature), the same key the app signs its
 * calls to the core with. A call is taken only when the key is the app's, the HMAC over method,
 * path, host and date matches, and the date is at most five minutes away. An app without a key or
 * without a secret takes none. The check proves the caller holds the app's current key. It does
 * not prove more, because the unchecked POST /install can replace that key (see HerpAppInstance).
 */

/** What of a request the check reads. */
export interface ICoreSignedRequestIn {
    method: string;
    /** The path with its query, as received. */
    url: string;
    headers: IncomingHttpHeaders;
}

/** Whether the core signed this request with the app's api key. */
export function isSignedByCore(
    request: ICoreSignedRequestIn,
    credentials: { apiKey?: string; apiSecret?: string },
    now: number = Date.now(),
): boolean {
    const { apiKey, apiSecret } = credentials;
    if (!apiKey || !apiSecret) {
        return false;
    }
    const signature = parseSignatureHeader(request.headers.authorization);
    if (!signature
        || signature.keyId !== apiKey
        || signature.algorithm !== CORE_SIGNATURE_ALGORITHM
        || signature.headers !== CORE_SIGNED_HEADERS) {
        return false;
    }
    const date = request.headers.date;
    const host = request.headers.host;
    const sentAt = typeof date === "string" ? Date.parse(date) : NaN;
    if (typeof host !== "string" || Number.isNaN(sentAt) || Math.abs(now - sentAt) > CORE_SIGNATURE_MAX_AGE_MS) {
        return false;
    }
    const text = coreSigningString({ method: request.method, path: request.url, host, date: String(date) });
    const expected = Crypto.createHmac("sha256", apiSecret).update(text).digest();
    const given = Buffer.from(signature.signature, "base64");
    return given.length === expected.length && Crypto.timingSafeEqual(given, expected);
}
