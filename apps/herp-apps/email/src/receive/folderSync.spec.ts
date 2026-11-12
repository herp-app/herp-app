import { describe, expect, it } from "@jest/globals";
import { Readable } from "node:stream";
import MailComposer from "nodemailer/lib/mail-composer";
import type { IFolderReader, IFolderState, IFolderSyncOptions, IMailFlags } from "./folderSync.js";
import type { IKeywordPassOptions, IStoredTags } from "./keywordSync.js";
import type { IReplyLookupOptions } from "./sentReplies.js";
import { StoreError, parseUidSet, syncFolder, uidSet } from "./folderSync.js";
import { keywordPass } from "./keywordSync.js";
import { importReplies } from "./sentReplies.js";

/**
 * @file Specs of reading one folder's new mails against a recording fake
 * folder: a first read goes back a number of days (or starts with the next
 * mail) and leaves the older history alone, a continuing read takes the UIDs
 * above the last one and drops the newest mail `n:*` hands back anyway, a
 * renumbered folder is read afresh, where it stopped is reported after every
 * mail, an unreadable or vanished mail is passed over, a failing store stops
 * before its mail — and the folder is released whatever happens. The flags of
 * the new mails are read in one go before any download: a mail `admit` leaves
 * out is read past without a download, the others hand their flags to store.
 *
 * The keyword pass: without CONDSTORE (or without a MODSEQ) it reads the flags
 * of the mails in the import window up to the cursor, with CONDSTORE only the
 * mails changed since the saved MODSEQ (none when the MODSEQ did not move). A
 * mail herp has whose tags differ is retagged, an unchanged one is not; a
 * memory of the flags seen spares herp lookups of unchanged mails. A mail herp
 * does not have is read late when admitted, passed by the cursor and inside the
 * window — never above the cursor or older than the window. A changed rule
 * (`full`) reads the window despite a MODSEQ, a renumbered folder is left
 * alone, and the folder's highest MODSEQ comes back to be saved. The flags of
 * a large window are asked in slices. A mail stored without its tags is read
 * in every pass until its tags are in, and one read late without them keeps
 * the MODSEQ and stays out of the memory of seen flags.
 *
 * The reply lookup of the Sent folder: the mails that answer a Message-ID,
 * passed by the cursor and missing in herp, are read oldest first with their
 * flags; none above the cursor, none herp has, nothing in a renumbered folder.
 * A UID set written by uidSet reads back the same, broken parts left out.
 */

const DAY = 24 * 60 * 60_000;
const NOW = new Date("2026-10-28T12:00:00Z");
const UID_VALIDITY = "1700000000";

const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY);

interface IFakeMail {
    uid: number;
    date: Date;
    raw: Buffer;
    /** Its flags on the server. */
    flags: string[];
    /** The MODSEQ of its last flag change. */
    modseq: number;
}

type ReaderCall =
    | ["open", string]
    | ["uidsAfter", number]
    | ["uidsSince", Date]
    | ["source", number]
    | ["uidOfMessageId", string]
    | ["flagsOf", number[]]
    | ["changedSince", string]
    | ["uidsAnswering", string]
    | ["release"];

