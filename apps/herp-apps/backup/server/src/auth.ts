import * as Crypto from "node:crypto";
import type BackupStore from "./BackupStore.js";
import { header, type HttpReply, type HttpRequest } from "./http.js";
import type { IBackupClient } from "./types.js";

/** Random opaque identifier a client uses to authenticate after enrollment. */
export function generateIdentifier(): string {
    return Crypto.randomBytes(24).toString("hex");
}

/** Constant-time comparison for the shared enrollment token. */
export function tokenMatches(provided: string | undefined, expected: string): boolean {
    if (!provided || !expected) return false;
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    return a.length === b.length && Crypto.timingSafeEqual(a, b);
}

/**
 * Resolve the client behind an authenticated request via the `x-client-id`
 * header. Sends a 401 and returns null when the identifier is missing or
 * unknown. Touches `lastSeenAt`/`status` as a side effect so the dashboard
 * reflects connectivity on every contact.
 */
export async function requireClient(
    req: HttpRequest,
    res: HttpReply,
    store: BackupStore,
): Promise<IBackupClient | null> {
    const identifier = header(req, "x-client-id");
    if (!identifier) {
        res.code(401).send({ error: "missing x-client-id header" });
        return null;
    }

    const client = await store.findClientByIdentifier(identifier);
    if (!client) {
        res.code(401).send({ error: "unknown client identifier" });
        return null;
    }

    // Best-effort liveness touch; never block the request on it.
    store
        .updateClient(client._hid.toString(), { lastSeenAt: new Date().toISOString(), status: ["online"] })
        .catch((e) => console.warn("Failed to touch client lastSeenAt", e));

    return client;
}
