import type { Readable } from "node:stream";
import type { ImapFlow } from "imapflow";

/**
 * @file Reads the new mails of one folder: the UIDs above the last one stored,
 * oldest first, each handed on as its source. A folder seen for the first
 * time — or renumbered by the server (a new UIDVALIDITY) — is read back a
 * number of days, not to its beginning: years of history are an import, not
 * a sync. Where it stopped is reported after every mail, so a crash costs at
 * most the mail in hand, and that one is stored only once anyway. A first read
 * that got through its window counts the history below it as read.
 */

/** Where reading a folder stopped. */
export interface IFolderState {
    uidValidity?: string;
    lastUid?: number;
}

/** The IMAP commands a folder sync needs (imapflow in the app, a fake in the specs). */
export interface IFolderReader {
    /** Selects a folder for the work and tells its UIDVALIDITY and next UID. */
    open(folder: string): Promise<{ uidValidity: string; uidNext: number; release(): void }>;
    /** UIDs above `lastUid`, ascending. */
    uidsAfter(lastUid: number): Promise<number[]>;
    /** UIDs of mails that arrived on or after `since`, ascending. */
    uidsSince(since: Date): Promise<number[]>;
    /** A mail's source; undefined when it is gone. */
    source(uid: number): Promise<Readable | undefined>;
    /** The UID of the mail with this Message-ID in the open folder — after the server renumbered it. */
    uidOfMessageId(messageId: string): Promise<number | undefined>;
}

export interface IFolderSyncOptions {
    /** How far back a first read goes; 0 starts with the next mail. */
    initialDays: number;
    /** Stores one mail; a thrown StoreError stops the sync before this UID. */
    store(uid: number, source: Readable, uidValidity: string): Promise<void>;
    /** Where reading stopped, after every stored mail. */
    progress(state: IFolderState): Promise<void>;
    /** A mail that cannot be read is passed over, said once, and does not stop the sync. */
    unreadable(uid: number, error: unknown): void;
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

        // A first read reports nothing before its first stored mail: stopped there, the next run
        // is a first read again — never a read from UID 1 through the whole history.
        let lastUid = fresh ? undefined : from;
        for (const uid of uids) {
            let source: Readable | undefined;
            try {
                source = await reader.source(uid);
            } catch (e) {
                // A server that refuses this one mail for good (a corrupt item) must not block every mail
                // after it: once it is not worth another try, it is passed over.
                if (options.retryable?.(uid, e)) throw new StoreError(`Fetching mail ${uid} of "${folder}" failed: ${e instanceof Error ? e.message : String(e)}`);
                options.unreadable(uid, e);
            }
            if (source) {
                try {
                    await options.store(uid, source, opened.uidValidity);
                } catch (e) {
                    // Unread or half read: the connection must not wait for it.
                    source.destroy();
                    if (e instanceof StoreError) throw e;
                    if (options.retryable?.(uid, e)) throw new StoreError(`Reading mail ${uid} of "${folder}" failed: ${e instanceof Error ? e.message : String(e)}`);
                    options.unreadable(uid, e);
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
            return { uidValidity: mailbox.uidValidity.toString(), uidNext: mailbox.uidNext, release: () => lock.release() };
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
    };
}
