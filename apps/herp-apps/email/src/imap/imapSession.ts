import type { IMailbox } from "../mails/herpSource.js";
import type { IFolderReader } from "../receive/folderSync.js";
import { ImapFlow } from "imapflow";
import { findSentFolder, imapOptions } from "./imapClient.js";
import { imapFolderReader } from "../receive/folderSync.js";

/**
 * @file One IMAP connection of a mailbox as the watcher uses it: read a
 * folder, find the Sent folder, hear about new mail in the selected folder,
 * notice the end of the connection. imapflow never reconnects an instance —
 * every connect is a new session, and a closed one stays closed.
 */

export interface IImapSession {
    readonly reader: IFolderReader;
    findSentFolder(): Promise<string | undefined>;
    /** New mail in the selected folder (IDLE or a server push). */
    onNewMail(listener: () => void): void;
    /** Settles when the connection is gone, whoever ended it; with the server's reason when it was the server. */
    readonly closed: Promise<Error | undefined>;
    readonly usable: boolean;
    logout(): Promise<void>;
}

/** Opens a session for a mailbox (the watcher's seam to IMAP); `lasting` for the watcher's IDLE connection. */
export type ImapConnector = (mailbox: IMailbox, lasting?: boolean) => Promise<IImapSession>;

/** Sessions over imapflow. */
export function imapConnector(ca?: string): ImapConnector {
    return async (mailbox, lasting = false) => {
        const client = new ImapFlow(imapOptions(mailbox, ca, lasting));
        let failure: Error | undefined;
        client.on("error", (error) => { failure = error; });
        const closed = new Promise<Error | undefined>((resolve) => client.once("close", () => resolve(failure)));
        await client.connect();
        return {
            reader: imapFolderReader(client),
            findSentFolder: () => findSentFolder(client),
            onNewMail: (listener) => { client.on("exists", () => listener()); },
            closed,
            get usable() { return client.usable; },
            logout: async () => { await client.logout().catch(() => client.close()); },
        };
    };
}
