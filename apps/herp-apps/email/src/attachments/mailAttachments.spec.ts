import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { IAppFileReference, IAppNodeConfiguration } from "herp-types";
import type { HerpAppNode } from "herp-app";
import type { IImapSession, ImapConnector } from "../imap/imapSession.js";
import type { IFolderReader } from "../receive/folderSync.js";
import type { IMailbox } from "../mails/herpSource.js";
import type { ISystemLogClient } from "../receive/systemLog.js";
import type { IMailAttachmentsConfig, IMailAttachmentsHost, IMailAttachmentsInputs, IMailAttachmentsOutputs } from "../nodes/mailAttachmentsNode.js";
import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import Fastify from "fastify";
import MailComposer from "nodemailer/lib/mail-composer";
import { runInTenant } from "herp-connect";
import { HerpMailSource } from "../mails/herpSource.js";
import { FakeHerp } from "../testing/fakeHerp.js";
import { attachmentFilter, matchesPattern, registerMailAttachmentsNode } from "../nodes/mailAttachmentsNode.js";
import { contentDisposition, registerAttachmentRoutes } from "../routes/attachmentRoutes.js";
import { herpSystemLog } from "../receive/systemLog.js";
import { MailAttachments } from "./mailAttachments.js";
import { MailGoneError } from "./mailGone.js";

/**
 * @file Specs of a mail's attachments loaded from its mail server on demand,
 * against an in-memory herp and a fake IMAP server: the list with the inline
 * pictures flagged, the whole mail read once more, one file streamed while the connection stays open, the
 * files a workflow node picks, a renumbered folder found again by the
 * Message-ID, a mail gone from the server under its UID (a MailGoneError,
 * answered with 410) apart from one without a place on a server and a
 * renumbered one the Message-ID does not find once (404), one logout in every path,
 * at most two sessions of a mailbox at once with a failed connect's session
 * given back — and the download routes with their Content-Disposition. Also
 * herp's once-per-cause system log, and the send account a mailbox names:
 * refused once deleted, read from any tenant.
 */

const TENANT = "Content__system__tenants.6adbdd2b3c4f5a6b7c8d9e0f";
const MESSAGE_ID = "<druckdaten-1@example.org>";
const UID_VALIDITY = "1700000000";
const UID = 7;

const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(4096)]);
const CSV = Buffer.from("Artikel;Menge\nFlyer A5;500\nPlakat A1;20\n", "utf8");
const LOGO = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), randomBytes(256)]);

/** A raw mail as a sender's client writes it: text, html with an inline logo, a PDF and a CSV. */
async function rawMail(options: { messageId?: string; pdf?: Buffer; pdfName?: string } = {}): Promise<Buffer> {
    return new MailComposer({
        from: "Kunde <kunde@example.org>",
        to: "verkauf@his-print.de",
        subject: "Druckdaten",
        messageId: options.messageId ?? MESSAGE_ID,
        text: "Anbei die Druckdaten.",
        html: '<p>Anbei die Druckdaten.</p><img src="cid:logo@example.org">',
        attachments: [
            { filename: options.pdfName ?? "Druckdaten.pdf", content: options.pdf ?? PDF, contentType: "application/pdf" },
            { filename: "Auflage.csv", content: CSV, contentType: "text/csv" },
            { filename: "logo.png", content: LOGO, contentType: "image/png", cid: "logo@example.org" },
        ],
    }).compile().build();
}

/** A mail in a folder of the fake server. */
interface IServerMail {
    raw: Buffer;
    messageId: string;
}

interface IServerFolder {
    uidValidity: string;
    mails: Record<number, IServerMail>;
}

/** What one session did on the server. */
interface ISessionLog {
    mailbox: IMailbox;
    opened: string[];
    released: number;
    sources: number[];
    searched: string[];
    logouts: number;
}

/** A fake IMAP server: folders by name, and a log of every session it opened. */
function imapServer(folders: Record<string, IServerFolder>) {
    const sessions: ISessionLog[] = [];
    const connect: ImapConnector = async (mailbox) => {
        const log: ISessionLog = { mailbox, opened: [], released: 0, sources: [], searched: [], logouts: 0 };
        sessions.push(log);
        let selected: IServerFolder | undefined;
        const reader: IFolderReader = {
            open: async (name) => {
                const folder = folders[name];
                if (!folder) throw new Error(`Mailbox doesn't exist: ${name}`);
                selected = folder;
                log.opened.push(name);
                const uids = Object.keys(folder.mails).map(Number);
                return { uidValidity: folder.uidValidity, uidNext: Math.max(0, ...uids) + 1, release: () => { log.released += 1; } };
            },
            uidsAfter: async () => [],
            uidsSince: async () => [],
            source: async (uid) => {
                log.sources.push(uid);
                const mail = selected?.mails[uid];
                return mail ? Readable.from([mail.raw]) : undefined;
            },
            uidOfMessageId: async (messageId) => {
                log.searched.push(messageId);
                // Like the real reader: only a single match counts, two mails under one Message-ID give nothing.
                const found = Object.entries(selected?.mails ?? {}).filter(([, mail]) => mail.messageId === messageId);
                return found.length === 1 ? Number(found[0][0]) : undefined;
            },
        };
        const session: IImapSession = {
            reader,
            findSentFolder: async () => "Sent",
            onNewMail: () => undefined,
            closed: new Promise<Error | undefined>(() => undefined),
            usable: true,
            logout: async () => { log.logouts += 1; },
        };
        return session;
    };
    return { connect, sessions };
}

