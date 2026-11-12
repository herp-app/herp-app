import type { Readable } from "node:stream";
import type { IFolderReader, IMailFlags } from "./folderSync.js";
import { flagsOfMails } from "./folderSync.js";
import { sameKeywords, userKeywords } from "./keywords.js";

/**
 * @file The keyword pass of one folder: after the folder was read, the tags
 * (IMAP keywords) of its mails on the server are brought into herp. A server
 * with CONDSTORE names the mails whose flags changed since the MODSEQ of the
 * last pass. Without it — or without a MODSEQ of the same UIDVALIDITY — the
 * flags of every mail inside the import window are read, and a memory of the
 * flags seen per UID keeps the herp lookups to the mails that changed. The
 * flags of the window are asked in slices, like a folder read asks them.
 *
 * A mail herp has whose tags differ gets the new ones (a normal update, so
 * workflows hear of it). The tags are term keys of a vocabulary (`tagsOf`,
 * see tagVocabulary); when they cannot be found the mail is left as it is,
 * and the MODSEQ of the last pass is kept, so the next pass looks at it again. A mail herp does not have was passed over by the
 * UID cursor; in the inbox it is read now when the caller's `lateImport`
 * admits it (it got the tag the import rule asks for) and it lies inside the
 * import window. A mail above the cursor is left to the next read. The
 * folder's highest MODSEQ is handed back to be saved only after the pass got
 * through, so a failed pass is done again from the same point.
 *
 * A mail herp stored without its tags because the vocabulary failed (on a
 * read, a late import or the reply lookup) is kept by the caller in
 * `untagged`: the pass reads the flags of these mails whatever the MODSEQ or
 * the memory of seen flags says, and drops each one once its tags are in. A
 * CONDSTORE server would not name such a mail again until its flags change.
 */

/** Where the folder stands for the pass. */
export interface IKeywordState {
    /** The UIDVALIDITY the folder was read with: on another one the pass does nothing. */
    uidValidity?: string;
    /** The highest UID the cursor passed; a mail above it is the next read's business. */
    lastUid?: number;
    /** The highest MODSEQ the last pass saw, for the same UIDVALIDITY. */
    modseq?: string;
}

/** A mail herp has, with the tags (term keys) it holds. */
export interface IStoredTags {
    hid: string;
    tags: string[];
}

/** Reading a mail herp does not have yet, because it now matches the import rule. */
export interface ILateImport {
    /** Whether a mail with these flags is read now. */
    admit(uid: number, flags: string[]): boolean;
    /**
     * Stores the mail; a thrown error ends the pass, and the next pass tries it again. False: it was
     * stored without its tags (the vocabulary failed), the caller noted it in `untagged`.
     */
    store(uid: number, source: Readable, uidValidity: string, flags: string[]): Promise<boolean>;
}

export interface IKeywordPassOptions {
    /** The import window in days: a mail herp does not have is read only when it is not older. */
    initialDays: number;
    /** Reads the window even with a MODSEQ — after the import rule changed. */
    full?: boolean;
    /**
     * The flags the window pass saw per UID (kept by the caller between passes): a mail whose flags
     * did not change since is not looked up in herp again. The pass keeps it up to date.
     */
    seen?: Map<number, string>;
    /**
     * Mails herp stored without their tags, by UID (kept by the caller): their flags are read in
     * every pass until their tags are in, then the pass drops them.
     */
    untagged?: Set<number>;
    /** The mails herp has of these UIDs of the folder, by UID. */
    stored(uids: number[], uidValidity: string): Promise<Map<number, IStoredTags>>;
    /** Writes the new tags of a mail herp has. */
    retag(hid: string, tags: string[]): Promise<void>;
    /**
     * The tags a mail with these flags has in herp (the term keys of its keywords); `held` are the
     * tags it holds now. Undefined when they cannot be found now. Left out, the user keywords themselves.
     */
    tagsOf?(flags: string[], held: string[]): Promise<string[] | undefined>;
    /**
     * Only for the inbox, and only when the rule can leave mails out: reads a mail herp does not have
     * when it matches now. `admit` keeps out the mails the caller already downloaded once.
     */
    lateImport?: ILateImport;
    now?: () => Date;
}

/** What a pass did; `modseq` is what to save for the next one. */
export interface IKeywordPassResult {
    modseq?: string;
    retagged: number;
    imported: number;
}

