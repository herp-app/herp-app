import type { Readable } from "node:stream";
import type { HerpMailSource, IMailbox } from "../mails/herpSource.js";
import type { ImapConnector, IImapSession } from "../imap/imapSession.js";
import type { AttachmentHandler, IAttachmentInfo, IParsedMail } from "../receive/parseMail.js";
import { PassThrough } from "node:stream";
import { pipeline } from "node:stream/promises";
import { runInTenant } from "herp-connect";
import { parseMail } from "../receive/parseMail.js";
import { imapPlace } from "../imap/imapKey.js";
import { MailGoneError } from "./mailGone.js";

/**
 * @file A mail's attachments, loaded from the mail server when somebody asks:
 * the list, one file as a stream, or the files a workflow picks — and the
 * whole mail read once more (its text, its html). herp keeps only the names
 * and the mail's own text; the mail stays where it is. A mail the server
 * renumbered is found again by its Message-ID. A mail the server no longer
 * has under its still valid UID fails with a MailGoneError, so herp can say
 * it is gone. A renumbered mail that cannot be found again fails with a
 * plain error, because herp cannot be sure it is gone.
 */

/** Where a stored mail lives on the server. */
interface ILocated {
    mail: string;
    tenant?: string;
    mailbox: IMailbox;
    folder: string;
    uidValidity?: string;
    uid?: number;
    messageId?: string;
}

/** An open folder of a session, released and logged out exactly once. */
interface IOpened {
    session: IImapSession;
    uid: number;
    close(): Promise<void>;
}

/** IMAP sessions a mailbox gives attachment reads at once: servers allow few logins per user (Dovecot
 *  10, Gmail 15), and the watcher and sendMail's Sent copy need theirs too. */
const SESSIONS_PER_MAILBOX = 2;

export class MailAttachments {

    /** Per mailbox: the reads holding a session, and the ones waiting for one. */
    private readonly _slots = new Map<string, { busy: number; waiting: Array<() => void> }>();

    constructor(private readonly _source: HerpMailSource, private readonly _connect: ImapConnector) {}

    /** The attachments of a mail, inline pictures included (they say so). */
    public async list(mail: string, tenant?: string): Promise<IAttachmentInfo[]> {
        return (await this.read(mail, tenant)).attachments;
    }

    /** The mail as it is on the server — text, html, attachment list; `onAttachment` decides on each attachment on the way. */
    public async read(mail: string, tenant?: string, onAttachment?: AttachmentHandler): Promise<IParsedMail> {
        const opened = await this._open(await this._locate(mail, tenant));
        try {
            const source = await this._sourceOf(opened);
            return await parseMail(source, onAttachment);
        } finally {
            await opened.close();
        }
    }

    /**
     * One attachment as a stream. The server connection stays open until the stream is read to
     * its end (or abandoned), then closes by itself.
     */
    public async open(mail: string, index: number, tenant?: string): Promise<{ info: IAttachmentInfo; content: Readable }> {
        const opened = await this._open(await this._locate(mail, tenant));
        try {
            const source = await this._sourceOf(opened);
            return await new Promise((resolve, reject) => {
                let found = false;
                parseMail(source, async (info, content) => {
                    if (info.index !== index) return "skip";
                    found = true;
                    const out = new PassThrough();
                    resolve({ info, content: out });
                    // Settles once the reader took everything — or gave up, which ends the reading too.
                    await pipeline(content, out);
                    return "stop";
                })
                    .then(() => { if (!found) reject(new Error(`The mail has no attachment ${index}`)); })
                    .catch((error: unknown) => { if (!found) reject(error); })
                    .finally(() => { void opened.close(); });
            });
        } catch (e) {
            await opened.close();
            throw e;
        }
    }