/** A raw mail as a server would hand it out, its subject naming its UID; `answers` names the UID of the mail it replies to. */
async function mail(uid: number, date: Date = daysAgo(1), answers?: number): Promise<IFakeMail> {
    const raw = await new MailComposer({
        from: "kunde@example.org",
        to: "verkauf@his-print.de",
        subject: `Mail ${uid}`,
        date,
        messageId: `<${uid}@example.org>`,
        text: `Hallo ${uid}`,
        ...(answers !== undefined ? { inReplyTo: `<${answers}@example.org>`, references: [`<${answers}@example.org>`] } : {}),
    }).compile().build();
    return { uid, date, raw, flags: [], modseq: 1 };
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
    /** The folder's highest MODSEQ when the server has CONDSTORE; undefined without. */
    highestModseq?: number;

    constructor(readonly uidValidity: string, readonly mails: IFakeMail[], uidNext?: number) {
        this.uidNext = uidNext ?? Math.max(0, ...mails.map((entry) => entry.uid)) + 1;
    }

    /** Lets a mail arrive. */
    deliver(...arrived: IFakeMail[]): void {
        this.mails.push(...arrived);
        this.uidNext = Math.max(this.uidNext, ...arrived.map((entry) => entry.uid + 1));
    }

    /** The server's CONDSTORE from now on, at this MODSEQ. */
    condstore(modseq = 100): this {
        this.highestModseq = modseq;
        return this;
    }

    /** Someone sets a mail's flags: they change, and so does its MODSEQ when the server keeps them. */
    flag(uid: number, ...flags: string[]): void {
        const found = this.mails.find((entry) => entry.uid === uid);
        if (!found) throw new Error(`No mail ${uid}`);
        found.flags = flags;
        if (this.highestModseq !== undefined) found.modseq = ++this.highestModseq;
    }

    async open(folder: string) {
        this.calls.push(["open", folder]);
        return {
            uidValidity: this.uidValidity,
            uidNext: this.uidNext,
            ...(this.highestModseq !== undefined ? { highestModseq: String(this.highestModseq) } : {}),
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

    async flagsOf(uids: number[]): Promise<IMailFlags[]> {
        this.calls.push(["flagsOf", uids]);
        return this.mails.filter((entry) => uids.includes(entry.uid)).map(({ uid, flags, date }) => ({ uid, flags: [...flags], date }));
    }

    async uidsAnswering(messageId: string): Promise<number[]> {
        this.calls.push(["uidsAnswering", messageId]);
        return this.mails.filter((entry) => {
            const head = entry.raw.toString("utf8").split(/\r?\n\r?\n/)[0] ?? "";
            return head.split(/\r?\n/).some((line) => /^(in-reply-to|references):/i.test(line) && line.includes(messageId));
        }).map((entry) => entry.uid).sort((a, b) => a - b);
    }

    async changedSince(modseq: string): Promise<IMailFlags[]> {
        this.calls.push(["changedSince", modseq]);
        if (this.highestModseq === undefined) throw new Error("No CONDSTORE");
        return this.mails.filter((entry) => entry.modseq > Number(modseq)).map(({ uid, flags, date }) => ({ uid, flags: [...flags], date }));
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

/**
 * Sync options that record what they are told; `fail` makes storing a mail throw, `failProgress`
 * reporting, `admit` leaves mails out by their flags.
 */
function recorder(settings: { initialDays?: number; fail?: Map<number, Error>; failProgress?: Error; retryable?: (uid: number, error: unknown) => boolean; admit?: (uid: number, flags: string[]) => boolean } = {}) {
    const log: string[] = [];
    const stored: IStored[] = [];
    /** The flags store was handed, by UID. */
    const flags = new Map<number, string[]>();
    const reported: IFolderState[] = [];
    const unreadable: Array<[number, unknown]> = [];
    const options: IFolderSyncOptions = {
        initialDays: settings.initialDays ?? 30,
        now: () => NOW,
        async store(uid, source, uidValidity, mailFlags) {
            log.push(`store ${uid}`);
            flags.set(uid, mailFlags);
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
        ...(settings.admit ? { admit: settings.admit } : {}),
    };
    return { options, log, stored, reported, unreadable, flags, storedUids: () => stored.map((entry) => entry.uid) };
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

describe("syncFolder — flags and the import rule", () => {

    it("reads the flags of the new mails in one go before any download and hands each mail its own to store", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails(1, 2, 3));
        folder.flag(2, "\\Seen", "Rechnung");
        const run = recorder();

        await syncFolder(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 1 }, run.options);

        expect(folder.calls.slice(0, 3)).toEqual([["open", "INBOX"], ["uidsAfter", 1], ["flagsOf", [2, 3]]]);
        expect(run.flags).toEqual(new Map([[2, ["\\Seen", "Rechnung"]], [3, []]]));
    });

    it("passes a mail admit leaves out over without downloading it, and reads past it", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails(1, 2, 3, 4));
        folder.flag(3, "herp");
        const asked: Array<[number, string[]]> = [];
        const run = recorder({ admit: (uid, flags) => { asked.push([uid, flags]); return flags.includes("herp"); } });

        const reached = await syncFolder(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 1 }, run.options);

        expect(asked).toEqual([[2, []], [3, ["herp"]], [4, []]]);
        expect(folder.called("source")).toEqual([["source", 3]]);
        expect(run.storedUids()).toEqual([3]);
        expect(run.reported.map((state) => state.lastUid)).toEqual([2, 3, 4]);
        expect(reached).toEqual({ uidValidity: UID_VALIDITY, lastUid: 4 });
    });

    it("hands empty flags to store from a reader without flags", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails(1, 2));
        folder.flag(2, "herp");
        const bare: IFolderReader = {
            open: (path) => folder.open(path),
            uidsAfter: (lastUid) => folder.uidsAfter(lastUid),
            uidsSince: (since) => folder.uidsSince(since),
            source: (uid) => folder.source(uid),
            uidOfMessageId: (messageId) => folder.uidOfMessageId(messageId),
        };
        const run = recorder();

        await syncFolder(bare, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 1 }, run.options);

        expect(run.flags).toEqual(new Map([[2, []]]));
    });

    it("names UIDs to the server as a set with the runs joined", () => {
        expect(uidSet([9, 1, 2, 3, 5, 10, 11, 12, 3])).toBe("1:3,5,9:12");
        expect(uidSet([7])).toBe("7");
        expect(uidSet([])).toBe("");
    });

    it("reads a UID set back, leaves broken parts out and stops after the most it is asked for", () => {
        expect(parseUidSet("1:3,5,9:12", 100)).toEqual([1, 2, 3, 5, 9, 10, 11, 12]);
        expect(parseUidSet(uidSet([4, 2, 3, 8]), 100)).toEqual([2, 3, 4, 8]);
        expect(parseUidSet("3:1, 7 ,x,0,5:", 100)).toEqual([1, 2, 3, 7]);
        expect(parseUidSet(undefined, 100)).toEqual([]);
        expect(parseUidSet("1:4294967295", 3)).toEqual([1, 2, 3]);
    });

    it("asks for no flags when there is no new mail", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails(1, 2));

        await syncFolder(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 2 }, recorder().options);

        expect(folder.called("flagsOf")).toEqual([]);
    });
});

