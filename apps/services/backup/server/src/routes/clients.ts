import type BackupStore from "../BackupStore.js";
import type CommandQueue from "../CommandQueue.js";
import { generateIdentifier, requireClient, tokenMatches } from "../auth.js";
import { header, type RouteApp } from "../http.js";
import type { IBackupServiceConfig } from "../types.js";

interface EnrollBody {
    hostname?: string;
    name?: string;
    version?: string;
}

/**
 * Client lifecycle routes: enrollment (zero-config bootstrap) and the
 * per-client backup definitions / command channel.
 */
export function registerClientRoutes(
    app: RouteApp,
    store: BackupStore,
    commands: CommandQueue,
    config: IBackupServiceConfig,
): void {
    /**
     * Zero-config bootstrap. A client starts with only the service URL and the
     * shared enrollment token; it posts its hostname and receives a stable
     * identifier it persists and uses for every later call. Idempotent per
     * hostname so a restarted/redeployed container re-attaches to its record.
     */
    app.post("/backup/clients/enroll", async (req, res) => {
        const token = header(req, "x-enroll-token");
        if (!tokenMatches(token, config.enrollmentToken)) {
            return res.code(401).send({ error: "invalid enrollment token" });
        }

        const body = (req.body ?? {}) as EnrollBody;
        const hostname = body.hostname?.trim();
        if (!hostname) {
            return res.code(400).send({ error: "hostname is required" });
        }

        const now = new Date().toISOString();
        const existing = await store.findClientByHostname(hostname);

        if (existing) {
            // Re-issue an identifier only if the record never had one.
            const identifier = existing.identifier ?? generateIdentifier();
            const updated = await store.updateClient(existing._hid.toString(), {
                identifier,
                version: body.version,
                status: ["online"],
                lastSeenAt: now,
            });
            return res.send({ clientId: updated._hid, identifier });
        }

        const identifier = generateIdentifier();
        const created = await store.createClient({
            name: body.name ?? hostname,
            hostname,
            identifier,
            version: body.version,
            status: ["online"],
            enrolledAt: now,
            lastSeenAt: now,
        });
        return res.code(201).send({ clientId: created._hid, identifier });
    });

    /**
     * The resolved backup definitions for the authenticated client, with the
     * storage reference populated. Replaces the client's old direct
     * `/content/backup/backup?filter=...` call.
     */
    app.get("/backup/clients/me/backups", async (req, res) => {
        const client = await requireClient(req, res, store);
        if (!client) return;

        const backups = await store.listBackupsForClient(client._hid.toString());
        return res.send({ data: backups, length: backups.length });
    });

    /**
     * Control channel: returns and drains any pending run-now/cancel commands.
     * Currently returns immediately; the client polls on an interval. Can be
     * upgraded to a held long-poll without changing the client contract.
     */
    app.get("/backup/clients/me/commands", async (req, res) => {
        const client = await requireClient(req, res, store);
        if (!client) return;

        return res.send({ commands: commands.drain(client._hid.toString()) });
    });
}
