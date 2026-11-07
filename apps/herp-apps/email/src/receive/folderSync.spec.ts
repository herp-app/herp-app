import { describe, expect, it } from "@jest/globals";
import { Readable } from "node:stream";
import MailComposer from "nodemailer/lib/mail-composer";
import type { IFolderReader, IFolderState, IFolderSyncOptions } from "./folderSync.js";
import { StoreError, syncFolder } from "./folderSync.js";

/**
 * @file Specs of reading one folder's new mails against a recording fake
 * folder: a first read goes back a number of days (or starts with the next
 * mail) and leaves the older history alone, a continuing read takes the UIDs
 * above the last one and drops the newest mail `n:*` hands back anyway, a
 * renumbered folder is read afresh, where it stopped is reported after every
 * mail, an unreadable or vanished mail is passed over, a failing store stops
 * before its mail — and the folder is released whatever happens.
 */

const DAY = 24 * 60 * 60_000;
const NOW = new Date("2026-10-28T12:00:00Z");
const UID_VALIDITY = "1700000000";

const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY);

interface IFakeMail {
    uid: number;
    date: Date;
    raw: Buffer;
}

type ReaderCall =
    | ["open", string]
    | ["uidsAfter", number]
    | ["uidsSince", Date]
    | ["source", number]
    | ["uidOfMessageId", string]
    | ["release"];

/** A raw mail as a server would hand it out, its subject naming its UID. */
async function mail(uid: number, date: Date = daysAgo(1)): Promise<IFakeMail> {
    const raw = await new MailComposer({
        from: "kunde@example.org",
        to: "verkauf@his-print.de",
        subject: `Mail ${uid}`,
        date,
        messageId: `<${uid}@example.org>`,
        text: `Hallo ${uid}`,
    }).compile().build();
    return { uid, date, raw };
}

async function mails(...uids: Array<number | [number, number]>): Promise<IFakeMail[]> {
    return Promise.all(uids.map((entry) => Array.isArray(entry) ? mail(entry[0], daysAgo(entry[1])) : mail(entry)));
}

/** A recording fake of one IMAP folder. */
class FakeFolder implements IFolderReader {
    readonly calls: ReaderCall[] = [];
    released = 0;
    /** UIDs expunged between listing and downloading them. */
    readonly vanished = new Set<number>();
    /** Hands UIDs back newest first — the order a server answers in is not a promise. */
    descending = false;
    /** A reader command that fails like a dropped connection. */
    failing?: "uidsAfter" | "uidsSince" | "source";
    uidNext: number;

    constructor(readonly uidValidity: string, readonly mails: IFakeMail[], uidNext?: number) {
        this.uidNext = uidNext ?? Math.max(0, ...mails.map((entry) => entry.uid)) + 1;
    }

    /** Lets a mail arrive. */
    deliver(...arrived: IFakeMail[]): void {
        this.mails.push(...arrived);
        this.uidNext = Math.max(this.uidNext, ...arrived.map((entry) => entry.uid + 1));
    }

    async open(folder: string) {
        this.calls.push(["open", folder]);
        return {
            uidValidity: this.uidValidity,
            uidNext: this.uidNext,
            release: () => {
                this.released++;
                this.calls.push(["release"]);
            },
        };
    }

    async uidsAfter(lastUid: number): Promise<number[]> {
        this.calls.push(["uidsAfter", lastUid]);
        if (this.failing === "uidsAfter") throw new Error("Connection lost");
        const all = this.uids();
        const above = all.filter((uid) => uid > lastUid);
        // `n:*` with n above the newest UID still answers with the newest mail.
        const newest = all.at(-1);
        return this.ordered(above.length > 0 ? above : newest === undefined ? [] : [newest]);
    }

    async uidsSince(since: Date): Promise<number[]> {
        this.calls.push(["uidsSince", since]);
        if (this.failing === "uidsSince") throw new Error("Connection lost");
        return this.ordered(this.mails.filter((entry) => entry.date.getTime() >= since.getTime()).map((entry) => entry.uid).sort((a, b) => a - b));
    }

    async source(uid: number): Promise<Readable | undefined> {
        this.calls.push(["source", uid]);
        if (this.failing === "source") throw new Error("Connection lost");
        const found = this.mails.find((entry) => entry.uid === uid);
        return found && !this.vanished.has(uid) ? Readable.from([found.raw]) : undefined;
    }

    async uidOfMessageId(messageId: string): Promise<number | undefined> {
        this.calls.push(["uidOfMessageId", messageId]);
        return undefined;
    }

    /** The commands of one kind, in order. */
    called<K extends ReaderCall[0]>(kind: K): Array<Extract<ReaderCall, [K, ...unknown[]]>> {
        return this.calls.filter((call): call is Extract<ReaderCall, [K, ...unknown[]]> => call[0] === kind);
    }

