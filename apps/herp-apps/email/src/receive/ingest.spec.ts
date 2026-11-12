import { describe, expect, it } from "@jest/globals";
import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { IMailbox, IMailContentClient } from "../mails/herpSource.js";
import type { IMailPlace } from "./ingest.js";
import type { IParsedMail } from "./parseMail.js";
import { runInTenant } from "herp-connect";
import { contentTypeOf, isHidOfType } from "herp-types";
import { HerpMailSource, MAIL_TYPE, readMailbox } from "../mails/herpSource.js";
import { imapKeyOf } from "../imap/imapKey.js";
import { MailIngest } from "./ingest.js";
import { FakeHerp } from "../testing/fakeHerp.js";

/**
 * @file Specs of storing a mail read from a mailbox's server, against an
 * in-memory herp: a new mail opens a conversation and waits to be assigned, a
 * place on the server is stored once, a reply joins the conversation of the
 * mail it answers, a herp-sent mail found in the Sent folder only learns its
 * place, a copy in another mailbox is a record of its own, a late parent
 * adopts its replies and folds their conversation into its own, a create the
 * unique key refuses counts as kept, a very long body is cut, and only the
 * mail's own text is kept (no quoted history, no html part), its Reply-To too. Under one
 * Message-ID: another mail in the same inbox and a mail to oneself get records
 * of their own while a renumbered or herp-sent mail is only placed, copies read
 * at the same moment or left in two conversations by two processes end in one
 * (the smallest hid), a fold that stopped halfway is finished on the next read,
 * and a long References chain is looked up in its 20 nearest ancestors, asked
 * in slices of at most 25 ids. The server's tags go into `mailTags` of a new or
 * placed mail, found only for a mail that is written (none when they cannot be
 * found); a mail asked to come in only into a known conversation (the
 * Sent folder under an import rule) is skipped without a trace when herp has
 * neither a copy of it nor the mail it answers, and stored when it has one.
 * A fold keeps the category and the assignees of the conversation it removes.
 * A conversation that was removed (soft delete, or gone) takes no mails: a
 * reply or a copy starts a new one and keeps its parent. exclusive() runs work
 * in the tenant's queue of the stores, one tenant apart from the other.
 */

const TENANT = "Content__system__tenants.6adbdd2b3c4f5a6b7c8d9e0f";
const OTHER_TENANT = "Content__system__tenants.6af581401056807276ec8eb7";
const UIDVALIDITY = "1700000000";

const OCT_1 = "2026-10-01T08:00:00.000Z";
const OCT_2 = "2026-10-02T08:00:00.000Z";
const OCT_3 = "2026-10-03T08:00:00.000Z";

type ReadOptions = { tenant?: string | null };

function setup(wrap?: (herp: FakeHerp) => IMailContentClient) {
    const herp = new FakeHerp();
    const mailbox = (key: string, address: string): IMailbox => readMailbox(herp.get(herp.add("mailbox", {
        mailboxKey: key, mailboxActive: true, mailboxReceive: true, mailboxAddress: address, mailboxImapHost: "imap.his",
    }, TENANT))!);
    const sales = mailbox("sales", "verkauf@his-print.de");
    const office = mailbox("office", "info@his-print.de");
    const ingest = new MailIngest(new HerpMailSource(wrap ? wrap(herp) : herp.content, herp.rest));
    return { herp, sales, office, ingest };
}

/** A received mail as the parser hands it over. */
function parsed(overrides: Partial<IParsedMail> = {}): IParsedMail {
    return {
        messageId: "<p1@kunde.example>",
        references: [],
        subject: "Angebot A-1",
        date: new Date(OCT_1),
        from: { address: "kunde@example.org", name: "Max Muster" },
        replyTo: [],
        to: ["verkauf@his-print.de"],
        cc: [],
        bcc: [],
        text: "Hallo",
        html: "<p>Hallo</p>",
        attachments: [],
        ...overrides,
    };
}

function inbox(mailbox: IMailbox, uid: number, uidValidity = UIDVALIDITY): IMailPlace {
    return { mailbox, folder: "INBOX", uidValidity, uid, direction: "in" };
}

function sentFolder(mailbox: IMailbox, uid: number): IMailPlace {
    return { mailbox, folder: "Sent", uidValidity: UIDVALIDITY, uid, direction: "out" };
}

/** As the watcher runs a mailbox: in the mailbox's tenant. */
const inTenant = <T>(work: () => Promise<T>) => runInTenant(TENANT, work);

/** The stored mail of a Message-ID in one mailbox. */
function mailOf(herp: FakeHerp, messageId: string, mailbox: IMailbox): IValues {
    const found = herp.all("mail", TENANT).filter((mail) => mail.mailMessageId === messageId && mail.mailMailbox === mailbox.hid);
    expect(found).toHaveLength(1);
    return found[0]!;
}

/** Every stored mail of a Message-ID, from every mailbox and folder. */
function mailsOf(herp: FakeHerp, messageId: string): IValues[] {
    return herp.all("mail", TENANT).filter((mail) => mail.mailMessageId === messageId);
}

/** The fake's content client, noting the Message-IDs of every lookup by Message-ID it is asked. */
function lookups(herp: FakeHerp, asked: string[][]): IMailContentClient {
    return {
        ...herp.content,
        listRaw: async <T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString, options?: ReadOptions): Promise<IListResponse<T>> => {
            const { fields } = JSON.parse(params?.filter ?? "{}") as { fields?: Record<string, { $in?: unknown[] }> };
            const ids = fields?.mailMessageId?.$in;
            if (ids) asked.push(ids.map(String));
            return herp.content.listRaw<T>(bundle, entity, params, options);
        },
    };
}

