import { describe, expect, it } from "@jest/globals";
import type HerpConnect from "herp-connect";
import BackupStore from "./BackupStore.js";

/**
 * The shape of a content filter, which is the one thing this wrapper exists for.
 *
 * A filter the api does not understand is not an error — it is silently no filter, and a lookup
 * with `limit: 1` then answers with the first record of the collection. That is how every client
 * once resolved to the same one, so the assertions below are about the envelope (`fields`), not
 * about the conditions inside it.
 */
describe("BackupStore filters", () => {

    /** A connector that records the query instead of calling anything. */
    function recordingStore() {
        const calls: Array<{ entity: string; params: Record<string, unknown> }> = [];
        const connector = {
            content: {
                listRaw: async (_bundle: string, entity: string, params: Record<string, unknown>) => {
                    calls.push({ entity, params });
                    return { data: [], length: 0 };
                },
            },
        } as unknown as HerpConnect;

        return { store: new BackupStore(connector), calls };
    }

    const filterOf = (params: Record<string, unknown>) => JSON.parse(String(params.filter));


    it("asks for the client with that identifier, not for the first one there is", async () => {
        const { store, calls } = recordingStore();

        await store.findClientByIdentifier("abc123");

        expect(calls[0].entity).toBe("backupClient");
        expect(filterOf(calls[0].params).fields).toEqual({ identifier: { $eq: "abc123" } });
    });


    // The enrollment's re-attach: this is what decides whether a machine finds its own record or
    // takes over somebody else's.
    it("asks for the client with that hostname", async () => {
        const { store, calls } = recordingStore();

        await store.findClientByHostname("backup-01.his");

        expect(filterOf(calls[0].params).fields).toEqual({ hostname: { $eq: "backup-01.his" } });
    });


    it("asks for the backups of one client, storage resolved", async () => {
        const { store, calls } = recordingStore();

        await store.listBackupsForClient("Content__backup__backupClient.6a3a51ca9dc66fa53f62dd6f");

        expect(filterOf(calls[0].params).fields).toEqual({
            client: { $eq: "Content__backup__backupClient.6a3a51ca9dc66fa53f62dd6f" },
        });
        expect(calls[0].params.populate).toBe("storage");
    });


    it("asks for jobs that are still running but stopped reporting", async () => {
        const { store, calls } = recordingStore();

        await store.listStaleRunningJobs("2026-08-18T10:00:00.000Z");

        expect(filterOf(calls[0].params).fields).toEqual({
            status: { $in: ["running", "queued"] },
            lastHeartbeatAt: { $lt: "2026-08-18T10:00:00.000Z" },
        });
    });
});
