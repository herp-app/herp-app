import type { IMailbox } from "../mails/herpSource.js";
import type { IFolderReader } from "../receive/folderSync.js";
import { ImapFlow } from "imapflow";
import { findSentFolder, imapOptions } from "./imapClient.js";
import { imapFolderReader } from "../receive/folderSync.js";

/**
 * @file One IMAP connection of a mailbox as the watcher uses it: read a
 * folder, find the Sent folder, hear about new mail and changed flags (a tag
 * set or removed) in the selected folder, notice the end of the connection. imapflow never reconnects an instance —
 * every connect is a new session, and a closed one stays closed. The password
 * comes from herp's secret store. After a failed connect it is read again on
 * the next try, so a changed password is picked up.
 */

export interface IImapSession {
    readonly reader: IFolderReader;
    findSentFolder(): Promise<string | undefined>;
    /** New mail in the selected folder (IDLE or a server push). */
    onNewMail(listener: () => void): void;
    /**
     * Changed flags of a mail in the selected folder (a tag set or removed) while the server pushes
     * them (IDLE). Optional: a session that never listens (the attachments') needs none.
     */
    onFlagsChange?(listener: () => void): void;
    /** Settles when the connection is gone, whoever ended it; with the server's reason when it was the server. */
    readonly closed: Promise<Error | undefined>;
    readonly usable: boolean;
    logout(): Promise<void>;
}

/** Opens a session for a mailbox (the watcher's seam to IMAP); `lasting` for the watcher's IDLE connection. */
export type ImapConnector = (mailbox: IMailbox, lasting?: boolean) => Promise<IImapSession>;

/** Where a session gets the IMAP password of a mailbox (HerpMailSource). */
export interface IImapPasswords {
    withImapPassword(mailbox: IMailbox): Promise<IMailbox>;
    forgetImapPassword(mailbox: IMailbox): void;
}

/** Sessions over imapflow. */
export function imapConnector(passwords: IImapPasswords, ca?: string): ImapConnector {
    return async (mailbox, lasting = false) => {
        let failure: Error | undefined;
        let client: ImapFlow;
        let closed: Promise<Error | undefined>;
        try {
            client = new ImapFlow(imapOptions(await passwords.withImapPassword(mailbox), ca, lasting));
            client.on("error", (error) => { failure = error; });
            closed = new Promise<Error | undefined>((resolve) => client.once("close", () => resolve(failure)));
            await client.connect();
        } catch (error) {
            // Maybe the password was changed. The next try reads it again.
            passwords.forgetImapPassword(mailbox);
            throw error;
        }
        return {
            reader: imapFolderReader(client),
            findSentFolder: () => findSentFolder(client),
            onNewMail: (listener) => { client.on("exists", () => listener()); },
            onFlagsChange: (listener) => { client.on("flags", () => listener()); },
            closed,
            get usable() { return client.usable; },
            logout: async () => { await client.logout().catch(() => client.close()); },
        };
    };
}