/** What a keyword pass did to herp: the mails it has (by UID), the tags it wrote and the mails it read late. */
function herpSide(known: Record<number, string[]> = {}, settings: { admit?: (uid: number, flags: string[]) => boolean; initialDays?: number } = {}) {
    const stored = new Map<number, IStoredTags>(Object.entries(known).map(([uid, tags]) => [Number(uid), { hid: `Content__email__mail.${uid}`, tags }]));
    const lookups: number[][] = [];
    const retagged: Array<[string, string[]]> = [];
    const imported: Array<{ uid: number; uidValidity: string; flags: string[]; subject?: string }> = [];
    const options: IKeywordPassOptions = {
        initialDays: settings.initialDays ?? 30,
        now: () => NOW,
        async stored(uids) {
            lookups.push(uids);
            return new Map([...stored].filter(([uid]) => uids.includes(uid)));
        },
        async retag(hid, tags) {
            retagged.push([hid, tags]);
        },
        lateImport: {
            admit: settings.admit ?? ((_uid, flags) => flags.includes("herp")),
            async store(uid, source, uidValidity, flags) {
                const raw = await bytesOf(source);
                imported.push({ uid, uidValidity, flags, subject: /^Subject: (.*)$/m.exec(raw.toString("utf8"))?.[1]?.trim() });
                return true;
            },
        },
    };
    return { options, lookups, retagged, imported };
}

