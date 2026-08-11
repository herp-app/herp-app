import * as Crypto from "node:crypto";
import type { IApiConnection, IPrincipalCredentials } from "./types.js";

/**
 * Parse HTTP Basic credentials into the end user's API-key pair. The
 * password carries the whole app password ("<24-hex key id>.<secret>") —
 * WebDAV clients offer exactly one secret field, so both parts travel in
 * it; the username is not evaluated.
 */
export function parseBasicAuth(header: string | undefined): IPrincipalCredentials | undefined {
    if (!header) return undefined;
    const match = /^Basic\s+(.+)$/i.exec(header.trim());
    if (!match) return undefined;

    let decoded: string;
    try {
        decoded = Buffer.from(match[1], "base64").toString("utf8");
    } catch {
        return undefined;
    }

    // RFC 7617: the first colon separates user and password.
    const colon = decoded.indexOf(":");
    if (colon < 0) return undefined;
    const password = decoded.slice(colon + 1);

    const dot = password.indexOf(".");
    if (dot < 0) return undefined;
    const keyId = password.slice(0, dot);
    const secret = password.slice(dot + 1);
    if (!/^[a-f0-9]{24}$/i.test(keyId) || secret.length === 0) return undefined;

    return { keyId, secret };
}

/**
 * Signature-auth header for a herp API request, HMAC-signed with the END
 * USER's key — every call carries the user's own permissions. Mirrors
 * HerpRestApi._apiSignature (herp-connect): the signing string covers
 * `(request-target)` (method + path incl. query) and `host`.
 */
export function signatureHeader(
    credentials: IPrincipalCredentials,
    connection: IApiConnection,
    method: string,
    pathWithQuery: string,
): string {
    const host = `${connection.host.replace("http://", "").replace("https://", "")}:${connection.port}`;
    const signingString = `(request-target): ${method.toLowerCase()} ${pathWithQuery}\nhost: ${host}`;

    const hmac = Crypto.createHmac("sha256", credentials.secret);
    hmac.update(signingString);
    const signature = hmac.digest("base64");

    return `Signature keyId="${credentials.keyId}",algorithm="hmac-sha256",headers="(request-target) host",signature="${signature}"`;
}
