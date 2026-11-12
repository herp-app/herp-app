import type { Readable } from "node:stream";
import type { FetchMessageObject, ImapFlow } from "imapflow";

/**
 * @file Reads the new mails of one folder: the UIDs above the last one stored,
 * oldest first, each handed on as its source. A folder seen for the first
 * time — or renumbered by the server (a new UIDVALIDITY) — is read back a
 * number of days, not to its beginning: years of history are an import, not
 * a sync. Where it stopped is reported after every mail, so a crash costs at
 * most the mail in hand, and that one is stored only once anyway. A first read
 * that got through its window counts the history below it as read.
 *
 * The flags of the new mails are read before their sources: a mail the
 * mailbox's import rule leaves out (`admit`) is passed over without being
 * downloaded, and the flags of the others go along to `store`. The imapflow
 * reader also tells the folder's highest MODSEQ (CONDSTORE) and reads the
 * flags of mails that changed since one — what the keyword pass needs — and
 * finds the mails that answer a Message-ID (what the reply lookup of the Sent
 * folder needs, see sentReplies).
 */

/** Where reading a folder stopped. */
export interface IFolderState {
    uidValidity?: string;
    lastUid?: number;
}

/** One mail's flags; `date` is the day the server received it (INTERNALDATE), when it was asked for. */
export interface IMailFlags {
    uid: number;
    flags: string[];
    date?: Date;
}

/** A folder selected for the work. */
export interface IOpenedFolder {
    uidValidity: string;
    uidNext: number;
    /** The folder's highest MODSEQ, only when the server has CONDSTORE and keeps one for this folder. */
    highestModseq?: string;
    release(): void;
}

/** The IMAP commands a folder sync needs (imapflow in the app, a fake in the specs). */
export interface IFolderReader {
    /** Selects a folder for the work and tells its UIDVALIDITY and next UID. */
    open(folder: string): Promise<IOpenedFolder>;
    /** UIDs above `lastUid`, ascending. */
    uidsAfter(lastUid: number): Promise<number[]>;
    /** UIDs of mails that arrived on or after `since`, ascending. */
    uidsSince(since: Date): Promise<number[]>;
    /** A mail's source; undefined when it is gone. */
    source(uid: number): Promise<Readable | undefined>;
    /** The UID of the mail with this Message-ID in the open folder — after the server renumbered it. */
    uidOfMessageId(messageId: string): Promise<number | undefined>;
    /**
     * The flags and dates of these mails; a mail that is gone is missing in the answer. Optional: a
     * reader that only downloads (the attachments') needs none, and a sync over it sees no flags.
     */
    flagsOf?(uids: number[]): Promise<IMailFlags[]>;
    /**
     * The flags and dates of the mails whose flags changed after `modseq` (CHANGEDSINCE). Only for a
     * folder opened with a highest MODSEQ; the imapflow reader refuses it otherwise.
     */
    changedSince?(modseq: string): Promise<IMailFlags[]>;
    /** UIDs of the mails in the open folder that answer this Message-ID: by In-Reply-To or in their References. */
    uidsAnswering?(messageId: string): Promise<number[]>;
}

export interface IFolderSyncOptions {
    /** How far back a first read goes; 0 starts with the next mail. */
    initialDays: number;
    /** Stores one mail with its flags; a thrown StoreError stops the sync before this UID. */
    store(uid: number, source: Readable, uidValidity: string, flags: string[]): Promise<void>;
    /** Whether a mail with these flags is read at all; one that is not is passed over without a download. */
    admit?: (uid: number, flags: string[]) => boolean;
    /** Where reading stopped, after every stored mail. */
    progress(state: IFolderState): Promise<void>;
    /** A mail that cannot be read is passed over, said once, and does not stop the sync. */
    unreadable(uid: number, error: unknown, uidValidity: string): void;
    /**
     * Whether a mail that could not be fetched or read is tried again on a later run (the sync then
     * stops before it) rather than passed over now — a dropped connection, a passing server error.
     */
    retryable?: (uid: number, error: unknown) => boolean;
    now?: () => Date;
}

/** An error of the herp side — the mail was read, storing it failed: stop and come back to it. */
export class StoreError extends Error {}

