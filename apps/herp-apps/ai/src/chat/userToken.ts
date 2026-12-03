/**
 * @file The user token of a running turn. The core's proxy sends a fresh delegated token with every
 * request, and each lives two minutes. A turn runs longer, so it keeps the token that lives longest
 * out of the requests of its own caller: the polls and the stop. The expiry is read from the token's
 * payload without a check of the signature; the core checks the token on every call it is used for.
 * A token is kept in memory only and is never logged.
 */

/** When a delegated user token ends, in epoch milliseconds, or nothing when it names no expiry. */
export function tokenExpiry(token: string): number | undefined {
    const payload = token.split(".")[1];
    if (!payload) return undefined;
    try {
        const claims: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
        const exp = claims && typeof claims === "object" ? (claims as { exp?: unknown }).exp : undefined;
        return typeof exp === "number" && Number.isFinite(exp) ? exp * 1000 : undefined;
    } catch {
        return undefined;
    }
}

export interface ITokenHolder {
    /** Takes the token when it comes from the turn's caller and lives longer than the one held. */
    offer(caller: string | undefined, token: string | undefined): boolean;
    /** The token that lives longest, or nothing once it ran out. */
    newest(): string | undefined;
    /** Milliseconds the held token still lives; 0 without one. */
    remainingMs(): number;
}

/** The token holder of a turn `caller` started. */
export function createTokenHolder(caller: string, now: () => number): ITokenHolder {
    let held: { token: string; expiresAt: number } | undefined;
    const remainingMs = () => (held ? Math.max(0, held.expiresAt - now()) : 0);
    return {
        offer: (from, token) => {
            if (from !== caller || !token) return false;
            const expiresAt = tokenExpiry(token);
            if (expiresAt === undefined || (held && expiresAt <= held.expiresAt)) return false;
            held = { token, expiresAt };
            return true;
        },
        newest: () => (held && remainingMs() > 0 ? held.token : undefined),
        remainingMs,
    };
}