interface ISetupOptions {
    mail?: Record<string, unknown>;
    mailbox?: Record<string, unknown>;
    folders?: Record<string, IServerFolder>;
}

/** A mailbox with an IMAP login, a mail stored from its INBOX, and the server holding that mail. */
async function setup(options: ISetupOptions = {}) {
    const herp = new FakeHerp();
    const mailbox = herp.add("mailbox", {
        mailboxKey: "sales", mailboxActive: true, mailboxAddress: "verkauf@his-print.de", mailboxReceive: true,
        mailboxImapHost: "imap.his", mailboxImapSecurity: "tls", mailboxUser: "verkauf", mailboxPassword: "geheim",
        ...options.mailbox,
    }, TENANT);
    const mail = herp.add("mail", {
        mailMessageId: MESSAGE_ID, mailDirection: "in", mailMailbox: mailbox, mailSubject: "Druckdaten",
        mailAttachmentNames: "Druckdaten.pdf, Auflage.csv",
        mailImapFolder: "INBOX", mailImapUidValidity: UID_VALIDITY, mailImapUid: UID,
        ...options.mail,
    }, TENANT);
    const folders = options.folders ?? { INBOX: { uidValidity: UID_VALIDITY, mails: { [UID]: { raw: await rawMail(), messageId: MESSAGE_ID } } } };
    const server = imapServer(folders);
    const attachments = new MailAttachments(new HerpMailSource(herp.content, herp.rest), server.connect);
    return { herp, mailbox, mail, server, attachments };
}

/** Lets pending callbacks run, so a late second logout would show. */
function settle(ms = 20): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function until(check: () => boolean, ms = 2000): Promise<void> {
    const start = Date.now();
    while (!check()) {
        if (Date.now() - start > ms) throw new Error("Timed out waiting");
        await settle(5);
    }
}

describe("MailAttachments.list", () => {

    it("lists every attachment with its size, the inline logo flagged as inline", async () => {
        const { attachments, mail, server } = await setup();

        const list = await attachments.list(mail, TENANT);

        expect(list).toHaveLength(3);
        expect(list.map((info) => info.index)).toEqual([0, 1, 2]);
        expect(list).toEqual(expect.arrayContaining([
            expect.objectContaining({ filename: "Druckdaten.pdf", contentType: "application/pdf", size: PDF.length, inline: false }),
            expect.objectContaining({ filename: "Auflage.csv", contentType: "text/csv", size: CSV.length, inline: false }),
            expect.objectContaining({ filename: "logo.png", contentType: "image/png", size: LOGO.length, inline: true }),
        ]));
        await settle();
        expect(server.sessions).toHaveLength(1);
        expect(server.sessions[0]).toMatchObject({ opened: ["INBOX"], sources: [UID], searched: [], released: 1, logouts: 1 });
    });

    it("connects with the mail's mailbox", async () => {
        const { attachments, mail, mailbox, server } = await setup();

        await attachments.list(mail, TENANT);

        expect(server.sessions[0]?.mailbox).toMatchObject({ hid: mailbox, imap: { host: "imap.his", user: "verkauf" } });
        // The password is not in the record. The IMAP connector reads it from the secret store.
        expect(server.sessions[0]?.mailbox.imap?.password).toBeUndefined();
    });

    it("reads the mail in the tenant of the work in progress when none is named", async () => {
        const { attachments, mail } = await setup();

        await expect(attachments.list(mail)).rejects.toThrow();
        await expect(runInTenant(TENANT, () => attachments.list(mail))).resolves.toHaveLength(3);
    });
});

describe("MailAttachments.read", () => {

    it("reads the whole mail once more — text, html and the attachment list — in one session", async () => {
        const { attachments, mail, server } = await setup();

        const read = await attachments.read(mail, TENANT);

        expect(read.text?.trim()).toBe("Anbei die Druckdaten.");
        expect(read.html).toContain('<img src="cid:logo@example.org">');
        expect(read.attachments).toHaveLength(3);
        await settle();
        expect(server.sessions).toHaveLength(1);
        expect(server.sessions[0]).toMatchObject({ sources: [UID], released: 1, logouts: 1 });
    });
});

