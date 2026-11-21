import { describe, expect, it } from "@jest/globals";
import { AppSettingsError } from "herp-app";
import type { IPdfSettings } from "./gotenbergOptions.js";
import type { ISettingsLog, ISettingsSource } from "./settingsStore.js";
import { PdfSettingsStore } from "./settingsStore.js";

/**
 * @file Specs of the settings the app keeps in memory, with a faked settings source: the first read
 * at start, a read again when an admin saved, a read again after the max age when the change call
 * got lost, overlapping reads, and a graceful first boot when the app is not installed yet.
 */
describe("PdfSettingsStore", () => {

    /** A settings source that answers with the next queued result, and counts the reads. */
    function source(...results: Array<IPdfSettings | Error>) {
        const queue = [...results];
        const fake = {
            reads: 0,
            async settings<T extends object>(): Promise<T> {
                fake.reads += 1;
                const next = queue.length > 1 ? queue.shift() : queue[0];
                if (next instanceof Error) {
                    throw next;
                }
                return { ...next } as T;
            },
        };
        return fake satisfies ISettingsSource;
    }

    function log() {
        const lines: string[] = [];
        const fake: ISettingsLog = {
            info: (message) => { lines.push(message); },
            warn: (message) => { lines.push(message); },
        };
        return { lines, log: fake };
    }

    const notInstalled = () => new AppSettingsError("notInstalled", "The core does not know this app as installed.", 401);

    it("keeps the settings it read in memory", async () => {
        const settings = source({ gotenbergUrl: "https://pdf.example.com", basicAuthPassword: "s3cret" });
        const store = new PdfSettingsStore(settings, { log: log().log });

        expect(await store.refresh()).toBe(true);

        expect(store.current).toEqual({ gotenbergUrl: "https://pdf.example.com", basicAuthPassword: "s3cret" });
        expect(await store.ensure()).toEqual(store.current);
        expect(settings.reads).toBe(1);
    });

    it("reads again on refresh, so a changed setting works without a restart", async () => {
        const store = new PdfSettingsStore(source({ timeoutMs: 1000 }, { timeoutMs: 2000 }), { log: log().log });

        await store.refresh();
        await store.refresh();

        expect(store.current).toEqual({ timeoutMs: 2000 });
    });

    it("has no settings when the app is not installed yet, and reads again later", async () => {
        let now = 0;
        const settings = source(notInstalled(), { gotenbergUrl: "https://pdf.example.com" });
        const output = log();
        const store = new PdfSettingsStore(settings, { log: output.log, retryAfterMs: 30_000, now: () => now });

        expect(await store.refresh()).toBe(false);
        expect(store.current).toBeUndefined();
        expect(output.lines.join("\n")).toMatch(/notInstalled/);

        // Too soon: no new read, the render goes on with the fallback.
        now = 10_000;
        expect(await store.ensure()).toBeUndefined();
        expect(settings.reads).toBe(1);

        now = 31_000;
        expect(await store.ensure()).toEqual({ gotenbergUrl: "https://pdf.example.com" });
        expect(settings.reads).toBe(2);
    });

    it("keeps the last settings when a read fails", async () => {
        const output = log();
        const store = new PdfSettingsStore(
            source({ timeoutMs: 1000 }, new AppSettingsError("failed", "The core is not reachable.")),
            { log: output.log },
        );

        await store.refresh();
        expect(await store.refresh()).toBe(false);

        expect(store.current).toEqual({ timeoutMs: 1000 });
        expect(output.lines.join("\n")).toMatch(/failed/);
    });

    it("takes the newest read when two overlap", async () => {
        let release: (value: IPdfSettings) => void = () => undefined;
        const slow = new Promise<IPdfSettings>((resolve) => { release = resolve; });
        let call = 0;
        const settings: ISettingsSource = {
            async settings<T extends object>(): Promise<T> {
                call += 1;
                return (call === 1 ? await slow : { timeoutMs: 2000 }) as T;
            },
        };
        const store = new PdfSettingsStore(settings, { log: log().log });

        const first = store.refresh();
        await store.refresh();
        release({ timeoutMs: 1000 });
        await first;

        expect(store.current).toEqual({ timeoutMs: 2000 });
    });

    it("does not let an old read win after a newer read failed", async () => {
        let release: (value: IPdfSettings) => void = () => undefined;
        const slow = new Promise<IPdfSettings>((resolve) => { release = resolve; });
        let call = 0;
        const settings: ISettingsSource = {
            async settings<T extends object>(): Promise<T> {
                call += 1;
                if (call === 1) {
                    return await slow as T;
                }
                throw new AppSettingsError("failed", "The core is not reachable.");
            },
        };
        const store = new PdfSettingsStore(settings, { log: log().log });

        // Read 1 started before an admin saved, read 2 after the save, and read 2 fails.
        const first = store.refresh();
        expect(await store.refresh()).toBe(false);
        release({ timeoutMs: 1000 });
        await first;

        expect(store.current).toBeUndefined();
    });

    it("reads again when the settings are older than the max age, also without a change call", async () => {
        let now = 0;
        const settings = source({ timeoutMs: 1000 }, { timeoutMs: 2000 });
        const store = new PdfSettingsStore(settings, { log: log().log, maxAgeMs: 60_000, now: () => now });

        await store.refresh();

        // Fresh enough: no read, the values in memory are used.
        now = 30_000;
        expect(await store.ensure()).toEqual({ timeoutMs: 1000 });
        expect(settings.reads).toBe(1);

        // The change call from the core got lost. After the max age the store reads by itself.
        now = 61_000;
        expect(await store.ensure()).toEqual({ timeoutMs: 2000 });
        expect(settings.reads).toBe(2);
    });

    it("keeps old settings when a read after the max age fails, and waits before it tries again", async () => {
        let now = 0;
        const settings = source({ timeoutMs: 1000 }, new AppSettingsError("failed", "The core is not reachable."), { timeoutMs: 2000 });
        const store = new PdfSettingsStore(settings, { log: log().log, maxAgeMs: 60_000, retryAfterMs: 30_000, now: () => now });

        await store.refresh();

        now = 61_000;
        expect(await store.ensure()).toEqual({ timeoutMs: 1000 });
        expect(settings.reads).toBe(2);

        // Too soon after the failed read: no new read.
        now = 70_000;
        expect(await store.ensure()).toEqual({ timeoutMs: 1000 });
        expect(settings.reads).toBe(2);

        now = 92_000;
        expect(await store.ensure()).toEqual({ timeoutMs: 2000 });
        expect(settings.reads).toBe(3);
    });

    // Documentation more than a guard: the store never formats a value. The log line that does
    // format the options is specced in gotenbergOptions.spec.ts (describeGotenberg).
    it("never logs a setting value", async () => {
        const output = log();
        const store = new PdfSettingsStore(source({ basicAuthUser: "pdf", basicAuthPassword: "s3cret" }), { log: output.log });

        await store.refresh();

        expect(output.lines.join("\n")).not.toContain("s3cret");
    });
});