describe("keywordPass — without CONDSTORE", () => {

    it("reads the flags of the mails in the window up to the cursor and retags a known mail whose tags differ", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails([1, 40], [2, 3], [3, 2], [4, 1], 5));
        folder.flag(2, "\\Seen", "Rechnung");
        folder.flag(3, "Angebot", "$Forwarded");
        const side = herpSide({ 2: [], 3: ["Angebot"], 4: ["Alt"] });

        const done = await keywordPass(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 4 }, side.options);

        expect(folder.called("uidsSince")).toEqual([["uidsSince", daysAgo(30)]]);
        expect(folder.called("flagsOf")).toEqual([["flagsOf", [2, 3, 4]]]);
        expect(folder.called("changedSince")).toEqual([]);
        expect(side.retagged).toEqual([["Content__email__mail.2", ["Rechnung"]], ["Content__email__mail.4", []]]);
        expect(done).toEqual({ retagged: 2, imported: 0 });
        expect(folder.released).toBe(1);
    });

    it("asks herp only about the mails whose flags changed since the last pass", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails(1, 2, 3));
        const side = herpSide({ 1: [], 2: [], 3: [] });
        const seen = new Map<number, string>();
        const state = { uidValidity: UID_VALIDITY, lastUid: 3 };

        await keywordPass(folder, "INBOX", state, { ...side.options, seen });
        await keywordPass(folder, "INBOX", state, { ...side.options, seen });
        // Read or not makes no difference for tags.
        folder.flag(1, "\\Seen");
        folder.flag(2, "Rechnung");
        await keywordPass(folder, "INBOX", state, { ...side.options, seen });

        expect(side.lookups).toEqual([[1, 2, 3], [2]]);
        expect(side.retagged).toEqual([["Content__email__mail.2", ["Rechnung"]]]);
    });

    it("reads a mail herp does not have late when it got the tag, and none above the cursor or left out by admit", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails(1, 2, 3, 4));
        folder.flag(2, "herp");
        folder.flag(3, "andere");
        folder.flag(4, "herp");
        const side = herpSide({ 1: [] });

        const done = await keywordPass(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 3 }, side.options);

        expect(side.imported).toEqual([{ uid: 2, uidValidity: UID_VALIDITY, flags: ["herp"], subject: "Mail 2" }]);
        expect(folder.called("source")).toEqual([["source", 2]]);
        expect(done.imported).toBe(1);
    });

    it("reads nothing late for the Sent folder, which has no late import", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails(1));
        folder.flag(1, "herp");
        const { lateImport: _ignored, ...options } = herpSide().options;

        await keywordPass(folder, "Sent", { uidValidity: UID_VALIDITY, lastUid: 1 }, options);

        expect(folder.called("source")).toEqual([]);
    });

    it("reads nothing outside the window and does nothing with an import window of 0 days", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails([1, 40], [2, 1]));
        folder.flag(1, "herp");
        const side = herpSide();

        await keywordPass(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 2 }, side.options);
        expect(side.imported).toEqual([]);
        expect(folder.called("flagsOf")).toEqual([["flagsOf", [2]]]);

        const none = herpSide({}, { initialDays: 0 });
        const done = await keywordPass(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 2 }, none.options);
        expect(none.lookups).toEqual([]);
        expect(done).toEqual({ retagged: 0, imported: 0 });
    });

    it("asks the flags of a large window in slices, so no command line gets too long", async () => {
        // Every other UID: a busy inbox with gaps, which no run of the set joins.
        const raw = Buffer.from("");
        const window = Array.from({ length: 1_200 }, (_, index): IFakeMail => ({ uid: index * 2 + 1, date: daysAgo(1), raw, flags: [], modseq: 1 }));
        const folder = new FakeFolder(UID_VALIDITY, window);
        const side = herpSide();

        await keywordPass(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 2_399 }, { ...side.options, lateImport: undefined });

        expect(folder.called("flagsOf").map(([, uids]) => uids.length)).toEqual([500, 500, 200]);
        expect(side.lookups.flat()).toHaveLength(1_200);
    });

    it("leaves a renumbered folder alone, and a folder never read", async () => {
        const folder = new FakeFolder("1800000000", await mails(1));
        const side = herpSide();

        expect(await keywordPass(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 1 }, side.options)).toEqual({ retagged: 0, imported: 0 });
        expect(folder.called("flagsOf")).toEqual([]);
        expect(folder.released).toBe(1);

        await keywordPass(folder, "INBOX", {}, side.options);
        expect(folder.called("open")).toHaveLength(1);
    });
});