describe("MailAttachments.open", () => {

    it("streams exactly the bytes of the attachment the index names", async () => {
        const { attachments, mail, server } = await setup();
        const list = await attachments.list(mail, TENANT);
        const csv = list.find((info) => info.filename === "Auflage.csv");

        const { info, content } = await attachments.open(mail, csv?.index ?? -1, TENANT);

        expect(info).toMatchObject({ index: csv?.index, filename: "Auflage.csv", contentType: "text/csv", inline: false });
        expect(await buffer(content)).toEqual(CSV);
        await until(() => server.sessions[1]?.logouts === 1);
        await settle();
        expect(server.sessions[1]).toMatchObject({ released: 1, logouts: 1 });
    });

    it("keeps the server connection open until the stream is read, then logs out once", async () => {
        const big = Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(512 * 1024)]);
        const { attachments, mail, server } = await setup({
            folders: { INBOX: { uidValidity: UID_VALIDITY, mails: { [UID]: { raw: await rawMail({ pdf: big }), messageId: MESSAGE_ID } } } },
        });
        const list = await attachments.list(mail, TENANT);
        const pdf = list.find((info) => info.filename === "Druckdaten.pdf");

        const { content } = await attachments.open(mail, pdf?.index ?? -1, TENANT);
        await settle(50);
        expect(server.sessions[1]?.logouts).toBe(0);

        expect((await buffer(content)).equals(big)).toBe(true);
        await until(() => server.sessions[1]?.logouts === 1);
        await settle();
        expect(server.sessions[1]).toMatchObject({ released: 1, logouts: 1 });
    });

    it("logs out once when the reader abandons the stream", async () => {
        const big = Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(512 * 1024)]);
        const { attachments, mail, server } = await setup({
            folders: { INBOX: { uidValidity: UID_VALIDITY, mails: { [UID]: { raw: await rawMail({ pdf: big }), messageId: MESSAGE_ID } } } },
        });
        const list = await attachments.list(mail, TENANT);
        const pdf = list.find((info) => info.filename === "Druckdaten.pdf");

        const { content } = await attachments.open(mail, pdf?.index ?? -1, TENANT);
        content.destroy();

        await until(() => server.sessions[1]?.logouts === 1);
        await settle();
        expect(server.sessions[1]).toMatchObject({ released: 1, logouts: 1 });
    });

    it("fails for an index the mail has no attachment at, and logs out once", async () => {
        const { attachments, mail, server } = await setup();

        await expect(attachments.open(mail, 9, TENANT)).rejects.toThrow("The mail has no attachment 9");
        await settle();
        expect(server.sessions[0]).toMatchObject({ released: 1, logouts: 1 });
    });
});

describe("MailAttachments.take", () => {

    it("hands each picked attachment to `take` while the mail is read once", async () => {
        const { attachments, mail, server } = await setup();

        const taken = await attachments.take(mail, (info) => !info.inline, async (info, content) => ({ name: info.filename, bytes: await buffer(content) }), TENANT);

        expect(taken).toHaveLength(2);
        expect(taken).toEqual(expect.arrayContaining([{ name: "Druckdaten.pdf", bytes: PDF }, { name: "Auflage.csv", bytes: CSV }]));
        await settle();
        expect(server.sessions).toHaveLength(1);
        expect(server.sessions[0]).toMatchObject({ sources: [UID], released: 1, logouts: 1 });
    });

    it("fails with the error of `take` and logs out once", async () => {
        const { attachments, mail, server } = await setup();

        await expect(attachments.take(mail, () => true, async () => { throw new Error("disk full"); }, TENANT)).rejects.toThrow("disk full");
        await settle();
        expect(server.sessions[0]).toMatchObject({ released: 1, logouts: 1 });
    });
});