    private uids(): number[] {
        return this.mails.map((entry) => entry.uid).sort((a, b) => a - b);
    }

    private ordered(uids: number[]): number[] {
        return this.descending ? [...uids].reverse() : uids;
    }
}

interface IStored {
    uid: number;
    uidValidity: string;
    subject?: string;
}

async function bytesOf(source: Readable): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of source) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    return Buffer.concat(chunks);
}

/** Sync options that record what they are told; `fail` makes storing a mail throw, `failProgress` reporting. */
function recorder(settings: { initialDays?: number; fail?: Map<number, Error>; failProgress?: Error; retryable?: (uid: number, error: unknown) => boolean } = {}) {
    const log: string[] = [];
    const stored: IStored[] = [];
    const reported: IFolderState[] = [];
    const unreadable: Array<[number, unknown]> = [];
    const options: IFolderSyncOptions = {
        initialDays: settings.initialDays ?? 30,
        now: () => NOW,
        async store(uid, source, uidValidity) {
            log.push(`store ${uid}`);
            const raw = await bytesOf(source);
            const error = settings.fail?.get(uid);
            if (error) throw error;
            stored.push({ uid, uidValidity, subject: /^Subject: (.*)$/m.exec(raw.toString("utf8"))?.[1]?.trim() });
        },
        async progress(state) {
            log.push(`progress ${state.lastUid}`);
            if (settings.failProgress) throw settings.failProgress;
            reported.push({ ...state });
        },
        unreadable(uid, error) {
            log.push(`unreadable ${uid}`);
            unreadable.push([uid, error]);
        },
        ...(settings.retryable ? { retryable: settings.retryable } : {}),
    };
    return { options, log, stored, reported, unreadable, storedUids: () => stored.map((entry) => entry.uid) };
}

describe("syncFolder — a first read", () => {

    it("reads a folder seen for the first time back initialDays, not to its beginning", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails([1, 400], [2, 40], [3, 20], [4, 1]));
        const run = recorder({ initialDays: 30 });

        const reached = await syncFolder(folder, "INBOX", {}, run.options);

        expect(folder.called("uidsSince")).toEqual([["uidsSince", daysAgo(30)]]);
        expect(folder.called("uidsAfter")).toEqual([]);
        expect(run.storedUids()).toEqual([3, 4]);
        expect(reached).toEqual({ uidValidity: UID_VALIDITY, lastUid: 4 });
    });

    it("starts with the next mail when initialDays is 0, and stores nothing", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails(1, 2, 3), 10);
        const run = recorder({ initialDays: 0 });

        const reached = await syncFolder(folder, "INBOX", {}, run.options);

        expect(reached).toEqual({ uidValidity: UID_VALIDITY, lastUid: 9 });
        // Nothing stored, nothing reported along the way: the watcher writes the returned state.
        expect(run.reported).toEqual([]);
        expect(run.stored).toEqual([]);
        expect(folder.called("uidsSince")).toEqual([]);
        expect(folder.called("uidsAfter")).toEqual([]);
        expect(folder.called("source")).toEqual([]);

        folder.deliver(await mail(10));
        const next = recorder({ initialDays: 0 });
        await syncFolder(folder, "INBOX", reached, next.options);

        expect(next.storedUids()).toEqual([10]);
    });

    it("reads the first mail of a folder that was empty when initialDays is 0", async () => {
        const folder = new FakeFolder(UID_VALIDITY, []);
        const reached = await syncFolder(folder, "INBOX", {}, recorder({ initialDays: 0 }).options);

        expect(reached).toEqual({ uidValidity: UID_VALIDITY, lastUid: 0 });

        folder.deliver(await mail(1));
        const next = recorder({ initialDays: 0 });
        await syncFolder(folder, "INBOX", reached, next.options);

        expect(next.storedUids()).toEqual([1]);
    });

    it("leaves the older history unread next time when nothing arrived within initialDays", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails([1, 400], [2, 100]));
        const first = recorder({ initialDays: 30 });
        const reached = await syncFolder(folder, "INBOX", {}, first.options);

        expect(first.stored).toEqual([]);

        folder.deliver(await mail(3, daysAgo(0)));
        const next = recorder({ initialDays: 30 });
        await syncFolder(folder, "INBOX", reached, next.options);

        expect(next.storedUids()).toEqual([3]);
    });

    it("is a first read again after it stopped before its first mail", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails([1, 400], [2, 1]));
        const first = recorder({ fail: new Map([[2, new StoreError("herp is down")]]) });

        await expect(syncFolder(folder, "INBOX", {}, first.options)).rejects.toBeInstanceOf(StoreError);

        // Where the failed read stopped is all the caller keeps.
        const kept = first.reported.at(-1) ?? {};
        const next = recorder();
        await syncFolder(folder, "INBOX", kept, next.options);

        expect(next.storedUids()).toEqual([2]);
    });

    it("reads a renumbered folder (a new UIDVALIDITY) afresh, back initialDays", async () => {
        const folder = new FakeFolder("1800000000", await mails([1, 100], [2, 5], [3, 1]));
        const run = recorder({ initialDays: 30 });

        const reached = await syncFolder(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 900 }, run.options);

        expect(folder.called("uidsSince")).toEqual([["uidsSince", daysAgo(30)]]);
        expect(folder.called("uidsAfter")).toEqual([]);
        expect(run.stored.map(({ uid, uidValidity }) => [uid, uidValidity])).toEqual([[2, "1800000000"], [3, "1800000000"]]);
        expect(run.reported.every((state) => state.uidValidity === "1800000000")).toBe(true);
        expect(reached).toEqual({ uidValidity: "1800000000", lastUid: 3 });
    });

    it("treats a state without a last UID as a first read", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails([1, 100], [2, 1]));
        const run = recorder({ initialDays: 30 });

        await syncFolder(folder, "INBOX", { uidValidity: UID_VALIDITY }, run.options);

        expect(folder.called("uidsSince")).toHaveLength(1);
        expect(folder.called("uidsAfter")).toEqual([]);
        expect(run.storedUids()).toEqual([2]);
    });
});