describe("MailIngest.ingest", () => {

    it("files a new mail as open in a conversation of its own, under the subject without answer markers", async () => {
        const { herp, sales, ingest } = setup();

        const outcome = await inTenant(() => ingest.ingest(inbox(sales, 7), parsed({
            subject: "AW: Angebot A-1",
            cc: ["chef@example.org"],
            attachments: [
                { index: 0, filename: "logo.png", contentType: "image/png", size: 10, inline: true },
                { index: 1, filename: "Angebot A-1.pdf", contentType: "application/pdf", size: 100, inline: false },
                { index: 2, filename: "Plan.dxf", contentType: "application/octet-stream", size: 200, inline: false },
            ],
        })));

        expect(outcome).toBe("created");
        const threads = herp.all("mailThread", TENANT);
        expect(threads).toHaveLength(1);
        expect(threads[0]).toMatchObject({ threadSubject: "Angebot A-1", threadFirstDate: OCT_1, threadLastDate: OCT_1 });

        const mails = herp.all("mail", TENANT);
        expect(mails).toHaveLength(1);
        expect(mails[0]).toMatchObject({
            mailMessageId: "<p1@kunde.example>",
            mailFrom: "kunde@example.org",
            mailFromName: "Max Muster",
            mailReplyTo: [],
            mailTo: ["verkauf@his-print.de"],
            mailCc: ["chef@example.org"],
            mailSubject: "AW: Angebot A-1",
            mailDate: OCT_1,
            mailDirection: "in",
            mailMailbox: sales.hid,
            mailText: "Hallo",
            // The logo of the html is no file the sender attached.
            mailAttachmentNames: "Angebot A-1.pdf, Plan.dxf",
            mailThread: threads[0]!._hid,
            mailAssignment: "open",
            mailImapFolder: "INBOX",
            mailImapUidValidity: UIDVALIDITY,
            mailImapUid: 7,
            mailImapKey: imapKeyOf(sales.hid, "INBOX", UIDVALIDITY, 7),
        });
        expect(mails[0]!.mailStatus).toBeUndefined();
        // The html part is not kept: herp shows the text, the server keeps the message.
        expect(mails[0]!.mailHtml).toBeUndefined();
        expect(mails[0]!.mailParent).toBeUndefined();
    });

    it("keeps the Reply-To addresses, where answers to the mail go", async () => {
        const { herp, sales, ingest } = setup();

        await inTenant(() => ingest.ingest(inbox(sales, 7), parsed({ from: { address: "noreply@shop.example" }, replyTo: ["max@kunde.example", "einkauf@kunde.example"] })));

        expect(herp.all("mail", TENANT)[0]).toMatchObject({ mailFrom: "noreply@shop.example", mailReplyTo: ["max@kunde.example", "einkauf@kunde.example"] });
    });

    it("names no attachments for a mail whose only parts are the pictures of its html", async () => {
        const { herp, sales, ingest } = setup();

        await inTenant(() => ingest.ingest(inbox(sales, 7), parsed({
            attachments: [{ index: 0, filename: "signature.png", contentType: "image/png", size: 10, inline: true }],
        })));

        expect(herp.all("mail", TENANT)[0]!.mailAttachmentNames).toBeUndefined();
    });

    it("stores a place on the server once however often it is read", async () => {
        const { herp, sales, ingest } = setup();

        const first = await inTenant(() => ingest.ingest(inbox(sales, 7), parsed()));
        const writes = herp.writes.length;
        const second = await inTenant(() => ingest.ingest(inbox(sales, 7), parsed()));

        expect([first, second]).toEqual(["created", "kept"]);
        expect(herp.all("mail", TENANT)).toHaveLength(1);
        expect(herp.all("mailThread", TENANT)).toHaveLength(1);
        expect(herp.writes).toHaveLength(writes);
    });

    it("joins the conversation of the mail In-Reply-To names and widens its dates", async () => {
        const { herp, sales, ingest } = setup();
        await inTenant(() => ingest.ingest(sentFolder(sales, 1), parsed({ messageId: "<p1@his-print.de>" })));

        const outcome = await inTenant(() => ingest.ingest(inbox(sales, 2), parsed({
            messageId: "<r1@kunde.example>", inReplyTo: "<p1@his-print.de>", references: ["<p1@his-print.de>"], subject: "Re: Angebot A-1", date: new Date(OCT_2),
        })));

        expect(outcome).toBe("created");
        const parent = mailOf(herp, "<p1@his-print.de>", sales);
        const reply = mailOf(herp, "<r1@kunde.example>", sales);
        expect(reply.mailParent).toBe(parent._hid);
        expect(reply.mailThread).toBe(parent.mailThread);
        const threads = herp.all("mailThread", TENANT);
        expect(threads).toHaveLength(1);
        expect(threads[0]).toMatchObject({ threadSubject: "Angebot A-1", threadFirstDate: OCT_1, threadLastDate: OCT_2 });
    });

    it("takes the mail In-Reply-To names over a newer one of References", async () => {
        const { herp, sales, ingest } = setup();
        await inTenant(() => ingest.ingest(inbox(sales, 1), parsed({ messageId: "<a@kunde.example>" })));
        await inTenant(() => ingest.ingest(inbox(sales, 2), parsed({ messageId: "<b@kunde.example>", inReplyTo: "<a@kunde.example>", date: new Date(OCT_2) })));

        await inTenant(() => ingest.ingest(inbox(sales, 3), parsed({
            messageId: "<c@kunde.example>", inReplyTo: "<a@kunde.example>", references: ["<a@kunde.example>", "<b@kunde.example>"], date: new Date(OCT_3),
        })));

        expect(mailOf(herp, "<c@kunde.example>", sales).mailParent).toBe(mailOf(herp, "<a@kunde.example>", sales)._hid);
    });

    it("falls back to References, the newest stored one first, when In-Reply-To names no stored mail", async () => {
        const { herp, sales, ingest } = setup();
        await inTenant(() => ingest.ingest(inbox(sales, 1), parsed({ messageId: "<a@kunde.example>" })));
        await inTenant(() => ingest.ingest(inbox(sales, 2), parsed({ messageId: "<b@kunde.example>", inReplyTo: "<a@kunde.example>", date: new Date(OCT_2) })));

        // <x> was never stored (sent from elsewhere); <b> is the newest one herp knows.
        await inTenant(() => ingest.ingest(inbox(sales, 3), parsed({
            messageId: "<c@kunde.example>", inReplyTo: "<x@kunde.example>", references: ["<a@kunde.example>", "<b@kunde.example>", "<x@kunde.example>"], date: new Date(OCT_3),
        })));
        // No In-Reply-To at all, as some clients write a reply.
        await inTenant(() => ingest.ingest(inbox(sales, 4), parsed({
            messageId: "<d@kunde.example>", references: ["<a@kunde.example>", "<b@kunde.example>"], date: new Date(OCT_3),
        })));

        const b = mailOf(herp, "<b@kunde.example>", sales);
        expect(mailOf(herp, "<c@kunde.example>", sales)).toMatchObject({ mailParent: b._hid, mailThread: b.mailThread });
        expect(mailOf(herp, "<d@kunde.example>", sales)).toMatchObject({ mailParent: b._hid, mailThread: b.mailThread });
        expect(herp.all("mailThread", TENANT)).toHaveLength(1);
    });

    it("only places a herp-sent mail found in the Sent folder — no second record", async () => {
        const { herp, sales, ingest } = setup();
        const thread = herp.add("mailThread", { threadSubject: "Angebot A-1", threadFirstDate: OCT_1, threadLastDate: OCT_1 }, TENANT);
        const own = herp.add("mail", {
            mailMessageId: "<p1@his-print.de>", mailDirection: "out", mailMailbox: sales.hid, mailThread: thread, mailStatus: "sent", mailAssignment: "none",
        }, TENANT);

        const outcome = await inTenant(() => ingest.ingest(sentFolder(sales, 42), parsed({ messageId: "<p1@his-print.de>" })));

        expect(outcome).toBe("placed");
        expect(herp.all("mail", TENANT)).toHaveLength(1);
        expect(herp.all("mailThread", TENANT)).toHaveLength(1);
        expect(herp.writes).toEqual([{
            op: "update",
            hid: own,
            tenant: TENANT,
            values: { mailImapFolder: "Sent", mailImapUidValidity: UIDVALIDITY, mailImapUid: 42, mailImapKey: imapKeyOf(sales.hid, "Sent", UIDVALIDITY, 42) },
        }]);
    });

    it("moves a mail the server renumbered to its new place instead of storing it again", async () => {
        const { herp, sales, ingest } = setup();
        await inTenant(() => ingest.ingest(inbox(sales, 7), parsed()));

        const outcome = await inTenant(() => ingest.ingest(inbox(sales, 3, "1800000000"), parsed()));

        expect(outcome).toBe("placed");
        expect(herp.all("mail", TENANT)).toHaveLength(1);
        expect(herp.all("mail", TENANT)[0]).toMatchObject({ mailImapUidValidity: "1800000000", mailImapUid: 3, mailImapKey: imapKeyOf(sales.hid, "INBOX", "1800000000", 3) });
    });

    it("stores the same mail in another mailbox as a record of its own in the same conversation", async () => {
        const { herp, sales, office, ingest } = setup();
        await inTenant(() => ingest.ingest(inbox(sales, 1), parsed({ messageId: "<p1@his-print.de>" })));
        await inTenant(() => ingest.ingest(inbox(sales, 2), parsed({ messageId: "<r1@kunde.example>", inReplyTo: "<p1@his-print.de>", date: new Date(OCT_2) })));

        // One reply to two of our addresses.
        const outcome = await inTenant(() => ingest.ingest(inbox(office, 5), parsed({
            messageId: "<r1@kunde.example>", inReplyTo: "<p1@his-print.de>", date: new Date(OCT_2), to: ["verkauf@his-print.de", "info@his-print.de"],
        })));

        expect(outcome).toBe("created");
        const first = mailOf(herp, "<r1@kunde.example>", sales);
        const copy = mailOf(herp, "<r1@kunde.example>", office);
        expect(copy._hid).not.toBe(first._hid);
        expect(copy).toMatchObject({
            mailThread: first.mailThread,
            mailParent: first.mailParent,
            mailAssignment: "open",
            mailImapKey: imapKeyOf(office.hid, "INBOX", UIDVALIDITY, 5),
        });
        expect(herp.all("mailThread", TENANT)).toHaveLength(1);
    });

    it("leaves a reply that already has its parent alone when a copy of the parent arrives in another mailbox", async () => {
        const { herp, sales, office, ingest } = setup();
        await inTenant(() => ingest.ingest(inbox(sales, 1), parsed({ messageId: "<p1@kunde.example>" })));
        await inTenant(() => ingest.ingest(sentFolder(sales, 2), parsed({ messageId: "<r1@his-print.de>", inReplyTo: "<p1@kunde.example>", date: new Date(OCT_2) })));
        const reply = mailOf(herp, "<r1@his-print.de>", sales);
        const parent = reply.mailParent;

        await inTenant(() => ingest.ingest(inbox(office, 1), parsed({ messageId: "<p1@kunde.example>" })));

        expect(herp.get(String(reply._hid))!.mailParent).toBe(parent);
        expect(herp.writes.filter((write) => write.hid === reply._hid && write.op === "update")).toEqual([]);
    });

    it("stores a mail of the Sent folder that herp did not send as sent, with nothing to assign", async () => {
        const { herp, sales, ingest } = setup();

        const outcome = await inTenant(() => ingest.ingest(sentFolder(sales, 9), parsed({
            messageId: "<t1@his-print.de>", from: { address: "verkauf@his-print.de" }, to: ["kunde@example.org"],
        })));

        expect(outcome).toBe("created");
        expect(herp.all("mail", TENANT)[0]).toMatchObject({
            mailDirection: "out",
            mailStatus: "sent",
            mailAssignment: "none",
            mailImapFolder: "Sent",
            mailImapKey: imapKeyOf(sales.hid, "Sent", UIDVALIDITY, 9),
        });
    });

    it("lets a parent that arrives after its replies adopt them and fold their conversation into its own", async () => {
        const { herp, sales, ingest } = setup();
        // The customer's answer is read from the inbox before herp reads its question from the Sent folder.
        await inTenant(() => ingest.ingest(inbox(sales, 2), parsed({ messageId: "<r1@kunde.example>", inReplyTo: "<p1@his-print.de>", subject: "Re: Angebot A-1", date: new Date(OCT_2) })));
        await inTenant(() => ingest.ingest(inbox(sales, 3), parsed({ messageId: "<r2@kunde.example>", inReplyTo: "<r1@kunde.example>", subject: "Re: Angebot A-1", date: new Date(OCT_3) })));
        const orphanThread = mailOf(herp, "<r1@kunde.example>", sales).mailThread;

        const outcome = await inTenant(() => ingest.ingest(sentFolder(sales, 5), parsed({ messageId: "<p1@his-print.de>", date: new Date(OCT_1) })));

        expect(outcome).toBe("created");
        const parent = mailOf(herp, "<p1@his-print.de>", sales);
        const r1 = mailOf(herp, "<r1@kunde.example>", sales);
        const r2 = mailOf(herp, "<r2@kunde.example>", sales);
        expect(parent.mailThread).not.toBe(orphanThread);
        expect(r1).toMatchObject({ mailParent: parent._hid, mailThread: parent.mailThread });
        expect(r2).toMatchObject({ mailParent: r1._hid, mailThread: parent.mailThread });

        const threads = herp.all("mailThread", TENANT);
        expect(threads.map((thread) => thread._hid)).toEqual([parent.mailThread]);
        expect(herp.writes).toContainEqual({ op: "delete", hid: orphanThread, tenant: TENANT, values: {} });
        expect(threads[0]).toMatchObject({ threadFirstDate: OCT_1, threadLastDate: OCT_3 });
    });

    it("keeps the category and the assignees of a conversation it folds away", async () => {
        const { herp, sales, ingest } = setup();
        await inTenant(() => ingest.ingest(inbox(sales, 2), parsed({ messageId: "<r1@kunde.example>", inReplyTo: "<p1@his-print.de>", date: new Date(OCT_2) })));
        const orphanThread = String(mailOf(herp, "<r1@kunde.example>", sales).mailThread);
        const orphan = herp.records.get(orphanThread)!;
        orphan.values = { ...orphan.values, threadCategory: "complaint", threadAssignees: ["Content__system__users.6af57d9dd94f78e5addf4cbf"] };

        await inTenant(() => ingest.ingest(sentFolder(sales, 5), parsed({ messageId: "<p1@his-print.de>", date: new Date(OCT_1) })));

        const threads = herp.all("mailThread", TENANT);
        expect(threads).toHaveLength(1);
        expect(threads[0]).toMatchObject({ threadCategory: "complaint", threadAssignees: ["Content__system__users.6af57d9dd94f78e5addf4cbf"] });
    });

    it("widens the conversation's dates to the reply it adopts", async () => {
        const { herp, sales, ingest } = setup();
        await inTenant(() => ingest.ingest(inbox(sales, 2), parsed({ messageId: "<r1@kunde.example>", inReplyTo: "<p1@his-print.de>", date: new Date(OCT_2) })));

        await inTenant(() => ingest.ingest(sentFolder(sales, 5), parsed({ messageId: "<p1@his-print.de>", date: new Date(OCT_1) })));

        const threads = herp.all("mailThread", TENANT);
        expect(threads).toHaveLength(1);
        expect(threads[0]).toMatchObject({ threadFirstDate: OCT_1, threadLastDate: OCT_2 });
    });

    it("counts a create the unique key refused as kept: another process stored the place a moment earlier", async () => {
        let rival: string | undefined;
        const { herp, sales, ingest } = setup((fake) => ({
            ...fake.content,
            createRaw: async <T extends IValues>(bundle: string, entity: string, content: Omit<T, "_hid">, options?: ReadOptions): Promise<T> => {
                // The other process wins the race between the lookup and the create.
                if (entity === "mail") rival = fake.add("mail", { mailImapKey: (content as Record<string, unknown>).mailImapKey }, TENANT);
                return fake.content.createRaw<T>(bundle, entity, content, options);
            },
        }));

        const outcome = await inTenant(() => ingest.ingest(inbox(sales, 7), parsed()));

        expect(outcome).toBe("kept");
        expect(herp.all("mail", TENANT).map((mail) => mail._hid)).toEqual([rival]);
        expect(herp.writes.filter((write) => write.op === "create" && isHidOfType(write.hid, MAIL_TYPE))).toEqual([]);
    });

    it("passes on a create that failed for another reason than the unique key", async () => {
        const { sales, ingest } = setup((fake) => ({
            ...fake.content,
            createRaw: async <T extends IValues>(bundle: string, entity: string, content: Omit<T, "_hid">, options?: ReadOptions): Promise<T> => {
                if (entity === "mail") throw Object.assign(new Error("Request failed with status code 500"), { response: { status: 500 } });
                return fake.content.createRaw<T>(bundle, entity, content, options);
            },
        }));

        await expect(inTenant(() => ingest.ingest(inbox(sales, 7), parsed()))).rejects.toThrow("status code 500");
    });

    it("cuts a very long body and keeps one up to the limit whole", async () => {
        const { herp, sales, ingest } = setup();
        const limit = 2_000_000;

        await inTenant(() => ingest.ingest(inbox(sales, 7), parsed({ text: "x".repeat(limit + 1) })));
        await inTenant(() => ingest.ingest(inbox(sales, 8), parsed({ messageId: "<p2@kunde.example>", text: "z".repeat(limit) })));

        const long = mailOf(herp, "<p1@kunde.example>", sales);
        expect(long.mailText).toBe(`${"x".repeat(limit)}\n[…]`);
        expect(String(mailOf(herp, "<p2@kunde.example>", sales).mailText)).toHaveLength(limit);
    });

    it("keeps the mail's own text and leaves the quoted history out", async () => {
        const { herp, sales, ingest } = setup();
        const text = "Passt so, bitte drucken.\n\nAm 28.10.2026 um 10:12 schrieb HIS Verkauf <verkauf@his-print.de>:\n> Ihr Angebot A-1";

        await inTenant(() => ingest.ingest(inbox(sales, 7), parsed({ text })));

        expect(mailOf(herp, "<p1@kunde.example>", sales).mailText).toBe("Passt so, bitte drucken.");
    });

    it("dates a mail without a Date header by the time it is read", async () => {
        const { herp, sales, ingest } = setup();
        const before = new Date().toISOString();

        await inTenant(() => ingest.ingest(inbox(sales, 7), parsed({ date: undefined })));

        const date = String(herp.all("mail", TENANT)[0]!.mailDate);
        expect(date >= before && date <= new Date().toISOString()).toBe(true);
        expect(herp.all("mailThread", TENANT)[0]).toMatchObject({ threadFirstDate: date, threadLastDate: date });
    });
});