describe("finding the mail on the server", () => {

    it("finds a mail of a renumbered folder by its Message-ID", async () => {
        const raw = await rawMail();
        const other = await rawMail({ messageId: "<other@example.org>", pdfName: "Fremd.pdf" });
        const { attachments, mail, server } = await setup({
            folders: { INBOX: { uidValidity: "1800000000", mails: { [UID]: { raw: other, messageId: "<other@example.org>" }, 3: { raw, messageId: MESSAGE_ID } } } },
        });

        const list = await attachments.list(mail, TENANT);

        expect(list.map((info) => info.filename)).toContain("Druckdaten.pdf");
        expect(server.sessions[0]).toMatchObject({ searched: [MESSAGE_ID], sources: [3], released: 1, logouts: 1 });
    });

    it("searches by the Message-ID when the stored mail has no UID", async () => {
        const { attachments, mail, server } = await setup({ mail: { mailImapUid: undefined } });

        await expect(attachments.list(mail, TENANT)).resolves.toHaveLength(3);
        expect(server.sessions[0]).toMatchObject({ searched: [MESSAGE_ID], sources: [UID] });
    });

    it("fails, but not as gone, when a renumbered folder gives no mail for the Message-ID, and logs out once", async () => {
        const { attachments, mail, server } = await setup({ folders: { INBOX: { uidValidity: "1800000000", mails: {} } } });

        const failure = attachments.list(mail, TENANT);
        await expect(failure).rejects.toThrow('The mail cannot be found again in "INBOX" by its Message-ID');
        await expect(failure).rejects.not.toBeInstanceOf(MailGoneError);
        await settle();
        expect(server.sessions[0]).toMatchObject({ searched: [MESSAGE_ID], released: 1, logouts: 1, sources: [] });
    });

    it("fails, but not as gone, when two mails of a renumbered folder share the Message-ID, and reads neither", async () => {
        const raw = await rawMail();
        const { attachments, mail, server } = await setup({
            folders: { INBOX: { uidValidity: "1800000000", mails: { 3: { raw, messageId: MESSAGE_ID }, 4: { raw, messageId: MESSAGE_ID } } } },
        });

        const failure = attachments.list(mail, TENANT);
        await expect(failure).rejects.toThrow('The mail cannot be found again in "INBOX" by its Message-ID');
        await expect(failure).rejects.not.toBeInstanceOf(MailGoneError);
        await settle();
        expect(server.sessions[0]).toMatchObject({ searched: [MESSAGE_ID], released: 1, logouts: 1, sources: [] });
    });

    it("fails, but not as gone, when a renumbered folder holds a mail without a Message-ID, without searching", async () => {
        const { attachments, mail, server } = await setup({
            mail: { mailMessageId: undefined },
            folders: { INBOX: { uidValidity: "1800000000", mails: {} } },
        });

        const failure = attachments.list(mail, TENANT);
        await expect(failure).rejects.toThrow('The mail cannot be found again in "INBOX": it has no Message-ID');
        await expect(failure).rejects.not.toBeInstanceOf(MailGoneError);
        await settle();
        expect(server.sessions[0]).toMatchObject({ searched: [], released: 1, logouts: 1, sources: [] });
    });

    it("fails as gone when the server no longer has the mail under its UID, and logs out once in every call", async () => {
        const { attachments, mail, server } = await setup({ folders: { INBOX: { uidValidity: UID_VALIDITY, mails: {} } } });

        const calls: Array<() => Promise<unknown>> = [
            () => attachments.list(mail, TENANT),
            () => attachments.open(mail, 0, TENANT),
            () => attachments.take(mail, () => true, async () => 1, TENANT),
        ];
        for (const call of calls) {
            const failure = call();
            await expect(failure).rejects.toThrow(MailGoneError);
            await expect(failure).rejects.toThrow("The mail is no longer on the server");
        }
        await settle();
        expect(server.sessions).toHaveLength(3);
        for (const session of server.sessions) expect(session).toMatchObject({ released: 1, logouts: 1 });
    });

    it("fails, but not as gone, when the folder is gone from the server, and logs out once", async () => {
        const { attachments, mail, server } = await setup({ mail: { mailImapFolder: "Archiv/2025" } });

        const failure = attachments.list(mail, TENANT);
        await expect(failure).rejects.toThrow("Mailbox doesn't exist: Archiv/2025");
        await expect(failure).rejects.not.toBeInstanceOf(MailGoneError);
        await settle();
        expect(server.sessions[0]).toMatchObject({ released: 0, logouts: 1 });
    });

    it("refuses a mail without a place on a server it can read, without connecting", async () => {
        const noFolder = await setup({ mail: { mailImapFolder: undefined } });
        const noImap = await setup({ mailbox: { mailboxImapHost: undefined } });
        const noMailbox = await setup({ mail: { mailMailbox: undefined } });
        const goneMailbox = await setup();
        goneMailbox.herp.records.delete(goneMailbox.mailbox);

        for (const { attachments, mail, server } of [noFolder, noImap, noMailbox, goneMailbox]) {
            await expect(attachments.list(mail, TENANT)).rejects.toThrow("This mail has no copy on a mail server herp can read");
            await expect(attachments.open(mail, 0, TENANT)).rejects.toThrow("This mail has no copy on a mail server herp can read");
            await expect(attachments.take(mail, () => true, async () => 1, TENANT)).rejects.toThrow("This mail has no copy on a mail server herp can read");
            await expect(attachments.list(mail, TENANT)).rejects.not.toBeInstanceOf(MailGoneError);
            expect(server.sessions).toHaveLength(0);
        }
    });

    it("refuses what is no mail of this app", async () => {
        const { attachments, mailbox, server } = await setup();

        await expect(attachments.list(mailbox, TENANT)).rejects.toThrow(/is no e-mail/);
        expect(server.sessions).toHaveLength(0);
    });
});

/** A connector counting the sessions open at once — from the login to the logout — and the most there ever were. */
function countingSessions(connect: ImapConnector) {
    const count = { open: 0, most: 0 };
    const counted: ImapConnector = async (mailbox, lasting) => {
        count.open += 1;
        count.most = Math.max(count.most, count.open);
        let session: IImapSession;
        try {
            session = await connect(mailbox, lasting);
        } catch (e) {
            count.open -= 1;
            throw e;
        }
        return { ...session, logout: async () => { count.open -= 1; await session.logout(); } };
    };
    return { connect: counted, count };
}

/** A connector whose first `failures` logins the server refuses. */
function refusingFirst(connect: ImapConnector, failures: number): ImapConnector {
    let attempts = 0;
    return async (mailbox, lasting) => {
        attempts += 1;
        if (attempts <= failures) throw new Error("Connection refused");
        return connect(mailbox, lasting);
    };
}

/** Fails instead of waiting for good — a session never given back would leave a read waiting forever. */
async function within<T>(promise: Promise<T>, ms = 5000): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`Still waiting after ${ms} ms`)), ms);
    });
    try {
        return await Promise.race([promise, timeout]);
    } finally {
        clearTimeout(timer);
    }
}