describe("syncFolder — a continuing read", () => {

    it("asks for the UIDs above the last one stored and reads them oldest first", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails([1, 400], [2, 300], 3, 4, 5));
        folder.descending = true;
        const run = recorder();

        const reached = await syncFolder(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 2 }, run.options);

        expect(folder.called("uidsAfter")).toEqual([["uidsAfter", 2]]);
        expect(folder.called("uidsSince")).toEqual([]);
        expect(run.storedUids()).toEqual([3, 4, 5]);
        expect(reached).toEqual({ uidValidity: UID_VALIDITY, lastUid: 5 });
    });

    it("drops the newest mail `n:*` answers with when nothing is newer, also after the newest was deleted", async () => {
        for (const lastUid of [5, 8]) {
            const folder = new FakeFolder(UID_VALIDITY, await mails(1, 2, 3, 4, 5), 9);
            const run = recorder();
            const state = { uidValidity: UID_VALIDITY, lastUid };

            const reached = await syncFolder(folder, "INBOX", state, run.options);

            expect(folder.called("uidsAfter")).toEqual([["uidsAfter", lastUid]]);
            expect(folder.called("source")).toEqual([]);
            expect(run.stored).toEqual([]);
            expect(run.reported).toEqual([]);
            expect(reached).toEqual(state);
        }
    });
});

describe("syncFolder — progress", () => {

    it("reports where it stopped after every mail and returns the last UID", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails(1, 2, 3, 4));
        const run = recorder();

        const reached = await syncFolder(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 1 }, run.options);

        expect(run.log).toEqual(["store 2", "progress 2", "store 3", "progress 3", "store 4", "progress 4"]);
        expect(run.reported).toEqual([2, 3, 4].map((lastUid) => ({ uidValidity: UID_VALIDITY, lastUid })));
        expect(reached).toEqual({ uidValidity: UID_VALIDITY, lastUid: 4 });
    });

    it("hands store each mail's own source with the folder's UIDVALIDITY", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails(1, 2, 3));
        const run = recorder();

        await syncFolder(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 1 }, run.options);

        expect(run.stored).toEqual([
            { uid: 2, uidValidity: UID_VALIDITY, subject: "Mail 2" },
            { uid: 3, uidValidity: UID_VALIDITY, subject: "Mail 3" },
        ]);
    });
});