describe("MailIngest.ingest of copies, races and long chains", () => {

    it("stores a second mail under a Message-ID the inbox already holds as a record of its own in the first one's conversation, leaving the first in its place", async () => {
        const { herp, sales, ingest } = setup();
        await inTenant(() => ingest.ingest(inbox(sales, 7), parsed()));
        const first = mailOf(herp, "<p1@kunde.example>", sales);

        // A sender reusing ids, or one forging them: the same id on another mail, at another UID of the same folder.
        const outcome = await inTenant(() => ingest.ingest(inbox(sales, 8), parsed({
            subject: "Rechnung R-9",
            text: "Bitte zahlen",
            date: new Date(OCT_2),
            attachments: [{ index: 0, filename: "Rechnung R-9.pdf", contentType: "application/pdf", size: 100, inline: false }],
        })));

        expect(outcome).toBe("created");
        const copies = mailsOf(herp, "<p1@kunde.example>");
        expect(copies).toHaveLength(2);
        expect(herp.get(String(first._hid))).toMatchObject({
            mailText: "Hallo",
            mailImapUid: 7,
            mailImapKey: imapKeyOf(sales.hid, "INBOX", UIDVALIDITY, 7),
        });
        expect(herp.writes.filter((write) => write.hid === first._hid && write.op === "update")).toEqual([]);
        expect(copies.find((mail) => mail._hid !== first._hid)).toMatchObject({
            mailSubject: "Rechnung R-9",
            mailAttachmentNames: "Rechnung R-9.pdf",
            mailAssignment: "open",
            mailThread: first.mailThread,
            mailImapUid: 8,
            mailImapKey: imapKeyOf(sales.hid, "INBOX", UIDVALIDITY, 8),
        });
        const threads = herp.all("mailThread", TENANT);
        expect(threads).toHaveLength(1);
        expect(threads[0]).toMatchObject({ threadFirstDate: OCT_1, threadLastDate: OCT_2 });
    });

    it("stores a mail to oneself once each way, whichever of the inbox and the Sent folder is read first", async () => {
        const { herp, sales, ingest } = setup();
        const toSelf = { from: { address: "verkauf@his-print.de" }, to: ["verkauf@his-print.de"] };

        const outcomes = await inTenant(async () => [
            await ingest.ingest(inbox(sales, 1), parsed({ messageId: "<s1@his-print.de>", ...toSelf })),
            await ingest.ingest(sentFolder(sales, 1), parsed({ messageId: "<s1@his-print.de>", ...toSelf })),
            await ingest.ingest(sentFolder(sales, 2), parsed({ messageId: "<s2@his-print.de>", ...toSelf })),
            await ingest.ingest(inbox(sales, 2), parsed({ messageId: "<s2@his-print.de>", ...toSelf })),
        ]);

        expect(outcomes).toEqual(["created", "created", "created", "created"]);
        for (const [messageId, uid] of [["<s1@his-print.de>", 1], ["<s2@his-print.de>", 2]] as const) {
            const copies = mailsOf(herp, messageId);
            expect(copies).toHaveLength(2);
            const came = copies.find((mail) => mail.mailDirection === "in");
            const went = copies.find((mail) => mail.mailDirection === "out");
            expect(came).toMatchObject({ mailAssignment: "open", mailImapKey: imapKeyOf(sales.hid, "INBOX", UIDVALIDITY, uid) });
            expect(went).toMatchObject({
                mailStatus: "sent",
                mailAssignment: "none",
                mailThread: came?.mailThread,
                mailImapKey: imapKeyOf(sales.hid, "Sent", UIDVALIDITY, uid),
            });
        }
        expect(herp.all("mailThread", TENANT)).toHaveLength(2);
    });

    it("still only moves a renumbered mail to its new place when another mailbox holds a copy of it", async () => {
        const { herp, sales, office, ingest } = setup();
        // The copy in the other mailbox is the first one a lookup by Message-ID lists.
        await inTenant(() => ingest.ingest(inbox(office, 5), parsed()));
        await inTenant(() => ingest.ingest(inbox(sales, 7), parsed()));

        const outcome = await inTenant(() => ingest.ingest(inbox(sales, 3, "1800000000"), parsed()));

        expect(outcome).toBe("placed");
        expect(herp.all("mail", TENANT)).toHaveLength(2);
        expect(mailOf(herp, "<p1@kunde.example>", sales)).toMatchObject({
            mailImapUidValidity: "1800000000", mailImapUid: 3, mailImapKey: imapKeyOf(sales.hid, "INBOX", "1800000000", 3),
        });
        expect(mailOf(herp, "<p1@kunde.example>", office)).toMatchObject({
            mailImapUidValidity: UIDVALIDITY, mailImapUid: 5, mailImapKey: imapKeyOf(office.hid, "INBOX", UIDVALIDITY, 5),
        });
    });

    it("places a herp-sent mail found in the Sent folder on its own record, not on the inbox's copy of a mail to oneself", async () => {
        const { herp, sales, ingest } = setup();
        const thread = herp.add("mailThread", { threadSubject: "Angebot A-1", threadFirstDate: OCT_1, threadLastDate: OCT_1 }, TENANT);
        // herp sent the mail to its own address; the inbox's copy was read already and is listed first.
        const received = herp.add("mail", {
            mailMessageId: "<p1@his-print.de>", mailDirection: "in", mailMailbox: sales.hid, mailThread: thread, mailAssignment: "open",
            mailImapFolder: "INBOX", mailImapUidValidity: UIDVALIDITY, mailImapUid: 4, mailImapKey: imapKeyOf(sales.hid, "INBOX", UIDVALIDITY, 4),
        }, TENANT);
        const own = herp.add("mail", {
            mailMessageId: "<p1@his-print.de>", mailDirection: "out", mailMailbox: sales.hid, mailThread: thread, mailStatus: "sent", mailAssignment: "none",
        }, TENANT);

        const outcome = await inTenant(() => ingest.ingest(sentFolder(sales, 42), parsed({ messageId: "<p1@his-print.de>" })));

        expect(outcome).toBe("placed");
        expect(herp.all("mail", TENANT)).toHaveLength(2);
        expect(herp.get(own)).toMatchObject({ mailImapFolder: "Sent", mailImapUid: 42, mailImapKey: imapKeyOf(sales.hid, "Sent", UIDVALIDITY, 42) });
        expect(herp.get(received)).toMatchObject({ mailImapFolder: "INBOX", mailImapUid: 4, mailImapKey: imapKeyOf(sales.hid, "INBOX", UIDVALIDITY, 4) });
    });

    it("keeps one mail that two mailboxes read at the same moment in one conversation", async () => {
        const { herp, sales, office, ingest } = setup((fake) => ({
            ...fake.content,
            createRaw: async <T extends IValues>(bundle: string, entity: string, content: Omit<T, "_hid">, options?: ReadOptions): Promise<T> => {
                // A slow core: the other watcher's lookup would fit in between the lookup and the create.
                await new Promise<void>((resolve) => setTimeout(resolve, 5));
                return fake.content.createRaw<T>(bundle, entity, content, options);
            },
        }));
        const toBoth = { to: ["verkauf@his-print.de", "info@his-print.de"] };

        const outcomes = await inTenant(() => Promise.all([
            ingest.ingest(inbox(sales, 1), parsed(toBoth)),
            ingest.ingest(inbox(office, 1), parsed(toBoth)),
        ]));

        expect(outcomes).toEqual(["created", "created"]);
        const threads = herp.all("mailThread", TENANT);
        expect(threads).toHaveLength(1);
        expect(mailOf(herp, "<p1@kunde.example>", sales).mailThread).toBe(threads[0]!._hid);
        expect(mailOf(herp, "<p1@kunde.example>", office).mailThread).toBe(threads[0]!._hid);
        // The second store found the first copy: no conversation was started only to be folded away.
        expect(herp.writes.filter((write) => write.op === "create" && isHidOfType(write.hid, contentTypeOf("email", "mailThread")))).toHaveLength(1);
    });

    it("folds copies that two processes left in two conversations into the one with the smallest hid when a third copy is stored", async () => {
        const { herp, sales, office, ingest } = setup();
        const support = readMailbox(herp.get(herp.add("mailbox", {
            mailboxKey: "support", mailboxActive: true, mailboxReceive: true, mailboxAddress: "support@his-print.de", mailboxImapHost: "imap.his",
        }, TENANT))!);
        const smaller = herp.add("mailThread", { threadSubject: "Angebot A-1", threadFirstDate: OCT_1, threadLastDate: OCT_1 }, TENANT);
        const larger = herp.add("mailThread", { threadSubject: "Angebot A-1", threadFirstDate: OCT_1, threadLastDate: OCT_1 }, TENANT);
        // Each process stored its copy in a conversation of its own; the one in the larger hid is listed first.
        const storeCopy = (mailbox: IMailbox, thread: string) => herp.add("mail", {
            mailMessageId: "<p1@kunde.example>", mailDirection: "in", mailMailbox: mailbox.hid, mailThread: thread, mailDate: OCT_1, mailAssignment: "open",
            mailImapFolder: "INBOX", mailImapUidValidity: UIDVALIDITY, mailImapUid: 1, mailImapKey: imapKeyOf(mailbox.hid, "INBOX", UIDVALIDITY, 1),
        }, TENANT);
        storeCopy(sales, larger);
        storeCopy(office, smaller);

        const outcome = await inTenant(() => ingest.ingest(inbox(support, 1), parsed()));

        expect(outcome).toBe("created");
        expect(mailsOf(herp, "<p1@kunde.example>").map((mail) => [mail.mailMailbox, mail.mailThread])).toEqual([
            [sales.hid, smaller],
            [office.hid, smaller],
            [support.hid, smaller],
        ]);
        expect(herp.all("mailThread", TENANT).map((thread) => thread._hid)).toEqual([smaller]);
        expect(herp.writes).toContainEqual({ op: "delete", hid: larger, tenant: TENANT, values: {} });
    });

    it("finishes a fold that stopped halfway when the parent's place is read again", async () => {
        const { herp, sales, ingest } = setup();
        await inTenant(() => ingest.ingest(inbox(sales, 1), parsed()));
        const parent = mailOf(herp, "<p1@kunde.example>", sales);
        // The run that adopted the reply stopped before it moved the reply's conversation: the reply is
        // linked to its parent but still sits, with the answer to it, in the conversation it started.
        const stray = herp.add("mailThread", { threadSubject: "Angebot A-1", threadFirstDate: OCT_2, threadLastDate: OCT_3 }, TENANT);
        const reply = herp.add("mail", {
            mailMessageId: "<r1@his-print.de>", mailInReplyTo: "<p1@kunde.example>", mailReferences: ["<p1@kunde.example>"],
            mailDirection: "out", mailMailbox: sales.hid, mailParent: parent._hid, mailThread: stray, mailDate: OCT_2,
        }, TENANT);
        const answer = herp.add("mail", {
            mailMessageId: "<r2@kunde.example>", mailInReplyTo: "<r1@his-print.de>", mailReferences: ["<p1@kunde.example>", "<r1@his-print.de>"],
            mailDirection: "in", mailMailbox: sales.hid, mailParent: reply, mailThread: stray, mailDate: OCT_3,
        }, TENANT);

        const outcome = await inTenant(() => ingest.ingest(inbox(sales, 1), parsed()));

        expect(outcome).toBe("kept");
        expect(herp.get(reply)).toMatchObject({ mailParent: parent._hid, mailThread: parent.mailThread });
        expect(herp.get(answer)).toMatchObject({ mailParent: reply, mailThread: parent.mailThread });
        const threads = herp.all("mailThread", TENANT);
        expect(threads.map((thread) => thread._hid)).toEqual([parent.mailThread]);
        expect(threads[0]).toMatchObject({ threadFirstDate: OCT_1, threadLastDate: OCT_3 });
        expect(herp.writes).toContainEqual({ op: "delete", hid: stray, tenant: TENANT, values: {} });
    });

    it("looks up only the 20 nearest ancestors of a mail with 300 References", async () => {
        const asked: string[][] = [];
        const { herp, sales, ingest } = setup((fake) => lookups(fake, asked));
        const chain = Array.from({ length: 300 }, (_, index) => `<c${index}@kunde.example>`);
        await inTenant(() => ingest.ingest(inbox(sales, 1), parsed({ messageId: chain[290] })));
        asked.length = 0;

        await inTenant(() => ingest.ingest(inbox(sales, 2), parsed({
            messageId: "<c300@kunde.example>", inReplyTo: chain[299], references: chain, date: new Date(OCT_2),
        })));

        const nearest = chain.slice(-20).reverse();
        expect(asked).toContainEqual(nearest);
        expect(asked.every((ids) => ids.length <= 25)).toBe(true);
        expect(new Set(asked.flat())).toEqual(new Set(["<c300@kunde.example>", ...nearest]));
        expect(mailOf(herp, "<c300@kunde.example>", sales).mailParent).toBe(mailOf(herp, chain[290]!, sales)._hid);
    });

    it("asks the core for mails under many Message-IDs in slices of at most 25 ids and finds them in every slice", async () => {
        const asked: string[][] = [];
        const herp = new FakeHerp();
        const source = new HerpMailSource(lookups(herp, asked), herp.rest);
        const ids = Array.from({ length: 60 }, (_, index) => `<m${index}@kunde.example>`);
        for (const index of [0, 30, 59]) herp.add("mail", { mailMessageId: ids[index] }, TENANT);

        const found = await inTenant(() => source.mailsByMessageIds(ids));

        expect(asked).toEqual([ids.slice(0, 25), ids.slice(25, 50), ids.slice(50)]);
        expect(found.map((mail) => mail.messageId)).toEqual([ids[0], ids[30], ids[59]]);
    });
});

