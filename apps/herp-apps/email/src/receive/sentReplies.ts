import type { Readable } from "node:stream";
import type { IFolderReader, IFolderState } from "./folderSync.js";
import { flagsOfMails } from "./folderSync.js";

/**
 * @file The reply lookup of the Sent folder. With an import rule other than
 * "all" a sent mail comes into herp only when it matches the rule or belongs
 * to a conversation herp has. A reply can be sent before its inbox mail comes
 * in: the user answers first and tags the mail later, or the first read of
 * the Sent folder runs before the first read of the inbox. The Sent cursor
 * has then passed the reply already. So when an inbox mail comes in, the
 * watcher remembers its Message-ID, and the next read of the Sent folder asks
 * the server for the mails that answer it (In-Reply-To or References). The
 * ones the cursor passed and herp does not have are read now; their
 * conversation is in herp now, so they come in.
 */

export interface IReplyLookupOptions {
    /** The mails herp has of these UIDs of the folder; only the keys count. */
    stored(uids: number[], uidValidity: string): Promise<ReadonlyMap<number, unknown>>;
    /** Stores one sent mail with its flags; a thrown error ends the lookup. */
    store(uid: number, source: Readable, uidValidity: string, flags: string[]): Promise<void>;
}

/** Reads the passed sent mails that answer these Message-IDs and that herp does not have; returns how many. */
export async function importReplies(reader: IFolderReader, folder: string, state: IFolderState, messageIds: string[], options: IReplyLookupOptions): Promise<number> {
    if (!reader.uidsAnswering || messageIds.length === 0 || state.uidValidity === undefined || state.lastUid === undefined) return 0;
    const lastUid = state.lastUid;
    const opened = await reader.open(folder);
    try {
        // Renumbered since the read: the next read starts the folder again and finds the replies itself.
        if (opened.uidValidity !== state.uidValidity) return 0;
        const found = new Set<number>();
        for (const messageId of messageIds) {
            // A mail above the cursor is the next read's: it finds its conversation then.
            for (const uid of await reader.uidsAnswering(messageId)) if (uid <= lastUid) found.add(uid);
        }
        if (found.size === 0) return 0;
        // Oldest first: a reply to our own reply finds its parent in herp.
        const uids = [...found].sort((first, second) => first - second);
        const known = await options.stored(uids, opened.uidValidity);
        const missing = uids.filter((uid) => !known.has(uid));
        const flags = new Map((await flagsOfMails(reader, missing)).map((mail) => [mail.uid, mail.flags]));
        let imported = 0;
        for (const uid of missing) {
            const source = await reader.source(uid);
            if (!source) continue;
            await options.store(uid, source, opened.uidValidity, flags.get(uid) ?? []);
            imported++;
        }
        return imported;
    } finally {
        opened.release();
    }
}