describe("syncFolder — failures", () => {

    it("passes over a mail that cannot be read, says so once, and reads on", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails(1, 2, 3, 4));
        const broken = new Error("Unexpected end of MIME structure");
        const run = recorder({ fail: new Map([[3, broken]]) });

        const reached = await syncFolder(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 1 }, run.options);

        expect(run.unreadable).toEqual([[3, broken]]);
        expect(run.storedUids()).toEqual([2, 4]);
        expect(run.reported.map((state) => state.lastUid)).toEqual([2, 3, 4]);
        expect(reached).toEqual({ uidValidity: UID_VALIDITY, lastUid: 4 });

        const next = recorder({ fail: new Map([[3, broken]]) });
        await syncFolder(folder, "INBOX", reached, next.options);

        expect(next.unreadable).toEqual([]);
    });

    it("stops before a mail whose storing failed, rethrows the StoreError and comes back to it", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails(1, 2, 3, 4));
        const down = new StoreError("Storing mail 3 of \"INBOX\" failed: herp is down");
        const run = recorder({ fail: new Map([[3, down]]) });

        await expect(syncFolder(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 1 }, run.options)).rejects.toBe(down);

        expect(run.storedUids()).toEqual([2]);
        expect(run.reported).toEqual([{ uidValidity: UID_VALIDITY, lastUid: 2 }]);
        expect(run.unreadable).toEqual([]);
        expect(folder.called("source")).toEqual([["source", 2], ["source", 3]]);

        const next = recorder();
        await syncFolder(folder, "INBOX", run.reported.at(-1) ?? {}, next.options);

        expect(next.storedUids()).toEqual([3, 4]);
    });

    it("passes over a mail that vanished before it was read", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails(1, 2, 3, 4));
        folder.vanished.add(3);
        const run = recorder();

        const reached = await syncFolder(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 1 }, run.options);

        expect(run.storedUids()).toEqual([2, 4]);
        expect(run.unreadable).toEqual([]);
        expect(run.reported.map((state) => state.lastUid)).toEqual([2, 3, 4]);
        expect(reached).toEqual({ uidValidity: UID_VALIDITY, lastUid: 4 });
    });
});

describe("syncFolder — the folder", () => {

    it("opens the folder named and releases it once, after the work", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails(1, 2));

        await syncFolder(folder, "Sent", { uidValidity: UID_VALIDITY, lastUid: 1 }, recorder().options);

        expect(folder.calls[0]).toEqual(["open", "Sent"]);
        expect(folder.calls.at(-1)).toEqual(["release"]);
        expect(folder.released).toBe(1);
    });

    const failures: Array<{ name: string; state: IFolderState; prepare(folder: FakeFolder): void; settings: Parameters<typeof recorder>[0] }> = [
        { name: "a StoreError", state: { uidValidity: UID_VALIDITY, lastUid: 1 }, prepare: () => undefined, settings: { fail: new Map([[2, new StoreError("herp is down")]]) } },
        { name: "a failed search", state: {}, prepare: (folder) => { folder.failing = "uidsSince"; }, settings: {} },
        { name: "a failed fetch", state: { uidValidity: UID_VALIDITY, lastUid: 1 }, prepare: (folder) => { folder.failing = "uidsAfter"; }, settings: {} },
        { name: "a failed download worth another try", state: { uidValidity: UID_VALIDITY, lastUid: 1 }, prepare: (folder) => { folder.failing = "source"; }, settings: { retryable: () => true } },
        { name: "a failed progress report", state: { uidValidity: UID_VALIDITY, lastUid: 1 }, prepare: () => undefined, settings: { failProgress: new Error("Saving the sync state failed") } },
    ];

    it.each(failures)("releases the folder also on $name", async ({ state, prepare, settings }) => {
        const folder = new FakeFolder(UID_VALIDITY, await mails([1, 1], [2, 1], [3, 1]));
        prepare(folder);

        await expect(syncFolder(folder, "INBOX", state, recorder(settings).options)).rejects.toThrow();

        expect(folder.released).toBe(1);
        expect(folder.calls.at(-1)).toEqual(["release"]);
    });
});

describe("syncFolder — a mail the server will not hand over", () => {

    it("passes over a mail whose download fails and is not worth another try, and reads the ones after it", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails([1, 1], [2, 1], [3, 1]));
        folder.failing = "source";
        const run = recorder({ retryable: () => false });

        const reached = await syncFolder(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 0 }, run.options);

        // The fake refuses every download here: each one is said once and passed over.
        expect(run.unreadable.map(([uid]) => uid)).toEqual([1, 2, 3]);
        expect(reached).toEqual({ uidValidity: UID_VALIDITY, lastUid: 3 });
    });

    it("stops before a mail whose download is worth another try, and comes back to it", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails([1, 1], [2, 1]));
        folder.failing = "source";
        const run = recorder({ retryable: () => true });

        await expect(syncFolder(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 0 }, run.options)).rejects.toBeInstanceOf(StoreError);

        expect(run.reported).toEqual([]);
        expect(run.unreadable).toEqual([]);
    });

    it("asks before passing over a mail that failed while being read", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails([1, 1], [2, 1]));
        const asked: number[] = [];
        const run = recorder({ fail: new Map([[1, new Error("Connection reset")]]), retryable: (uid) => { asked.push(uid); return true; } });

        await expect(syncFolder(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 0 }, run.options)).rejects.toBeInstanceOf(StoreError);

        expect(asked).toEqual([1]);
        expect(run.storedUids()).toEqual([]);
    });
});