describe("MailIngest.ingest — tags and the import rule", () => {

    it("writes the tags of the server on a new mail, and on a herp-sent mail it only places", async () => {
        const { herp, sales, ingest } = setup();
        const own = herp.add("mail", { mailMessageId: "<p1@his-print.de>", mailDirection: "out", mailMailbox: sales.hid, mailStatus: "sent" }, TENANT);

        await inTenant(() => ingest.ingest(inbox(sales, 7), parsed(), { tags: ["Rechnung"] }));
        const placed = await inTenant(() => ingest.ingest(sentFolder(sales, 3), parsed({ messageId: "<p1@his-print.de>" }), { tags: ["herp"] }));

        expect(mailOf(herp, "<p1@kunde.example>", sales).mailTags).toEqual(["Rechnung"]);
        expect(placed).toBe("placed");
        expect(herp.get(own)?.mailTags).toEqual(["herp"]);
    });

    it("writes no tags without being told any", async () => {
        const { herp, sales, ingest } = setup();

        await inTenant(() => ingest.ingest(inbox(sales, 7), parsed()));

        expect(mailOf(herp, "<p1@kunde.example>", sales).mailTags).toBeUndefined();
    });

    it("finds the tags only for a mail it writes, and stores the mail without them when they cannot be found", async () => {
        const { herp, sales, ingest } = setup();
        const asked: string[] = [];
        const tagsOf = (name: string, tags: string[] | undefined) => () => {
            asked.push(name);
            return Promise.resolve(tags);
        };

        await inTenant(() => ingest.ingest(inbox(sales, 7), parsed(), { tagsOf: tagsOf("new", ["rechnung"]) }));
        const kept = await inTenant(() => ingest.ingest(inbox(sales, 7), parsed(), { tagsOf: tagsOf("kept", ["herp"]) }));
        const skipped = await inTenant(() => ingest.ingest(sentFolder(sales, 1), parsed({ messageId: "<private@his-print.de>", inReplyTo: "<x@privat.example>" }), {
            onlyKnownConversation: true, tagsOf: tagsOf("skipped", ["herp"]),
        }));
        await inTenant(() => ingest.ingest(inbox(sales, 8), parsed({ messageId: "<p2@kunde.example>" }), { tagsOf: tagsOf("failed", undefined) }));

        expect([kept, skipped]).toEqual(["kept", "skipped"]);
        expect(asked).toEqual(["new", "failed"]);
        expect(mailOf(herp, "<p1@kunde.example>", sales).mailTags).toEqual(["rechnung"]);
        expect(mailOf(herp, "<p2@kunde.example>", sales).mailTags).toBeUndefined();
    });

    it("skips a mail asked to come in only into a known conversation when herp has none for it, and starts no conversation", async () => {
        const { herp, sales, ingest } = setup();

        const outcome = await inTenant(() => ingest.ingest(sentFolder(sales, 1), parsed({ messageId: "<private@his-print.de>", inReplyTo: "<x@privat.example>" }), { onlyKnownConversation: true }));

        expect(outcome).toBe("skipped");
        expect(herp.all("mail", TENANT)).toEqual([]);
        expect(herp.all("mailThread", TENANT)).toEqual([]);
        expect(herp.writes).toEqual([]);
    });

    it("stores such a mail when herp has the mail it answers, or a copy of it from another mailbox", async () => {
        const { herp, sales, office, ingest } = setup();
        await inTenant(() => ingest.ingest(inbox(sales, 1), parsed({ messageId: "<a@kunde.example>" })));
        await inTenant(() => ingest.ingest(inbox(office, 1), parsed({ messageId: "<both@kunde.example>" })));

        const reply = await inTenant(() => ingest.ingest(sentFolder(sales, 1), parsed({ messageId: "<r@his-print.de>", inReplyTo: "<a@kunde.example>", date: new Date(OCT_2) }), { onlyKnownConversation: true }));
        const copy = await inTenant(() => ingest.ingest(sentFolder(sales, 2), parsed({ messageId: "<both@kunde.example>" }), { onlyKnownConversation: true }));

        expect([reply, copy]).toEqual(["created", "created"]);
        expect(mailOf(herp, "<r@his-print.de>", sales).mailThread).toBe(mailOf(herp, "<a@kunde.example>", sales).mailThread);
        expect(mailOf(herp, "<both@kunde.example>", sales).mailThread).toBe(mailOf(herp, "<both@kunde.example>", office).mailThread);
    });

    it("places a herp-sent mail asked to come in only into a known conversation: it is its own copy", async () => {
        const { herp, sales, ingest } = setup();
        herp.add("mail", { mailMessageId: "<p1@his-print.de>", mailDirection: "out", mailMailbox: sales.hid, mailStatus: "sent" }, TENANT);

        expect(await inTenant(() => ingest.ingest(sentFolder(sales, 9), parsed({ messageId: "<p1@his-print.de>" }), { onlyKnownConversation: true }))).toBe("placed");
    });
});