/** Reads a folder's new mails; returns where it stopped. */
export async function syncFolder(reader: IFolderReader, folder: string, state: IFolderState, options: IFolderSyncOptions): Promise<IFolderState> {
    const opened = await reader.open(folder);
    try {
        const fresh = state.uidValidity !== opened.uidValidity || state.lastUid === undefined;
        // Where the folder stood when it was opened: a first read leaves what lies below its window as history.
        const historyEnd = Math.max(0, opened.uidNext - 1);
        let from: number;
        let uids: number[];
        if (!fresh) {
            from = state.lastUid ?? 0;
            uids = await reader.uidsAfter(from);
        } else if (options.initialDays > 0) {
            from = 0;
            const since = new Date((options.now?.() ?? new Date()).getTime() - options.initialDays * 24 * 60 * 60_000);
            uids = await reader.uidsSince(since);
        } else {
            // Start with the next mail: everything below uidNext is history.
            from = historyEnd;
            uids = [];
        }
        // `n:*` always answers with the newest mail, even when nothing is newer.
        uids = uids.filter((uid) => uid > from).sort((first, second) => first - second);
        const flags = await flagsByUid(reader, uids);

        // A first read reports nothing before its first stored mail: stopped there, the next run
        // is a first read again — never a read from UID 1 through the whole history.
        let lastUid = fresh ? undefined : from;
        for (const uid of uids) {
            const mailFlags = flags.get(uid) ?? [];
            if (options.admit && !options.admit(uid, mailFlags)) {
                // Left out by the rule: not downloaded, but read past like any other.
                lastUid = uid;
                await options.progress({ uidValidity: opened.uidValidity, lastUid });
                continue;
            }
            let source: Readable | undefined;
            try {
                source = await reader.source(uid);
            } catch (e) {
                // A server that refuses this one mail for good (a corrupt item) must not block every mail
                // after it: once it is not worth another try, it is passed over.
                if (options.retryable?.(uid, e)) throw new StoreError(`Fetching mail ${uid} of "${folder}" failed: ${e instanceof Error ? e.message : String(e)}`);
                options.unreadable(uid, e, opened.uidValidity);
            }
            if (source) {
                try {
                    await options.store(uid, source, opened.uidValidity, mailFlags);
                } catch (e) {
                    // Unread or half read: the connection must not wait for it.
                    source.destroy();
                    if (e instanceof StoreError) throw e;
                    if (options.retryable?.(uid, e)) throw new StoreError(`Reading mail ${uid} of "${folder}" failed: ${e instanceof Error ? e.message : String(e)}`);
                    options.unreadable(uid, e, opened.uidValidity);
                }
            }
            lastUid = uid;
            await options.progress({ uidValidity: opened.uidValidity, lastUid });
        }
        return { uidValidity: opened.uidValidity, lastUid: Math.max(lastUid ?? from, fresh ? historyEnd : 0) };
    } finally {
        opened.release();
    }
}

/** Flags are read in slices: one FETCH names its UIDs, and a long list makes a long command line. */
const FLAGS_PER_FETCH = 500;

/** The flags and dates of some mails, asked in slices — none from a reader without flags. */
export async function flagsOfMails(reader: IFolderReader, uids: number[]): Promise<IMailFlags[]> {
    const found: IMailFlags[] = [];
    if (!reader.flagsOf || uids.length === 0) return found;
    for (let start = 0; start < uids.length; start += FLAGS_PER_FETCH) {
        found.push(...await reader.flagsOf(uids.slice(start, start + FLAGS_PER_FETCH)));
    }
    return found;
}

/** The flags of some mails by UID. */
async function flagsByUid(reader: IFolderReader, uids: number[]): Promise<Map<number, string[]>> {
    return new Map((await flagsOfMails(reader, uids)).map((mail) => [mail.uid, mail.flags]));
}

/** UIDs as an IMAP set with runs joined (`1:5,7,9:12`): imapflow would list every single one. */
export function uidSet(uids: number[]): string {
    const sorted = [...new Set(uids)].sort((first, second) => first - second);
    const parts: string[] = [];
    let index = 0;
    while (index < sorted.length) {
        const start = sorted[index] ?? 0;
        let end = start;
        while (sorted[index + 1] === end + 1) {
            end++;
            index++;
        }
        parts.push(start === end ? String(start) : `${start}:${end}`);
        index++;
    }
    return parts.join(",");
}