/** The flags that make a difference for tags, rule and junk: everything but the system flags. */
function signatureOf(flags: string[]): string {
    return flags.filter((flag) => !flag.startsWith("\\")).sort().join("\n");
}

/** Brings the tags of a folder's mails into herp; see the file comment. */
export async function keywordPass(reader: IFolderReader, folder: string, state: IKeywordState, options: IKeywordPassOptions): Promise<IKeywordPassResult> {
    const result: IKeywordPassResult = { retagged: 0, imported: 0 };
    if (!reader.flagsOf || state.uidValidity === undefined || state.lastUid === undefined) return result;
    const opened = await reader.open(folder);
    try {
        // Renumbered since the read: the next read starts the folder again, and the pass after it.
        if (opened.uidValidity !== state.uidValidity) return result;
        const since = (options.now?.() ?? new Date()).getTime() - options.initialDays * 24 * 60 * 60_000;
        const lastUid = state.lastUid;

        let reported: IMailFlags[];
        let windowed: boolean;
        if (!options.full && state.modseq !== undefined && opened.highestModseq !== undefined && reader.changedSince) {
            // The same MODSEQ: nothing in the folder changed, no need to ask.
            reported = opened.highestModseq === state.modseq ? [] : await reader.changedSince(state.modseq);
            windowed = false;
        } else if (options.initialDays > 0) {
            const uids = (await reader.uidsSince(new Date(since))).filter((uid) => uid <= lastUid);
            // In slices: a busy inbox with gaps makes a set too long for one command line.
            reported = await flagsOfMails(reader, uids);
            windowed = true;
        } else {
            reported = [];
            windowed = true;
        }

        const untagged = options.untagged;
        if (untagged && untagged.size > 0) {
            // Stored without their tags: read whatever the MODSEQ says. One gone from the server is dropped.
            const named = new Set(reported.map((mail) => mail.uid));
            const missing = [...untagged].filter((uid) => !named.has(uid)).sort((first, second) => first - second);
            const found = missing.length > 0 ? await flagsOfMails(reader, missing) : [];
            const present = new Set(found.map((mail) => mail.uid));
            for (const uid of missing) if (!present.has(uid)) untagged.delete(uid);
            reported = [...reported, ...found];
        }

        const seen = windowed ? options.seen : undefined;
        if (seen) {
            // A mail that left the window (or the folder) is forgotten.
            const present = new Set(reported.map((mail) => mail.uid));
            for (const uid of [...seen.keys()]) if (!present.has(uid)) seen.delete(uid);
        }
        const changed = reported
            .filter((mail) => untagged?.has(mail.uid) === true || seen?.get(mail.uid) !== signatureOf(mail.flags))
            .sort((first, second) => first.uid - second.uid);
        const stored = changed.length > 0 ? await options.stored(changed.map((mail) => mail.uid), opened.uidValidity) : new Map<number, IStoredTags>();
        const tagsOf = options.tagsOf ?? ((flags: string[]) => Promise.resolve(userKeywords(flags)));
        // A mail whose tags could not be found: not noted as seen, and the MODSEQ is not moved on.
        let incomplete = false;

        for (const mail of changed) {
            const known = stored.get(mail.uid);
            if (known) {
                const tags = await tagsOf(mail.flags, known.tags);
                if (tags === undefined) {
                    incomplete = true;
                    continue;
                }
                if (!sameKeywords(known.tags, tags)) {
                    await options.retag(known.hid, tags);
                    result.retagged++;
                }
                untagged?.delete(mail.uid);
            } else {
                // Not in herp (anymore): nothing to tag.
                untagged?.delete(mail.uid);
                if (options.lateImport && mail.uid <= lastUid && (windowed || (mail.date !== undefined && mail.date.getTime() >= since)) && options.lateImport.admit(mail.uid, mail.flags)) {
                    const source = await reader.source(mail.uid);
                    if (source) {
                        const tagged = await options.lateImport.store(mail.uid, source, opened.uidValidity, mail.flags);
                        result.imported++;
                        if (!tagged) {
                            incomplete = true;
                            continue;
                        }
                    }
                }
            }
            seen?.set(mail.uid, signatureOf(mail.flags));
        }
        result.modseq = incomplete ? state.modseq : opened.highestModseq;
        return result;
    } finally {
        opened.release();
    }
}