describe("MailIngest — removed conversations and the tenant's queue", () => {

    it("starts a new conversation for a reply whose parent's conversation was removed, and keeps the parent", async () => {
        const { herp, sales, ingest } = setup();
        await inTenant(() => ingest.ingest(inbox(sales, 1), parsed()));
        const parent = mailOf(herp, "<p1@kunde.example>", sales);
        const removed = String(parent.mailThread);
        // The cleanup soft-deletes the conversation; the parent mail is still listed here.
        herp.softDelete(removed);

        const outcome = await inTenant(() => ingest.ingest(inbox(sales, 2), parsed({
            messageId: "<r1@his-print.de>", inReplyTo: "<p1@kunde.example>", references: ["<p1@kunde.example>"], subject: "Re: Angebot A-1", date: new Date(OCT_2),
        })));

        expect(outcome).toBe("created");
        const reply = mailOf(herp, "<r1@his-print.de>", sales);
        expect(reply.mailParent).toBe(parent._hid);
        expect(reply.mailThread).not.toBe(removed);
        expect(herp.get(String(reply.mailThread))).toMatchObject({ threadSubject: "Angebot A-1", threadFirstDate: OCT_2, threadLastDate: OCT_2 });
        expect(herp.get(String(reply.mailThread))?.deleted).toBeUndefined();
        // The removed conversation stays removed and gets nothing.
        expect(herp.get(removed)).toMatchObject({ deleted: true, threadLastDate: OCT_1 });
    });

    it("starts a new conversation for a reply whose parent's conversation is gone", async () => {
        const { herp, sales, ingest } = setup();
        await inTenant(() => ingest.ingest(inbox(sales, 1), parsed()));
        const parent = mailOf(herp, "<p1@kunde.example>", sales);
        herp.records.delete(String(parent.mailThread));

        await inTenant(() => ingest.ingest(inbox(sales, 2), parsed({ messageId: "<r1@kunde.example>", inReplyTo: "<p1@kunde.example>", date: new Date(OCT_2) })));

        const reply = mailOf(herp, "<r1@kunde.example>", sales);
        expect(reply.mailParent).toBe(parent._hid);
        expect(herp.all("mailThread", TENANT).map((thread) => thread._hid)).toEqual([reply.mailThread]);
    });

    it("does not put a copy into the removed conversation of the first copy, and does not fold its new one away", async () => {
        const { herp, sales, office, ingest } = setup();
        const toBoth = { to: ["verkauf@his-print.de", "info@his-print.de"] };
        await inTenant(() => ingest.ingest(inbox(sales, 1), parsed(toBoth)));
        const removed = String(mailOf(herp, "<p1@kunde.example>", sales).mailThread);
        herp.softDelete(removed);

        expect(await inTenant(() => ingest.ingest(inbox(office, 1), parsed(toBoth)))).toBe("created");

        const copy = mailOf(herp, "<p1@kunde.example>", office);
        expect(copy.mailThread).not.toBe(removed);
        // The removed conversation has the smaller hid, still the new one is kept.
        expect(String(copy.mailThread) > removed).toBe(true);
        expect(herp.get(String(copy.mailThread))?.deleted).toBeUndefined();
        expect(mailOf(herp, "<p1@kunde.example>", sales).mailThread).toBe(removed);
        expect(herp.writes.filter((write) => write.op === "delete")).toEqual([]);
    });

    it("runs exclusive work after the stores before it, and the stores after it wait for it", async () => {
        const { herp, sales, ingest } = setup((fake) => ({
            ...fake.content,
            createRaw: async <T extends IValues>(bundle: string, entity: string, content: Omit<T, "_hid">, options?: ReadOptions): Promise<T> => {
                // A slow core: without the queue the exclusive work would run in between.
                await new Promise<void>((resolve) => setTimeout(resolve, 5));
                return fake.content.createRaw<T>(bundle, entity, content, options);
            },
        }));
        const order: string[] = [];

        await inTenant(() => Promise.all([
            ingest.ingest(inbox(sales, 1), parsed()).then(() => order.push("first store")),
            ingest.exclusive(async () => {
                order.push(`exclusive sees ${herp.all("mail", TENANT).length} mail`);
                await new Promise<void>((resolve) => setTimeout(resolve, 10));
                order.push(`exclusive ends with ${herp.all("mail", TENANT).length} mail`);
            }),
            ingest.ingest(inbox(sales, 2), parsed({ messageId: "<p2@kunde.example>" })).then(() => order.push("second store")),
        ]));

        expect(order).toEqual(["first store", "exclusive sees 1 mail", "exclusive ends with 1 mail", "second store"]);
    });

    it("hands back the exclusive work's result or error, and a failure does not stop the queue", async () => {
        const { herp, sales, ingest } = setup();

        await expect(inTenant(() => ingest.exclusive(async () => { throw new Error("broken"); }))).rejects.toThrow("broken");
        expect(await inTenant(() => ingest.exclusive(async () => 42))).toBe(42);
        expect(await inTenant(() => ingest.ingest(inbox(sales, 1), parsed()))).toBe("created");
        expect(herp.all("mail", TENANT)).toHaveLength(1);
    });

    it("keeps the queues of tenants apart: work of another tenant does not wait", async () => {
        const { sales, ingest } = setup((fake) => ({
            ...fake.content,
            createRaw: async <T extends IValues>(bundle: string, entity: string, content: Omit<T, "_hid">, options?: ReadOptions): Promise<T> => {
                await new Promise<void>((resolve) => setTimeout(resolve, 20));
                return fake.content.createRaw<T>(bundle, entity, content, options);
            },
        }));
        const order: string[] = [];

        await Promise.all([
            inTenant(() => ingest.ingest(inbox(sales, 1), parsed())).then(() => order.push("store")),
            runInTenant(OTHER_TENANT, () => ingest.exclusive(async () => { order.push("other tenant"); })),
        ]);

        expect(order).toEqual(["other tenant", "store"]);
    });
});