describe("keywordPass — with CONDSTORE", () => {

    it("asks only for the mails changed since the saved MODSEQ and hands the new highest one back", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails([1, 3], [2, 2], [3, 1])).condstore(100);
        folder.flag(2, "Rechnung");
        const side = herpSide({ 1: [], 2: [], 3: [] });

        const done = await keywordPass(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 3, modseq: "100" }, side.options);

        expect(folder.called("changedSince")).toEqual([["changedSince", "100"]]);
        expect(folder.called("uidsSince")).toEqual([]);
        expect(side.lookups).toEqual([[2]]);
        expect(side.retagged).toEqual([["Content__email__mail.2", ["Rechnung"]]]);
        expect(done).toEqual({ modseq: "101", retagged: 1, imported: 0 });
    });

    it("asks nothing when the MODSEQ did not move", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails(1)).condstore(100);
        const side = herpSide({ 1: [] });

        const done = await keywordPass(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 1, modseq: "100" }, side.options);

        expect(folder.called("changedSince")).toEqual([]);
        expect(side.lookups).toEqual([]);
        expect(done.modseq).toBe("100");
    });

    it("reads a newly tagged mail late inside the window, but not an old mail tagged now", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails([1, 40], [2, 2])).condstore(100);
        folder.flag(1, "herp");
        folder.flag(2, "herp");
        const side = herpSide();

        await keywordPass(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 2, modseq: "100" }, side.options);

        expect(side.imported.map((mail) => mail.uid)).toEqual([2]);
    });

    it("reads the window when no MODSEQ is saved yet, or when the rule changed (`full`)", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails(1, 2)).condstore(100);
        const side = herpSide({ 1: [], 2: [] });

        const first = await keywordPass(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 2 }, side.options);
        const full = await keywordPass(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 2, modseq: "100" }, { ...side.options, full: true });

        expect(folder.called("changedSince")).toEqual([]);
        expect(folder.called("flagsOf")).toEqual([["flagsOf", [1, 2]], ["flagsOf", [1, 2]]]);
        expect(first.modseq).toBe("100");
        expect(full.modseq).toBe("100");
    });

    it("reads the mails stored without their tags whatever the MODSEQ says, and drops each one once its tags are in", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails(1, 2, 3));
        folder.flag(1, "Rechnung");
        // Nothing changed since the saved MODSEQ.
        folder.condstore(100);
        // Mail 3 is in the memory but gone from the server.
        const side = herpSide({ 1: [], 2: [] });
        const untagged = new Set([1, 3]);
        let found = false;
        const tagsOf = (flags: string[]) => Promise.resolve(found ? flags : undefined);

        const failed = await keywordPass(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 3, modseq: "100" }, { ...side.options, untagged, tagsOf });
        expect(folder.called("changedSince")).toEqual([]);
        expect(side.retagged).toEqual([]);
        expect(failed.modseq).toBe("100");
        expect([...untagged]).toEqual([1]);

        found = true;
        await keywordPass(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 3, modseq: "100" }, { ...side.options, untagged, tagsOf });
        expect(side.retagged).toEqual([["Content__email__mail.1", ["Rechnung"]]]);
        expect([...untagged]).toEqual([]);
    });

    it("keeps the MODSEQ and does not note as seen a mail read late without its tags", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails(1, 2)).condstore(100);
        folder.flag(2, "herp");
        const side = herpSide();
        const seen = new Map<number, string>();
        const lateImport = { admit: (_uid: number, flags: string[]) => flags.includes("herp"), store: async () => false };

        const done = await keywordPass(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 2, modseq: "100" }, { ...side.options, seen, lateImport });
        expect(done).toEqual({ modseq: "100", retagged: 0, imported: 1 });

        // Without CONDSTORE (a window pass) the mail is not in the memory of seen flags either.
        const plain = new FakeFolder(UID_VALIDITY, await mails(1, 2));
        plain.flag(2, "herp");
        await keywordPass(plain, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 2 }, { ...side.options, seen, lateImport });
        expect(seen.has(2)).toBe(false);
        expect(seen.has(1)).toBe(true);
    });

    it("hands no MODSEQ back from a failing pass, and releases the folder", async () => {
        const folder = new FakeFolder(UID_VALIDITY, await mails(1)).condstore(100);
        folder.flag(1, "Rechnung");
        const side = herpSide({ 1: [] });

        await expect(keywordPass(folder, "INBOX", { uidValidity: UID_VALIDITY, lastUid: 1, modseq: "100" }, { ...side.options, retag: async () => { throw new Error("herp is down"); } })).rejects.toThrow("herp is down");

        expect(folder.released).toBe(1);
    });
});

