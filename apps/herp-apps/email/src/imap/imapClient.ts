import type { ImapFlowOptions } from "imapflow";
import type { IMailbox, IServerLogin } from "../mails/herpSource.js";
import { ImapFlow } from "imapflow";
import { rootCertificates } from "node:tls";
import { isLoopback } from "../mails/smtp.js";

/**
 * @file The IMAP connection of a mailbox: the options imapflow needs (the same
 * TLS rules as sending — no login in clear text except on this machine, an
 * internal CA next to the public roots), a short-lived session for one piece
 * of work, the Sent folder as the server marks it, and putting a sent mail
 * there.
 */

/** Ports when the mailbox names none: implicit TLS, else the plain port STARTTLS upgrades. */
const DEFAULT_PORT = { tls: 993, starttls: 143, none: 143 } as const;

/** The IMAP login of a mailbox that has one. */
export function imapLogin(mailbox: IMailbox): IServerLogin {
    if (!mailbox.imap) throw new Error(`Mailbox "${mailbox.key}" has no IMAP host`);
    return mailbox.imap;
}

/**
 * The imapflow options of a mailbox's IMAP login. A `lasting` connection is the watcher's: it idles
 * for minutes. Any other is a short piece of work that must not hang on a silent server — sendMail
 * waits for its Sent copy, a download for its file.
 */
export function imapOptions(mailbox: IMailbox, ca?: string, lasting = false): ImapFlowOptions {
    const { host, port, security, user, password } = imapLogin(mailbox);
    if (!user) throw new Error(`Mailbox "${mailbox.key}" has no IMAP user`);
    if (!password) throw new Error(`Mailbox "${mailbox.key}" has no IMAP password`);
    if (security === "none" && !isLoopback(host)) {
        // IMAP always logs in: without TLS the password would cross the wire.
        throw new Error(`Mailbox "${mailbox.key}" logs in without TLS to ${host}; use TLS or STARTTLS`);
    }
    return {
        host,
        port: port ?? DEFAULT_PORT[security],
        secure: security === "tls",
        // STARTTLS is required, not attempted: a server that does not offer it is refused, so an
        // attacker cannot strip the upgrade and read the login.
        doSTARTTLS: security === "starttls" ? true : security === "none" ? false : undefined,
        auth: { user, pass: password },
        ...(ca ? { tls: { ca: [...rootCertificates, ca] } } : {}),
        logger: false,
        connectionTimeout: 30_000,
        greetingTimeout: 16_000,
        ...(lasting ? {
            // IDLE starts two seconds after the last command instead of imapflow's fifteen — new mail
            // in that gap is only heard once it starts. It is renewed well before the 30 minutes RFC
            // 2177 allows, and before NAT forgets the connection; the socket timeout sits above it.
            autoIdleDelay: 2_000,
            maxIdleTime: 10 * 60_000,
            socketTimeout: 15 * 60_000,
        } : {
            socketTimeout: 60_000,
        }),
    };
}

/** A connected client for one piece of work; logged out afterwards, whatever happened. */
export async function withImap<T>(mailbox: IMailbox, ca: string | undefined, work: (client: ImapFlow) => Promise<T>): Promise<T> {
    const client = new ImapFlow(imapOptions(mailbox, ca));
    // An error ends the connection; the work in progress sees it as its own failure.
    client.on("error", () => undefined);
    await client.connect();
    try {
        return await work(client);
    } finally {
        await client.logout().catch(() => client.close());
    }
}

/** The folder the server marks as Sent (SPECIAL-USE, else a known name, also localized). */
export async function findSentFolder(client: ImapFlow): Promise<string | undefined> {
    const folders = await client.list();
    return folders.find((folder) => folder.specialUse === "\\Sent")?.path;
}

/** Where a sent mail was put. */
export interface IAppended {
    folder: string;
    uidValidity?: string;
    uid?: number;
}

/** How long putting a sent mail into the Sent folder may take — inside sendMail's two-minute budget. */
const APPEND_TIMEOUT_MS = 45_000;

/** Puts a sent mail into the mailbox's Sent folder, marked as read; the folder is looked up when unknown. */
export async function appendToSent(mailbox: IMailbox, raw: Buffer, date: Date, ca?: string): Promise<IAppended> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`the server did not take it within ${APPEND_TIMEOUT_MS / 1000} s`)), APPEND_TIMEOUT_MS);
    });
    try {
        return await Promise.race([append(mailbox, raw, date, ca), late]);
    } finally {
        clearTimeout(timer);
    }
}

async function append(mailbox: IMailbox, raw: Buffer, date: Date, ca?: string): Promise<IAppended> {
    return withImap(mailbox, ca, async (client) => {
        const folder = mailbox.sync.sentFolder ?? await findSentFolder(client);
        if (!folder) throw new Error(`Mailbox "${mailbox.key}" has no Sent folder on its server`);
        const appended = await client.append(folder, raw, ["\\Seen"], date);
        if (!appended) throw new Error(`The server refused the sent mail in "${folder}"`);
        return {
            folder,
            ...(appended.uidValidity !== undefined ? { uidValidity: appended.uidValidity.toString() } : {}),
            ...(appended.uid !== undefined ? { uid: appended.uid } : {}),
        };
    });
}