describe("sessions per mailbox", () => {

    it("opens at most two sessions of one mailbox at a time, and serves every one of five downloads", async () => {
        const big = Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(512 * 1024)]);
        const { herp, mail, server } = await setup({
            folders: { INBOX: { uidValidity: UID_VALIDITY, mails: { [UID]: { raw: await rawMail({ pdf: big }), messageId: MESSAGE_ID } } } },
        });
        const sessions = countingSessions(server.connect);
        const attachments = new MailAttachments(new HerpMailSource(herp.content, herp.rest), sessions.connect);
        const pdf = (await attachments.list(mail, TENANT)).find((info) => info.filename === "Druckdaten.pdf");

        const handedOut: Readable[] = [];
        const downloads = Array.from({ length: 5 }, () => attachments.open(mail, pdf?.index ?? -1, TENANT).then(({ content }) => {
            handedOut.push(content);
            return content;
        }));
        await until(() => handedOut.length === 2);
        await settle(50);
        // Two files handed out and not read yet hold both sessions: the other three wait for one.
        expect(handedOut).toHaveLength(2);
        expect(sessions.count.open).toBe(2);

        const files = await within(Promise.all(downloads.map(async (download) => buffer(await download))));

        expect(files).toHaveLength(5);
        for (const file of files) expect(file.equals(big)).toBe(true);
        await until(() => sessions.count.open === 0);
        await settle();
        expect(sessions.count.most).toBe(2);
        expect(server.sessions).toHaveLength(6);
        for (const session of server.sessions) expect(session).toMatchObject({ released: 1, logouts: 1 });
    });

    it("gives the session of a failed connect back, so the next read still runs", async () => {
        const { herp, mail, server } = await setup();
        const attachments = new MailAttachments(new HerpMailSource(herp.content, herp.rest), refusingFirst(server.connect, 2));

        // As many failed connects as the mailbox has sessions: one kept by either would leave the next read waiting.
        await expect(attachments.list(mail, TENANT)).rejects.toThrow("Connection refused");
        await expect(attachments.list(mail, TENANT)).rejects.toThrow("Connection refused");
        await expect(within(attachments.list(mail, TENANT))).resolves.toHaveLength(3);
        expect(server.sessions).toHaveLength(1);
    });

    it("hands the session of a failed connect to a read waiting for one", async () => {
        const { herp, mail, server } = await setup();
        const attachments = new MailAttachments(new HerpMailSource(herp.content, herp.rest), refusingFirst(server.connect, 2));

        const results = await within(Promise.allSettled([1, 2, 3].map(() => attachments.list(mail, TENANT))));

        expect(results.filter((result) => result.status === "rejected")).toHaveLength(2);
        expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
        await settle();
        expect(server.sessions).toHaveLength(1);
        expect(server.sessions[0]).toMatchObject({ released: 1, logouts: 1 });
    });
});

describe("attachmentFilter", () => {

    const info = (filename: string, inline = false) => ({ index: 0, filename, contentType: "application/octet-stream", size: 0, inline });

    it("leaves inline pictures out unless asked for them", () => {
        expect(attachmentFilter(undefined)(info("logo.png", true))).toBe(false);
        expect(attachmentFilter({})(info("logo.png", true))).toBe(false);
        expect(attachmentFilter({})(info("Druckdaten.pdf"))).toBe(true);
        expect(attachmentFilter({ includeInline: true })(info("logo.png", true))).toBe(true);
    });

    it("matches file name patterns case-insensitively, trimmed, several separated by commas, and ignores a blank one", () => {
        const printData = attachmentFilter({ namePattern: " *.pdf , druckdaten* " });

        expect(printData(info("FLYER.PDF"))).toBe(true);
        expect(printData(info("Druckdaten Flyer.zip"))).toBe(true);
        expect(printData(info("Auflage.csv"))).toBe(false);
        expect(attachmentFilter({ namePattern: "  " })(info("Auflage.csv"))).toBe(true);
    });

    it("takes every other character of a pattern as it is", () => {
        expect(matchesPattern("Rechnung (2)?.pdf", "rechnung (2)a.pdf")).toBe(true);
        expect(matchesPattern("a.b", "axb")).toBe(false);
        expect(matchesPattern("[ab].pdf", "a.pdf")).toBe(false);
        expect(matchesPattern("*", "")).toBe(true);
        expect(matchesPattern("?", "")).toBe(false);
    });

    it("decides at once on a pattern that would make a regular expression run for minutes", () => {
        const started = Date.now();

        expect(matchesPattern("*a*a*a*a*a*a*a*a*a*a*b", "a".repeat(255))).toBe(false);
        expect(Date.now() - started).toBeLessThan(200);
    });

    it("passes over a file name longer than any file system keeps", () => {
        expect(attachmentFilter({ namePattern: "*" })(info(`${"x".repeat(300)}.pdf`))).toBe(false);
    });
});

type Handler = Parameters<HerpAppNode<IMailAttachmentsInputs, IMailAttachmentsOutputs, IMailAttachmentsConfig>["onExecute"]>[0];
type Request = Parameters<Handler>[0];

/** The node over a host that records its configuration and parks files in memory. */
async function nodeSetup(options: ISetupOptions = {}) {
    const context = await setup(options);
    let handler: Handler | undefined;
    const configurations: IAppNodeConfiguration[] = [];
    const parked: Array<{ filename: string; contentType?: string; bytes: Buffer }> = [];
    const host: IMailAttachmentsHost = {
        node: <TInputs, TOutputs extends Record<string, unknown>, TConfig>(configuration: IAppNodeConfiguration) => {
            configurations.push(configuration);
            return ({ onExecute: (callback: Handler) => { handler = callback; } }) as unknown as HerpAppNode<TInputs, TOutputs, TConfig>;
        },
        file: async (data, fileOptions): Promise<IAppFileReference> => {
            const bytes = await buffer(data);
            parked.push({ ...fileOptions, bytes });
            return { kind: "appFile", app: "email", path: `/files/${parked.length}`, token: "t", filename: fileOptions.filename, contentType: fileOptions.contentType, size: bytes.length };
        },
    };
    registerMailAttachmentsNode(host, context.attachments);
    const run = (request: Partial<Request>) => handler!({
        jobId: "job-1", nodeId: "attachments", idempotencyKey: "job-1:attachments", callback: { jobId: "job-1", token: "t" },
        config: {}, inputs: {}, tenant: TENANT, ...request,
    } as Request);
    return { ...context, run, configurations, parked };
}