/**
 * The UIDs of a set written by uidSet, ascending. A broken part is left out, and the reading stops
 * after `max` UIDs: the value is stored, and a hand-edited one must not cost much.
 */
export function parseUidSet(value: string | undefined, max: number): number[] {
    const found = new Set<number>();
    for (const part of (value ?? "").split(",")) {
        const match = /^\s*(\d+)(?::(\d+))?\s*$/.exec(part);
        if (!match) continue;
        const start = Number(match[1]);
        const end = match[2] === undefined ? start : Number(match[2]);
        for (let uid = Math.min(start, end); uid <= Math.max(start, end) && found.size < max; uid++) {
            if (uid > 0) found.add(uid);
        }
        if (found.size >= max) break;
    }
    return [...found].sort((first, second) => first - second);
}

/** A fetched mail's flags and date in the reader's shape. */
function mailFlagsOf(message: FetchMessageObject): IMailFlags {
    const date = message.internalDate === undefined ? undefined : new Date(message.internalDate);
    return {
        uid: message.uid,
        flags: [...message.flags ?? []],
        ...(date && !Number.isNaN(date.getTime()) ? { date } : {}),
    };
}

/** The selected folder's highest MODSEQ when it can answer CHANGEDSINCE: CONDSTORE is on and the folder keeps MODSEQs. */
function highestModseqOf(client: ImapFlow): bigint | undefined {
    const mailbox = client.mailbox;
    if (!mailbox || !client.enabled.has("CONDSTORE") || mailbox.noModseq) return undefined;
    return mailbox.highestModseq;
}

/** A folder reader over an imapflow connection. */
export function imapFolderReader(client: ImapFlow): IFolderReader {
    return {
        async open(folder) {
            const lock = await client.getMailboxLock(folder);
            const mailbox = client.mailbox;
            if (!mailbox) {
                lock.release();
                throw new Error(`The folder "${folder}" could not be opened`);
            }
            // imapflow drops CHANGEDSINCE without a word when the server cannot do it, and then answers
            // with every mail: a MODSEQ is handed out only where it works.
            const highestModseq = highestModseqOf(client);
            return {
                uidValidity: mailbox.uidValidity.toString(),
                uidNext: mailbox.uidNext,
                ...(highestModseq !== undefined ? { highestModseq: highestModseq.toString() } : {}),
                release: () => lock.release(),
            };
        },
        async uidsAfter(lastUid) {
            // Collected first: no other command may run while a FETCH streams.
            const uids: number[] = [];
            for await (const message of client.fetch(`${lastUid + 1}:*`, { uid: true }, { uid: true })) uids.push(message.uid);
            return uids;
        },
        async uidsSince(since) {
            const found = await client.search({ since }, { uid: true });
            return Array.isArray(found) ? found : [];
        },
        async source(uid) {
            const download = await client.download(String(uid), undefined, { uid: true });
            return download.content;
        },
        async uidOfMessageId(messageId) {
            const found = await client.search({ header: { "message-id": messageId } }, { uid: true });
            // Two mails under one Message-ID (a sender reusing ids, or forging one): which is meant is
            // unknown, so neither is taken — a wrong attachment is worse than none.
            return Array.isArray(found) && found.length === 1 ? found[0] : undefined;
        },
        async flagsOf(uids) {
            if (uids.length === 0) return [];
            const messages = await client.fetchAll(uidSet(uids), { uid: true, flags: true, internalDate: true }, { uid: true });
            return messages.map(mailFlagsOf);
        },
        async uidsAnswering(messageId) {
            const found = await client.search({ or: [{ header: { "in-reply-to": messageId } }, { header: { references: messageId } }] }, { uid: true });
            return Array.isArray(found) ? [...found].sort((first, second) => first - second) : [];
        },
        async changedSince(modseq) {
            if (highestModseqOf(client) === undefined) throw new Error("The server cannot tell which mails changed (no CONDSTORE)");
            const messages = await client.fetchAll("1:*", { uid: true, flags: true, internalDate: true }, { uid: true, changedSince: BigInt(modseq) });
            return messages.map(mailFlagsOf);
        },
    };
}