/** What a reply lookup did to herp: the mails it has (by UID) and the ones it stored. */
function replySide(known: number[] = []) {
    const stored: Array<{ uid: number; uidValidity: string; flags: string[]; subject?: string }> = [];
    const lookups: number[][] = [];
    const options: IReplyLookupOptions = {
        async stored(uids) {
            lookups.push(uids);
            return new Map(known.filter((uid) => uids.includes(uid)).map((uid) => [uid, true]));
        },
        async store(uid, source, uidValidity, flags) {
            const raw = await bytesOf(source);
            stored.push({ uid, uidValidity, flags, subject: /^Subject: (.*)$/m.exec(raw.toString("utf8"))?.[1]?.trim() });
        },
    };
    return { options, stored, lookups };
}

describe("importReplies", () => {

    it("reads the passed replies herp does not have, oldest first and with their flags — none above the cursor", async () => {
        // 1, 3 and 5 answer mail 100 of the inbox, 4 answers mail 200; 5 lies above the cursor, herp has 1.
        const folder = new FakeFolder(UID_VALIDITY, [await mail(3, daysAgo(1), 100), await mail(1, daysAgo(2), 100), await mail(2), await mail(5, daysAgo(1), 100), await mail(4, daysAgo(1), 200)]);
        folder.flag(3, "Angebot");
        const side = replySide([1]);

        const done = await importReplies(folder, "Sent", { uidValidity: UID_VALIDITY, lastUid: 4 }, ["<100@example.org>", "<200@example.org>"], side.options);

        expect(folder.called("uidsAnswering")).toEqual([["uidsAnswering", "<100@example.org>"], ["uidsAnswering", "<200@example.org>"]]);
        expect(side.lookups).toEqual([[1, 3, 4]]);
        expect(side.stored).toEqual([
            { uid: 3, uidValidity: UID_VALIDITY, flags: ["Angebot"], subject: "Mail 3" },
            { uid: 4, uidValidity: UID_VALIDITY, flags: [], subject: "Mail 4" },
        ]);
        expect(done).toBe(2);
        expect(folder.released).toBe(1);
    });

    it("does nothing in a renumbered folder, a folder never read, without Message-IDs or without a reader that can search", async () => {
        const folder = new FakeFolder("1800000000", [await mail(1, daysAgo(1), 100)]);
        const side = replySide();

        expect(await importReplies(folder, "Sent", { uidValidity: UID_VALIDITY, lastUid: 1 }, ["<100@example.org>"], side.options)).toBe(0);
        expect(folder.called("uidsAnswering")).toEqual([]);
        expect(folder.released).toBe(1);

        expect(await importReplies(folder, "Sent", {}, ["<100@example.org>"], side.options)).toBe(0);
        expect(await importReplies(folder, "Sent", { uidValidity: "1800000000", lastUid: 1 }, [], side.options)).toBe(0);
        const bare: IFolderReader = {
            open: (path) => folder.open(path),
            uidsAfter: (lastUid) => folder.uidsAfter(lastUid),
            uidsSince: (since) => folder.uidsSince(since),
            source: (uid) => folder.source(uid),
            uidOfMessageId: (messageId) => folder.uidOfMessageId(messageId),
        };
        expect(await importReplies(bare, "Sent", { uidValidity: "1800000000", lastUid: 1 }, ["<100@example.org>"], side.options)).toBe(0);
        expect(folder.called("open")).toHaveLength(1);
        expect(side.stored).toEqual([]);
    });
});