describe("mailAttachments node", () => {

    it("registers as mailAttachments with its configuration, input and outputs", async () => {
        const { configurations } = await nodeSetup();

        expect(configurations[0]).toMatchObject({ name: "mailAttachments" });
        expect(Object.keys(configurations[0]?.configuration ?? {})).toEqual(["includeInline", "namePattern"]);
        expect(Object.keys(configurations[0]?.inputs ?? {})).toEqual(["mail"]);
        expect(Object.keys(configurations[0]?.outputs ?? {})).toEqual(["files", "names", "count"]);
    });

    it("hands on the attached files as parked files, the inline logo left out", async () => {
        const { run, mail, parked, server } = await nodeSetup();

        const result = await run({ inputs: { mail } });

        expect(result).toEqual({ outputs: {
            files: expect.arrayContaining([expect.objectContaining({ kind: "appFile", filename: "Druckdaten.pdf" }), expect.objectContaining({ kind: "appFile", filename: "Auflage.csv" })]),
            names: expect.arrayContaining(["Druckdaten.pdf", "Auflage.csv"]),
            count: 2,
        } });
        expect(parked).toEqual(expect.arrayContaining([
            { filename: "Druckdaten.pdf", contentType: "application/pdf", bytes: PDF },
            { filename: "Auflage.csv", contentType: "text/csv", bytes: CSV },
        ]));
        await settle();
        expect(server.sessions).toHaveLength(1);
        expect(server.sessions[0]?.logouts).toBe(1);
    });

    it("takes a populated mail record, and hands on the inline pictures when asked", async () => {
        const { run, mail, herp } = await nodeSetup();

        const result = await run({ inputs: { mail: herp.get(mail) }, config: { includeInline: true } });

        expect(result).toMatchObject({ outputs: { count: 3 } });
        expect("outputs" in result ? result.outputs.names : []).toEqual(expect.arrayContaining(["Druckdaten.pdf", "Auflage.csv", "logo.png"]));
    });

    it("hands on only the files whose name matches the pattern, in any case", async () => {
        const { run, mail, parked } = await nodeSetup();

        const result = await run({ inputs: { mail }, config: { namePattern: "*.PDF" } });

        expect(result).toMatchObject({ outputs: { names: ["Druckdaten.pdf"], count: 1 } });
        expect(parked).toHaveLength(1);
    });

    it("hands on nothing when nothing matches", async () => {
        const { run, mail } = await nodeSetup();

        await expect(run({ inputs: { mail }, config: { namePattern: "*.zip" } })).resolves.toEqual({ outputs: { files: [], names: [], count: 0 } });
    });

    it("refuses a run without a mail", async () => {
        const { run, server } = await nodeSetup();

        await expect(run({ inputs: {} })).rejects.toThrow('Node "mailAttachments": a mail is required');
        expect(server.sessions).toHaveLength(0);
    });

    it("reads the mail in the job's tenant", async () => {
        const { run, mail } = await nodeSetup();

        await expect(run({ inputs: { mail }, tenant: "Content__system__tenants.000000000000000000000000" })).rejects.toThrow();
        await expect(run({ inputs: { mail }, tenant: TENANT })).resolves.toMatchObject({ outputs: { count: 2 } });
    });
});

