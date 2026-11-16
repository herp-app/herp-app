/**
 * @file The signature the core puts on a call to an app, so the app knows the caller holds its
 * current api key. It is the same scheme an app signs its own calls to the core with (herp-connect).
 * That is an HMAC SHA-256 with the app's api secret, keyed by its api key, in a `Signature ...`
 * Authorization header.
 * The core signs the method, the path, the host and the date. The app checks the date as well, so an
 * old call sent again is refused. Only the text and the header live here. The HMAC itself is done
 * with node crypto on both sides, because this module is also loaded in the browser.
 */

/** The only algorithm the core signs with. */
export const CORE_SIGNATURE_ALGORITHM = "hmac-sha256";

/** What the core signs, in this order. */
export const CORE_SIGNED_HEADERS = "(request-target) host date";

/** How far the date of a signed call may be from the app's clock, either way. */
export const CORE_SIGNATURE_MAX_AGE_MS = 5 * 60 * 1000;

export interface ICoreSignedRequest {
    method: string;
    /** The path with its query, as the app receives it. */
    path: string;
    /** The Host header, `<host>:<port>`. */
    host: string;
    /** The Date header, in HTTP date format. */
    date: string;
}

export interface ICoreSignature {
    keyId: string;
    algorithm: string;
    headers: string;
    signature: string;
}

/** The text the core signs and the app checks. */
export function coreSigningString(request: ICoreSignedRequest): string {
    return `(request-target): ${request.method.toLowerCase()} ${request.path}\nhost: ${request.host}\ndate: ${request.date}`;
}

/** The Authorization header for a signature (base64) made with the api key `keyId`. */
export function coreSignatureHeader(args: { keyId: string; signature: string }): string {
    return `Signature keyId="${args.keyId}",algorithm="${CORE_SIGNATURE_ALGORITHM}",headers="${CORE_SIGNED_HEADERS}",signature="${args.signature}"`;
}

/** The parts of a `Signature ...` Authorization header, or nothing when one of them is missing. */
export function parseSignatureHeader(value: string | Array<string> | undefined): ICoreSignature | undefined {
    if (typeof value !== "string" || !value.toLowerCase().startsWith("signature ")) {
        return undefined;
    }
    const parts: Record<string, string> = {};
    for (const match of value.slice("signature ".length).matchAll(/([a-zA-Z]+)="([^"]*)"/g)) {
        parts[match[1].toLowerCase()] = match[2];
    }
    const { keyid, algorithm, headers, signature } = parts;
    if (!keyid || !algorithm || !headers || !signature) {
        return undefined;
    }
    return { keyId: keyid, algorithm, headers, signature };
}