    /** The attachments `pick` wants, each handed to `take` while the mail is read once. */
    public async take<T>(mail: string, pick: (info: IAttachmentInfo) => boolean, take: (info: IAttachmentInfo, content: Readable) => Promise<T>, tenant?: string): Promise<T[]> {
        const opened = await this._open(await this._locate(mail, tenant));
        const taken: T[] = [];
        try {
            const source = await this._sourceOf(opened);
            await parseMail(source, async (info, content) => {
                if (!pick(info)) return "skip";
                taken.push(await take(info, content));
                return "taken";
            });
            return taken;
        } finally {
            await opened.close();
        }
    }


    private async _locate(hid: string, tenant?: string): Promise<ILocated> {
        const mail = await this._source.mail(hid, tenant);
        const folder = typeof mail.values.mailImapFolder === "string" ? mail.values.mailImapFolder : undefined;
        const mailbox = mail.mailbox ? await this._source.mailboxByHid(mail.mailbox, tenant) : undefined;
        if (!folder || !mailbox?.imap) throw new Error("This mail has no copy on a mail server herp can read");
        const uid = mail.values.mailImapUid;
        const uidValidity = mail.values.mailImapUidValidity;
        return {
            mail: hid,
            tenant,
            mailbox,
            folder,
            uid: typeof uid === "number" ? uid : undefined,
            uidValidity: typeof uidValidity === "string" ? uidValidity : undefined,
            messageId: mail.messageId,
        };
    }

    /** Waits for a free session of a mailbox; the returned function gives it back. */
    private async _slot(mailbox: string): Promise<() => void> {
        const slot = this._slots.get(mailbox) ?? { busy: 0, waiting: [] };
        this._slots.set(mailbox, slot);
        if (slot.busy >= SESSIONS_PER_MAILBOX) await new Promise<void>((resolve) => slot.waiting.push(resolve));
        slot.busy++;
        let given = false;
        return () => {
            if (given) return;
            given = true;
            slot.busy--;
            const next = slot.waiting.shift();
            if (next) next();
            else if (slot.busy === 0) this._slots.delete(mailbox);
        };
    }

    /** Connects, opens the mail's folder and finds the mail — by its UID, or by its Message-ID when the folder was renumbered. */
    private async _open(located: ILocated): Promise<IOpened> {
        const giveBack = await this._slot(located.mailbox.hid);
        let session: IImapSession;
        try {
            session = await this._connect(located.mailbox);
        } catch (e) {
            giveBack();
            throw e;
        }
        let release: (() => void) | undefined;
        let closed = false;
        const close = async () => {
            if (closed) return;
            closed = true;
            release?.();
            await session.logout().finally(giveBack);
        };
        try {
            const folder = await session.reader.open(located.folder);
            release = folder.release;
            if (folder.uidValidity === located.uidValidity && located.uid !== undefined) return { session, uid: located.uid, close };
            const uid = await this._findAgain(session, located);
            // Found again by its Message-ID: the record learns the new place, so the next time is direct.
            const place = imapPlace(located.mailbox.hid, located.folder, folder.uidValidity, uid);
            await runInTenant(located.tenant, () => this._source.updateMail(located.mail, place)).catch(() => undefined);
            return { session, uid, close };
        } catch (e) {
            await close();
            throw e;
        }
    }

    /**
     * Finds a mail of a renumbered folder (or one without a stored UID) by its Message-ID. When this
     * fails it is a plain error, not a MailGoneError: the lookup gives nothing both when no mail
     * matches and when two mails share the Message-ID or the search itself failed, so herp cannot
     * know the mail is gone. It only knows it cannot find it.
     */
    private async _findAgain(session: IImapSession, located: ILocated): Promise<number> {
        if (!located.messageId) throw new Error(`The mail cannot be found again in "${located.folder}": it has no Message-ID`);
        const uid = await session.reader.uidOfMessageId(located.messageId);
        if (uid === undefined) throw new Error(`The mail cannot be found again in "${located.folder}" by its Message-ID`);
        return uid;
    }

    /** The raw mail under its UID. The UID is still valid in this folder, so a missing source means the mail is gone. */
    private async _sourceOf(opened: IOpened): Promise<Readable> {
        const source = await opened.session.reader.source(opened.uid);
        if (!source) throw new MailGoneError("The mail is no longer on the server");
        return source;
    }
}