describe("contentDisposition", () => {

    it("keeps umlauts in filename* and gives an ASCII fallback", () => {
        expect(contentDisposition("Angebot Müller.pdf")).toBe(`attachment; filename="Angebot M_ller.pdf"; filename*=UTF-8''Angebot%20M%C3%BCller.pdf`);
    });

    it("cannot be broken out of by quotes, backslashes or line breaks", () => {
        const header = contentDisposition('a"b\\c\r\nSet-Cookie: x.pdf');

        expect(header).toMatch(/^attachment; filename="a_b_c__Set-Cookie: x\.pdf"; filename\*=UTF-8''/);
        expect(header).not.toMatch(/[\r\n]/);
    });

    it("writes filename* with only the characters RFC 5987 allows unescaped", () => {
        const header = contentDisposition("Rechnung (2) Kunde's*.pdf");
        const value = /filename\*=UTF-8''(.*)$/.exec(header)?.[1] ?? "";

        expect(value).toMatch(/^(?:[A-Za-z0-9!#$&+\-.^_`|~]|%[0-9A-F]{2})+$/);
        expect(decodeURIComponent(value)).toBe("Rechnung (2) Kunde's*.pdf");
    });
});

/** The header the core's authenticated proxy names its user in. */
const CALLER = { "x-herp-caller": "Content__system__users.6adbdd2b3c4f5a6b7c8d9e12" };

describe("attachment routes", () => {

    async function server(options: ISetupOptions = {}) {
        const context = await setup(options);
        const fastify = Fastify();
        registerAttachmentRoutes(fastify, context.attachments);
        await fastify.ready();
        return { ...context, fastify };
    }

    it("refuses a request that did not come through the core's authenticated proxy, without connecting", async () => {
        const { fastify, mail, server: imap } = await server();

        // The core's unauthenticated /apps/<app>/ui proxy reaches the same routes without the header.
        expect((await fastify.inject({ method: "GET", url: `/api/mails/${mail}/attachments` })).statusCode).toBe(401);
        expect((await fastify.inject({ method: "GET", url: `/api/mails/${mail}/attachments/0` })).statusCode).toBe(401);
        expect(imap.sessions).toHaveLength(0);
    });

    it("lists a mail's attachments in the tenant the query names", async () => {
        const { fastify, mail } = await server();

        const response = await fastify.inject({ method: "GET", headers: CALLER, url: `/api/mails/${mail}/attachments?tenant=${TENANT}` });

        expect(response.statusCode).toBe(200);
        const body = response.json<{ attachments: Array<{ filename: string }> }>();
        expect(body.attachments.map((info) => info.filename)).toEqual(expect.arrayContaining(["Druckdaten.pdf", "Auflage.csv", "logo.png"]));
        await fastify.close();
    });

    it("serves one attachment as a download that never renders", async () => {
        const { fastify, mail, attachments, server: imap } = await server({
            folders: { INBOX: { uidValidity: UID_VALIDITY, mails: { [UID]: { raw: await rawMail({ pdfName: "Druckdaten Müller.pdf" }), messageId: MESSAGE_ID } } } },
        });
        const pdf = (await attachments.list(mail, TENANT)).find((info) => info.contentType === "application/pdf");

        const response = await fastify.inject({ method: "GET", headers: CALLER, url: `/api/mails/${mail}/attachments/${pdf?.index ?? -1}?tenant=${TENANT}` });

        expect(response.statusCode).toBe(200);
        expect(response.rawPayload.equals(PDF)).toBe(true);
        expect(response.headers).toMatchObject({
            "content-type": "application/pdf",
            "content-disposition": contentDisposition("Druckdaten Müller.pdf"),
            "x-content-type-options": "nosniff",
            "content-security-policy": "sandbox",
        });
        await until(() => imap.sessions[1]?.logouts === 1);
        await fastify.close();
    });

    it("answers 400 for what is no mail or no attachment index, without connecting", async () => {
        const { fastify, mail, server: imap } = await server();

        expect((await fastify.inject({ method: "GET", headers: CALLER, url: "/api/mails/Content__email__mailbox.000000000000000000000001/attachments" })).statusCode).toBe(400);
        expect((await fastify.inject({ method: "GET", headers: CALLER, url: `/api/mails/${mail}/attachments/-1` })).statusCode).toBe(400);
        expect((await fastify.inject({ method: "GET", headers: CALLER, url: `/api/mails/${mail}/attachments/1.5` })).statusCode).toBe(400);
        expect((await fastify.inject({ method: "GET", headers: CALLER, url: `/api/mails/${mail}/attachments/pdf` })).statusCode).toBe(400);
        expect(imap.sessions).toHaveLength(0);
        await fastify.close();
    });

    it("answers 404 with the reason when the mail has no copy on a server it can read", async () => {
        const { fastify, mail } = await server({ mail: { mailImapFolder: undefined } });

        const list = await fastify.inject({ method: "GET", headers: CALLER, url: `/api/mails/${mail}/attachments?tenant=${TENANT}` });
        const file = await fastify.inject({ method: "GET", headers: CALLER, url: `/api/mails/${mail}/attachments/0?tenant=${TENANT}` });

        expect(list.statusCode).toBe(404);
        expect(list.json()).toEqual({ error: "This mail has no copy on a mail server herp can read" });
        expect(file.statusCode).toBe(404);
        expect(file.json()).toEqual({ error: "This mail has no copy on a mail server herp can read" });
        await fastify.close();
    });

    it("answers 404 when the server cannot be read, for a missing folder", async () => {
        const { fastify, mail } = await server({ mail: { mailImapFolder: "Archiv/2025" } });

        const list = await fastify.inject({ method: "GET", headers: CALLER, url: `/api/mails/${mail}/attachments?tenant=${TENANT}` });

        expect(list.statusCode).toBe(404);
        expect(list.json()).toEqual({ error: "Mailbox doesn't exist: Archiv/2025" });
        await fastify.close();
    });

    it("answers 404, not gone, when a renumbered folder gives no single mail for the Message-ID", async () => {
        const { fastify, mail } = await server({ folders: { INBOX: { uidValidity: "1800000000", mails: {} } } });

        const list = await fastify.inject({ method: "GET", headers: CALLER, url: `/api/mails/${mail}/attachments?tenant=${TENANT}` });

        expect(list.statusCode).toBe(404);
        expect(list.json()).toEqual({ error: 'The mail cannot be found again in "INBOX" by its Message-ID' });
        await fastify.close();
    });

    it("answers 410 with gone: true when the mail is gone from its server", async () => {
        const { fastify, mail } = await server({ folders: { INBOX: { uidValidity: UID_VALIDITY, mails: {} } } });

        const list = await fastify.inject({ method: "GET", headers: CALLER, url: `/api/mails/${mail}/attachments?tenant=${TENANT}` });
        const file = await fastify.inject({ method: "GET", headers: CALLER, url: `/api/mails/${mail}/attachments/0?tenant=${TENANT}` });

        expect(list.statusCode).toBe(410);
        expect(list.json()).toEqual({ error: "The mail is no longer on the server", gone: true });
        expect(file.statusCode).toBe(410);
        expect(file.json()).toEqual({ error: "The mail is no longer on the server", gone: true });
        await fastify.close();
    });
});

/** What a post to herp's system log carried. */
interface IPosted {
    path: string;
    content: Record<string, unknown>;
}

/** herp's REST client as the system log sees it: every post recorded, refused while `refuse` is set. */
function systemLogClient() {
    const state: { refuse: boolean; posts: IPosted[] } = { refuse: false, posts: [] };
    const client: ISystemLogClient = {
        post: async <T>(path: string, content: unknown): Promise<{ data: T }> => {
            state.posts.push({ path, content: content as Record<string, unknown> });
            if (state.refuse) throw new Error("503 Service Unavailable");
            return { data: content as T };
        },
    };
    return { client, state };
}

describe("herpSystemLog", () => {

    const START = Date.parse("2026-10-28T08:00:00.000Z");
    const HOUR = 60 * 60_000;

    beforeEach(() => {
        jest.spyOn(console, "warn").mockImplementation(() => undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("posts the same message again on the next failure when herp refused the entry", async () => {
        const { client, state } = systemLogClient();
        const log = herpSystemLog(client, () => START);
        state.refuse = true;

        log.error("sales", "Connection refused");
        await settle();
        state.refuse = false;
        log.error("sales", "Connection refused");
        await settle();
        // Taken this time: the next failure is not told again.
        log.error("sales", "Connection refused");
        await settle();

        expect(state.posts.map((post) => post.content.message)).toEqual(["Connection refused", "Connection refused"]);
    });

    it("does not post a message herp took again within six hours, and does after them", async () => {
        let now = START;
        const { client, state } = systemLogClient();
        const log = herpSystemLog(client, () => now);

        log.error("sales", "Connection refused", "ECONNREFUSED 10.0.0.5:993");
        await settle();
        now = START + HOUR;
        log.error("sales", "Connection refused");
        now = START + 6 * HOUR - 1;
        log.error("sales", "Connection refused");
        await settle();

        expect(state.posts).toEqual([{
            path: "/system-log-messages",
            content: { message: "Connection refused", variant: "error", category: "administration", source: "server", timestamp: "2026-10-28T08:00:00.000Z", details: "ECONNREFUSED 10.0.0.5:993" },
        }]);

        now = START + 6 * HOUR;
        log.error("sales", "Connection refused");
        await settle();

        expect(state.posts).toHaveLength(2);
        expect(state.posts[1]?.content).toMatchObject({ message: "Connection refused", timestamp: "2026-10-28T14:00:00.000Z" });
    });

    it("tells the same message again once the subject was resolved", async () => {
        const { client, state } = systemLogClient();
        const log = herpSystemLog(client, () => START);

        log.error("sales", "Connection refused");
        await settle();
        log.resolved("sales");
        log.error("sales", "Connection refused");
        await settle();

        expect(state.posts.map((post) => post.content.message)).toEqual(["Connection refused", "Connection refused"]);
    });
});

describe("HerpMailSource.sendAccount", () => {

    const OTHER_TENANT = "Content__system__tenants.6ae1ce3cdf6e5ed9bafa96c9";

    /** A mailbox of TENANT that sends with an account kept in another tenant. */
    async function sendSetup(account: Record<string, unknown> = {}) {
        const herp = new FakeHerp();
        const sendAccount = herp.add("sendAccount", { sendAccountName: "Company server", sendAccountHost: "mail.his", ...account }, OTHER_TENANT);
        const hid = herp.add("mailbox", {
            mailboxKey: "sales", mailboxActive: true, mailboxAddress: "verkauf@his-print.de", mailboxSendAccount: sendAccount,
        }, TENANT);
        const source = new HerpMailSource(herp.content, herp.rest);
        const mailbox = await source.mailboxByHid(hid, TENANT);
        if (!mailbox) throw new Error("The mailbox could not be read");
        return { source, mailbox, sendAccount };
    }

    it("reads a send account kept in another tenant from inside a job's tenant", async () => {
        const { source, mailbox, sendAccount } = await sendSetup({ sendAccountPort: 587, sendAccountUser: "verkauf", sendAccountPassword: "geheim" });

        await expect(runInTenant(TENANT, () => source.sendAccount(mailbox))).resolves.toEqual({
            hid: sendAccount,
            name: "Company server",
            smtp: { host: "mail.his", port: 587, security: "starttls", user: "verkauf", password: "geheim" },
        });
    });

    it("refuses a deleted send account, which is still read by its hid", async () => {
        const { source, mailbox } = await sendSetup({ deleted: true });

        await expect(runInTenant(TENANT, () => source.sendAccount(mailbox)))
            .rejects.toThrow(`The send account of mailbox "sales" was deleted; pick another one on the mailbox`);
    });
});
