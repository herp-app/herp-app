import { describe, expect, it } from "@jest/globals";
import type { MailComposerOptions, SMTPTransportOptions } from "nodemailer";
import type { IMailTransport, ISentFolder } from "./mailService.js";
import type { IFieldValues, IMailbox } from "./herpSource.js";
import type { IMailTemplate } from "../template/types.js";
import { runInTenant } from "herp-connect";
import { isHidOfType } from "herp-types";
import { HerpMailSource, MAIL_TYPE } from "./herpSource.js";
import { MailService } from "./mailService.js";
import { FakeHerp } from "../testing/fakeHerp.js";

/**
 * @file Specs of sending one mail end to end against an in-memory herp and a
 * recording transport: sent over the mailbox's send account, stored before it
 * goes out (with its own text only — a reply's quote goes out, but is not
 * stored), threaded as a reply, sent once however often the node runs, failed
 * with the server's reason, copied into the Sent folder as the bytes that went
 * out — and the preview with its images inlined. A mail is drawn in its
 * tenant's frame, signed with the tenant's and the sending user's records.
 * A reply to a removed mail, or into a removed conversation, starts a new
 * conversation and keeps its reply headers. A sent mail links the record
 * handed in as data and is then assigned; without one, with a mail of this app
 * as data, or when the send fails it links nothing. A link the core refuses
 * is a warning, a re-run keeps the links and the assignment that are stored,
 * and a conversation started for a mail that could not be stored is removed.
 */

const TENANT = "Content__system__tenants.6adbdd2b3c4f5a6b7c8d9e0f";

const offerMail: IMailTemplate = {
    subject: "Ihr Angebot {{context(record:/number;)}}",
    preheader: "Gültig bis Freitag",
    styles: { cta: { background: "#0a5", color: "#fff" } },
    blocks: [
        { type: "image", asset: "Content__system__assets.logo", width: 40 },
        { type: "text", slot: "intro", value: "Guten Tag {{context(record:/customer;)}}," },
        { type: "button", style: "cta", label: "Ansehen", href: "https://example.org/{{context(record:/number;)}}" },
    ],
};

/** The bytes the recording transport says went out. */
const RAW = Buffer.from("Message-ID: <x@his-print.de>\r\n\r\nHallo");

/** A recording transport; `fail` makes the next send fail like an SMTP server refusing. */
function transport(fail?: { code: string; responseCode: number; response: string } | Error) {
    const sent: Array<{ options: SMTPTransportOptions; message: MailComposerOptions }> = [];
    const send: IMailTransport = {
        async send(options, message) {
            sent.push({ options, message });
            await new Promise((resolve) => setTimeout(resolve, 5));
            if (fail instanceof Error) throw fail;
            if (fail) throw Object.assign(new Error(fail.response), fail);
            return { accepted: ["kunde@example.org"], rejected: [], response: "250 2.0.0 Ok: queued", raw: RAW };
        },
    };
    return { sent, send };
}

/** A recording Sent folder; `refuse` makes the server turn the copy down. */
function sentFolder(refuse?: string) {
    const appended: Array<{ mailbox: IMailbox; raw: Buffer }> = [];
    const folder: ISentFolder = {
        async append(mailbox, raw) {
            if (refuse) throw new Error(refuse);
            appended.push({ mailbox, raw });
            return { folder: "Sent", uidValidity: "1700000000", uid: 42 };
        },
    };
    return { appended, folder };
}

function setup(fail?: Parameters<typeof transport>[0], options: { mailbox?: Record<string, unknown>; refuseCopy?: string } = {}) {
    const herp = new FakeHerp();
    herp.add("emailTemplate", { templateKey: "offerMail", templateActive: true, templateDocument: JSON.stringify(offerMail) }, TENANT);
    const account = herp.add("sendAccount", {
        sendAccountName: "Company server", sendAccountHost: "mail.his", sendAccountSecurity: "starttls", sendAccountUser: "verkauf", sendAccountPassword: "geheim",
    }, TENANT);
    const mailbox = herp.add("mailbox", {
        mailboxKey: "sales", mailboxActive: true, mailboxAddress: "Verkauf@his-print.de", mailboxSenderName: "HIS Verkauf",
        mailboxSendAccount: account, mailboxSaveToSent: true,
        ...options.mailbox,
    }, TENANT);
    herp.assets.set("logo", { filename: "logo.png", mimeType: "image/png", data: Buffer.from("PNG") });
    herp.assets.set("offer", { filename: "Angebot A-1.pdf", mimeType: "application/pdf", data: Buffer.from("%PDF") });
    const { sent, send } = transport(fail);
    const { appended, folder } = sentFolder(options.refuseCopy);
    const service = new MailService(new HerpMailSource(herp.content, herp.rest), send, undefined, folder);
    return { herp, account, mailbox, sent, appended, service };
}

/** A mailbox that also reads its server. */
const IMAP = { mailboxImapHost: "imap.his", mailboxImapSecurity: "tls", mailboxUser: "verkauf", mailboxPassword: "geheim" };

const request = {
    template: { key: "offerMail" },
    mailboxKey: "sales",
    to: "Max Muster <kunde@example.org>",
    data: { number: "A-1", customer: "Max Muster" },
    attachments: ["Content__system__assets.offer"],
    idempotencyKey: "job-1:send",
    caller: "Content__system__users.6adbdd2b3c4f5a6b7c8d9e10",
    tenant: TENANT,
};

/** As the SDK runs a node's handler: in the job's tenant. */
const inJob = <T>(work: () => Promise<T>) => runInTenant(TENANT, work);

describe("MailService.send", () => {

    it("stores the mail, sends it from the mailbox over its send account and marks it sent — all in the job's tenant", async () => {
        const { herp, mailbox, sent, service } = setup();

        const result = await inJob(() => service.send(request));

        expect(sent).toHaveLength(1);
        const { options, message } = sent[0]!;
        expect(options).toMatchObject({ host: "mail.his", auth: { user: "verkauf", pass: "geheim" }, name: "his-print.de" });
        expect(message).toMatchObject({
            from: { name: "HIS Verkauf", address: "verkauf@his-print.de" },
            to: [{ name: "Max Muster", address: "kunde@example.org" }],
            subject: "Ihr Angebot A-1",
            messageId: result.messageId,
        });
        // The CID logo first, then the files.
        expect((message.attachments ?? []).map((attachment) => attachment.filename)).toEqual(["image1.png", "Angebot A-1.pdf"]);
        expect(String(message.html)).toContain(`src="cid:`);
        expect(String(message.text)).toContain("Guten Tag Max Muster,");

        const stored = herp.get(result.mail)!;
        expect(stored).toMatchObject({
            mailMessageId: result.messageId, mailDirection: "out", mailMailbox: mailbox, mailThread: result.thread,
            mailTo: ["kunde@example.org"], mailStatus: "sent", mailSendResult: "250 2.0.0 Ok: queued", mailAssignment: "none",
            mailAttachments: ["Content__system__assets.offer"],
        });
        expect(herp.get(result.thread)).toMatchObject({ threadSubject: "Ihr Angebot A-1" });
        // Stored as `sending` before it went out; every write in the job's tenant, naming its user.
        expect(herp.writes.find((write) => write.hid === result.mail && write.op === "create")?.values.mailStatus).toBe("sending");
        expect(herp.writes.every((write) => write.tenant === TENANT && write.values.updatedBy === request.caller)).toBe(true);
        expect(result).toMatchObject({ accepted: ["kunde@example.org"], rejected: [] });
    });

    it("threads a reply under its parent and hands the template the parent as scope", async () => {
        const { herp, service } = setup();
        const thread = herp.add("mailThread", { threadSubject: "Anfrage Flyer" }, TENANT);
        const parent = herp.add("mail", {
            mailMessageId: "<b@kunde.de>", mailReferences: ["<a@kunde.de>"], mailSubject: "Anfrage Flyer", mailThread: thread, mailDirection: "in",
        }, TENANT);
        herp.add("emailTemplate", {
            templateKey: "reply", templateActive: true,
            templateDocument: JSON.stringify({ subject: "Re: {{context(parent:/mailSubject;)}}", blocks: [{ type: "text", value: "Danke!" }] }),
        }, TENANT);

        const result = await inJob(() => service.send({ ...request, template: { key: "reply" }, parent, attachments: [] }));

        expect(result.thread).toBe(thread);
        expect(herp.get(result.mail)).toMatchObject({
            mailParent: parent, mailInReplyTo: "<b@kunde.de>", mailReferences: ["<a@kunde.de>", "<b@kunde.de>"], mailSubject: "Re: Anfrage Flyer",
        });
    });

    it("sends a reply with the answered mail quoted, and stores only its own text", async () => {
        const { herp, sent, service } = setup();
        const thread = herp.add("mailThread", { threadSubject: "Anfrage Flyer" }, TENANT);
        const parent = herp.add("mail", {
            mailMessageId: "<b@kunde.de>", mailSubject: "Anfrage Flyer", mailThread: thread, mailDirection: "in", mailDate: "2026-11-02T09:00:00.000Z",
            mailFrom: "kunde@example.org", mailFromName: "Max Muster", mailText: "Hallo,\nich brauche 500 Flyer.",
        }, TENANT);

        // No "reply" template in any tenant: the built-in one.
        const result = await inJob(() => service.send({
            ...request, template: { key: "reply" }, parent, attachments: [], data: undefined,
            scopes: { reply: { subject: "Re: Anfrage Flyer", text: "Guten Tag,\ngern machen wir ein Angebot." } },
        }));

        const wire = String(sent[0]?.message.text);
        // English has no translation here, so the date reads in herp's default pattern dd.MM.yyyy.
        expect(wire).toContain("Guten Tag,\ngern machen wir ein Angebot.\n\nOn 02.11.2026, Max Muster <kunde@example.org> wrote:");
        expect(wire).toContain("ich brauche 500 Flyer.");
        const stored = herp.get(result.mail)!;
        expect(stored.mailText).toBe("Guten Tag,\ngern machen wir ein Angebot.");
        expect(stored.mailSubject).toBe("Re: Anfrage Flyer");
        // The html stays whole, as it went out.
        expect(String(stored.mailHtml)).toContain("ich brauche 500 Flyer.");
    });

    it.each([
        ["the answered mail was removed", { mail: true, thread: false }],
        ["the answered mail's conversation was removed", { mail: false, thread: true }],
    ])("starts a new conversation for a reply when %s, and still threads it by its headers", async (_name, removed) => {
        const { herp, sent, service } = setup();
        const thread = herp.add("mailThread", { threadSubject: "Anfrage Flyer" }, TENANT);
        const parent = herp.add("mail", {
            mailMessageId: "<b@kunde.de>", mailReferences: ["<a@kunde.de>"], mailSubject: "Anfrage Flyer", mailThread: thread, mailDirection: "in",
        }, TENANT);
        // Removed the way the cleanup does it: a read by hid still finds the record.
        if (removed.mail) herp.softDelete(parent);
        if (removed.thread) herp.softDelete(thread);

        const result = await inJob(() => service.send({ ...request, parent, attachments: [] }));

        expect(result.thread).not.toBe(thread);
        expect(herp.get(result.thread)).toMatchObject({ threadSubject: "Ihr Angebot A-1" });
        expect(herp.get(result.thread)?.deleted).toBeUndefined();
        expect(herp.get(result.mail)).toMatchObject({
            mailThread: result.thread, mailParent: parent, mailInReplyTo: "<b@kunde.de>", mailReferences: ["<a@kunde.de>", "<b@kunde.de>"],
        });
        expect(sent[0]?.message).toMatchObject({ inReplyTo: "<b@kunde.de>", references: ["<a@kunde.de>", "<b@kunde.de>"] });
        // Nothing was written into the removed conversation.
        expect(herp.writes.some((write) => write.hid === thread)).toBe(false);
    });

    it("stores the text of a mail without a quote whole", async () => {
        const { herp, sent, service } = setup();

        const result = await inJob(() => service.send(request));

        expect(herp.get(result.mail)?.mailText).toBe(String(sent[0]?.message.text));
        expect(herp.get(result.mail)?.mailText).toContain("Guten Tag Max Muster,");
    });

    it("sends nothing twice when the node runs again after a reclaim", async () => {
        const { herp, sent, service } = setup();

        const first = await inJob(() => service.send(request));
        const second = await inJob(() => service.send(request));

        expect(sent).toHaveLength(1);
        expect(second).toMatchObject({ mail: first.mail, thread: first.thread, messageId: first.messageId });
        expect([...herp.records.keys()].filter((hid) => isHidOfType(hid, MAIL_TYPE)).length).toBe(1);
    });

    it("waits for a send of the same run still in flight instead of sending a second time", async () => {
        const { sent, service } = setup();

        const [first, second] = await inJob(() => Promise.all([service.send(request), service.send(request)]));

        expect(sent).toHaveLength(1);
        expect(second?.mail).toBe(first?.mail);
    });

    it("sends again, under the same Message-ID, a mail a crash left at sending", async () => {
        const { herp, sent, service } = setup();
        const first = await inJob(() => service.send(request));
        herp.get(first.mail)!.mailStatus = "sending";

        const again = await inJob(() => service.send(request));

        expect(sent).toHaveLength(2);
        expect(sent[1]?.message.messageId).toBe(first.messageId);
        expect(again.mail).toBe(first.mail);
        expect(herp.get(first.mail)?.mailStatus).toBe("sent");
    });

    it("marks the mail failed with the server's reason and fails", async () => {
        const { herp, service } = setup({ code: "EENVELOPE", responseCode: 550, response: "550 5.1.1 User unknown" });

        await expect(inJob(() => service.send(request))).rejects.toThrow("Sending failed: EENVELOPE 550 550 5.1.1 User unknown");

        const mail = [...herp.records.values()].find((record) => isHidOfType(record.values._hid, MAIL_TYPE));
        expect(mail?.values).toMatchObject({ mailStatus: "failed", mailSendResult: "EENVELOPE 550 550 5.1.1 User unknown" });
    });

    it("names each address's reason when the server refused the connection on all of them", async () => {
        // What Node and nodemailer raise when nothing listens on localhost: no message of its own.
        const refused = Object.assign(new AggregateError([
            new Error("connect ECONNREFUSED ::1:1025"),
            new Error("connect ECONNREFUSED 127.0.0.1:1025"),
        ], ""), { code: "ESOCKET" });
        const { herp, service } = setup(refused);

        await expect(inJob(() => service.send(request))).rejects.toThrow("Sending failed: ESOCKET connect ECONNREFUSED ::1:1025, connect ECONNREFUSED 127.0.0.1:1025");

        const mail = [...herp.records.values()].find((record) => isHidOfType(record.values._hid, MAIL_TYPE));
        expect(mail?.values).toMatchObject({ mailStatus: "failed", mailSendResult: "ESOCKET connect ECONNREFUSED ::1:1025, connect ECONNREFUSED 127.0.0.1:1025" });
    });

    it("refuses before writing anything: no recipient, an unknown mailbox, missing data, an unreadable attachment", async () => {
        const { herp, sent, service } = setup();

        await expect(inJob(() => service.send({ ...request, to: undefined }))).rejects.toThrow("The e-mail has no recipient");
        await expect(inJob(() => service.send({ ...request, mailboxKey: "support" }))).rejects.toThrow('No active mailbox "support" in this tenant');
        // Outside the job's tenant there is no such mailbox — it is never taken from another tenant.
        await expect(service.send(request)).rejects.toThrow('No active mailbox "sales" in this tenant');
        await expect(inJob(() => service.send({ ...request, attachments: ["Content__system__assets.gone"] })))
            .rejects.toThrow(/The attachment Content__system__assets.gone could not be read/);

        expect(sent).toHaveLength(0);
        expect(herp.writes.filter((write) => isHidOfType(write.hid, MAIL_TYPE))).toHaveLength(0);
    });

    it("refuses a mailbox key two mailboxes share", async () => {
        const { herp, service } = setup();
        herp.add("mailbox", { mailboxKey: "sales", mailboxActive: true, mailboxAddress: "b@his-print.de" }, TENANT);

        await expect(inJob(() => service.send(request))).rejects.toThrow('Mailbox key "sales" is ambiguous in this tenant');
    });

    it("fails instead of skipping when a used key comes back with other recipients", async () => {
        const { sent, service } = setup();
        await inJob(() => service.send(request));

        // A While loop re-run from its first pass after a reclaim: same key, another record.
        await expect(inJob(() => service.send({ ...request, to: "other@example.org" }))).rejects.toThrow(/is no re-run of it/);
        expect(sent).toHaveLength(1);
    });

    it("refuses a mailbox without a send account before writing anything", async () => {
        const { herp, sent, service } = setup(undefined, { mailbox: { mailboxSendAccount: undefined } });

        await expect(inJob(() => service.send(request))).rejects.toThrow('Mailbox "sales" has no send account; pick one on the mailbox');
        expect(sent).toHaveLength(0);
        expect(herp.writes).toHaveLength(0);
    });

    it("puts the sent mail into the Sent folder as the bytes that went out, and records where it lies", async () => {
        const { herp, mailbox, appended, service } = setup(undefined, { mailbox: IMAP });

        const result = await inJob(() => service.send(request));

        expect(appended).toHaveLength(1);
        expect(appended[0]?.raw).toBe(RAW);
        expect(herp.get(result.mail)).toMatchObject({
            mailStatus: "sent", mailImapFolder: "Sent", mailImapUidValidity: "1700000000", mailImapUid: 42,
            mailImapKey: `${mailbox}/Sent/1700000000/42`,
        });
        expect(result.warning).toBeUndefined();
    });

    it("keeps a mail sent that the Sent folder refused, with a warning", async () => {
        const { herp, sent, service } = setup(undefined, { mailbox: IMAP, refuseCopy: "NO [OVERQUOTA] Quota exceeded" });

        const result = await inJob(() => service.send(request));

        expect(sent).toHaveLength(1);
        expect(herp.get(result.mail)?.mailStatus).toBe("sent");
        expect(result.warning).toBe("The mail went out, but no copy reached the Sent folder: NO [OVERQUOTA] Quota exceeded");
    });

    it("puts no copy anywhere when the mailbox says so or reads no server", async () => {
        const off = setup(undefined, { mailbox: { ...IMAP, mailboxSaveToSent: false } });
        await inJob(() => off.service.send(request));
        expect(off.appended).toHaveLength(0);

        const sendOnly = setup();
        await inJob(() => sendOnly.service.send(request));
        expect(sendOnly.appended).toHaveLength(0);
    });

    it("takes the default tenant's template when the job's tenant has none, with its images", async () => {
        const { herp, sent, service } = setup();
        // A shared template whose logo was uploaded in the default tenant — the job's tenant cannot read it.
        herp.assets.set("shared-logo", { filename: "logo.png", mimeType: "image/png", data: Buffer.from("PNG"), tenant: "default" });
        herp.add("emailTemplate", {
            templateKey: "sharedLogo", templateActive: true,
            templateDocument: JSON.stringify({ subject: "Geteilt", blocks: [{ type: "image", asset: "Content__system__assets.shared-logo" }] }),
        });

        await inJob(() => service.send({ ...request, template: { key: "sharedLogo" }, attachments: [] }));

        expect(sent[0]?.message.subject).toBe("Geteilt");
        expect((sent[0]?.message.attachments ?? []).map((attachment) => attachment.filename)).toEqual(["image1.png"]);
    });

    it("takes the default tenant's template when the job's tenant has none", async () => {
        const { herp, sent, service } = setup();
        herp.add("emailTemplate", { templateKey: "shared", templateActive: true, templateDocument: JSON.stringify({ subject: "Geteilt", blocks: [] }) });

        await inJob(() => service.send({ ...request, template: { key: "shared" }, attachments: [] }));

        expect(sent[0]?.message.subject).toBe("Geteilt");
    });
});

describe("MailService.send: the link to the data record", () => {

    /** A record of another app, as a workflow's fetch node hands it in. */
    function withCustomer() {
        const context = setup();
        const customer = context.herp.add("customers", { number: "A-1", customer: "Max Muster" }, TENANT, "crm");
        return { ...context, customer };
    }

    it.each([
        ["the populated record", (hid: string) => ({ _hid: hid, number: "A-1", customer: "Max Muster" })],
        ["its hid", (hid: string) => hid],
        ["a reference value { _hid }", (hid: string) => ({ _hid: hid })],
    ])("links the new mail to the data record and marks it assigned, handed in as %s", async (_name, shape) => {
        const { herp, customer, service } = withCustomer();

        const result = await inJob(() => service.send({ ...request, data: shape(customer) }));

        expect(herp.get(result.mail)).toMatchObject({ mailLinks: [customer], mailAssignment: "assigned", mailStatus: "sent" });
        // Stored without the link; it is written once the mail went out.
        const created = herp.writes.find((write) => write.hid === result.mail && write.op === "create")?.values;
        expect(created).toMatchObject({ mailAssignment: "none" });
        expect(created?.mailLinks).toBeUndefined();
    });

    it("links nothing when the send fails, and links the mail when a re-run sends it", async () => {
        const { herp, service } = setup({ code: "EENVELOPE", responseCode: 550, response: "550 5.1.1 User unknown" });
        const customer = herp.add("customers", { number: "A-1" }, TENANT, "crm");

        await expect(inJob(() => service.send({ ...request, data: customer }))).rejects.toThrow("Sending failed");
        const mail = herp.all("mail", TENANT)[0];
        expect(mail).toMatchObject({ mailStatus: "failed", mailAssignment: "none" });
        expect(mail?.mailLinks).toBeUndefined();

        // The same node run again, now with a server that takes the mail.
        const working = new MailService(new HerpMailSource(herp.content, herp.rest), transport().send, undefined, sentFolder().folder);
        const again = await inJob(() => working.send({ ...request, data: customer }));
        expect(again.mail).toBe(mail?._hid);
        expect(herp.get(again.mail)).toMatchObject({ mailStatus: "sent", mailLinks: [customer], mailAssignment: "assigned" });
    });

    it("keeps the mail sent with a warning when the core refuses the link", async () => {
        const { herp, customer } = withCustomer();
        /** An installation that narrowed the link field to other entities. */
        class NarrowedLinks extends HerpMailSource {
            public override async updateMail(hid: string, values: IFieldValues, caller?: string): Promise<void> {
                if (values.mailLinks !== undefined) throw new Error(`The reference to the type Content__crm__customers is not allowed.`);
                await super.updateMail(hid, values, caller);
            }
        }
        const service = new MailService(new NarrowedLinks(herp.content, herp.rest), transport().send, undefined, sentFolder().folder);

        const result = await inJob(() => service.send({ ...request, data: customer }));

        expect(result.warning).toContain(`it could not be linked to ${customer}: The reference to the type Content__crm__customers is not allowed.`);
        expect(herp.get(result.mail)).toMatchObject({ mailStatus: "sent", mailAssignment: "none" });
        expect(herp.get(result.mail)?.mailLinks).toBeUndefined();
    });

    it("removes the conversation it started when the mail cannot be stored", async () => {
        const { herp } = withCustomer();
        class RefusedMail extends HerpMailSource {
            public override async createMail(): Promise<string> {
                throw new Error("403 create on Content__email__mail");
            }
        }
        const { sent, send } = transport();
        const service = new MailService(new RefusedMail(herp.content, herp.rest), send, undefined, sentFolder().folder);

        await expect(inJob(() => service.send(request))).rejects.toThrow("403 create on Content__email__mail");

        expect(sent).toHaveLength(0);
        expect(herp.all("mailThread", TENANT)).toHaveLength(0);
        expect(herp.writes.filter((write) => write.op === "delete")).toHaveLength(1);
    });

    it("links nothing and leaves the mail at none without a data record", async () => {
        const { herp, service } = withCustomer();

        const plain = await inJob(() => service.send(request));
        const noHid = await inJob(() => service.send({ ...request, data: "Some text", idempotencyKey: "job-2:send" }));
        const notContent = await inJob(() => service.send({ ...request, data: { _hid: "Entity.6adbdc45649cce8592c296ca" }, idempotencyKey: "job-3:send" }));

        for (const result of [plain, noHid, notContent]) {
            expect(herp.get(result.mail)?.mailAssignment).toBe("none");
            expect(herp.get(result.mail)?.mailLinks).toBeUndefined();
        }
    });

    it("never links a scope", async () => {
        const { herp, customer, service } = withCustomer();

        const result = await inJob(() => service.send({ ...request, scopes: { customer: { _hid: customer } } }));

        expect(herp.get(result.mail)).toMatchObject({ mailAssignment: "none" });
        expect(herp.get(result.mail)?.mailLinks).toBeUndefined();
    });

    it("keeps the stored links and assignment when the node runs again", async () => {
        const { herp, customer, sent, service } = withCustomer();
        const other = herp.add("customers", { number: "B-2" }, TENANT, "crm");
        const first = await inJob(() => service.send({ ...request, data: customer }));
        // A person changed them since.
        Object.assign(herp.get(first.mail)!, { mailLinks: [other], mailAssignment: "open" });

        // Already sent: nothing is written.
        await inJob(() => service.send({ ...request, data: customer }));
        expect(herp.get(first.mail)).toMatchObject({ mailLinks: [other], mailAssignment: "open" });

        // Left at sending by a crash: sent again, the links and the assignment stay.
        herp.get(first.mail)!.mailStatus = "sending";
        await inJob(() => service.send({ ...request, data: customer }));
        expect(sent).toHaveLength(2);
        expect(herp.get(first.mail)).toMatchObject({ mailLinks: [other], mailAssignment: "open", mailStatus: "sent" });
    });

    it("links the data record of a reply sent with a parent", async () => {
        const { herp, customer, service } = withCustomer();
        const thread = herp.add("mailThread", { threadSubject: "Anfrage Flyer" }, TENANT);
        const parent = herp.add("mail", {
            mailMessageId: "<b@kunde.de>", mailSubject: "Anfrage Flyer", mailThread: thread, mailDirection: "in",
        }, TENANT);

        const result = await inJob(() => service.send({ ...request, parent, data: customer, attachments: [] }));

        expect(result.thread).toBe(thread);
        expect(herp.get(result.mail)).toMatchObject({ mailParent: parent, mailLinks: [customer], mailAssignment: "assigned" });
    });

    it("links nothing when the data is a mail or a conversation of this app", async () => {
        const { herp, service } = withCustomer();
        const thread = herp.add("mailThread", { threadSubject: "Anfrage Flyer" }, TENANT);
        const parent = herp.add("mail", {
            mailMessageId: "<b@kunde.de>", mailSubject: "Anfrage Flyer", mailThread: thread, mailDirection: "in", mailFromName: "Max Muster",
        }, TENANT);

        // An auto reply that hands the mail it answers in as data too, so the template can read it.
        const reply = await inJob(() => service.send({ ...request, parent, data: { ...herp.get(parent) }, attachments: [] }));
        const aboutThread = await inJob(() => service.send({ ...request, data: thread, idempotencyKey: "job-2:send" }));

        for (const result of [reply, aboutThread]) {
            expect(herp.get(result.mail)?.mailAssignment).toBe("none");
            expect(herp.get(result.mail)?.mailLinks).toBeUndefined();
        }
    });
});

describe("MailService dates", () => {

    const dated = (locale: string) => JSON.stringify({
        locale, subject: "Invoice", blocks: [{ type: "text", value: "{{context(record:/date;)}}", format: "date" }],
    });

    it("prints a date in the pattern the translation of the template's language sets", async () => {
        const { herp, service } = setup();
        herp.add("emailTemplate", { templateKey: "dated", templateActive: true, templateDocument: dated("en-US") }, TENANT);
        herp.translations.set("en", { dateInputFormat: "MM/dd/yyyy" });

        const preview = await service.preview({ template: { key: "dated" }, tenant: TENANT, data: { date: "2026-12-03" } });

        expect(preview.html).toContain("12/03/2026");
    });

    it("prints dd.MM.yyyy in a sent mail when the language has no translation", async () => {
        const { herp, sent, service } = setup();
        herp.add("emailTemplate", { templateKey: "dated", templateActive: true, templateDocument: dated("de-DE") }, TENANT);

        await inJob(() => service.send({ ...request, template: { key: "dated" }, data: { date: "2026-12-03" } }));

        expect(String(sent[0]?.message.html)).toContain("03.12.2026");
        expect(String(sent[0]?.message.text)).toContain("03.12.2026");
    });
});

describe("MailService.preview", () => {

    it("renders the subject and the html with the images inline and the slots editable", async () => {
        const { herp, service } = setup();
        herp.assets.set("logo", { filename: "logo.png", mimeType: "image/png", data: Buffer.from("PNG") });

        const preview = await service.preview({ template: { key: "offerMail" }, tenant: TENANT, data: request.data });

        expect(preview.subject).toBe("Ihr Angebot A-1");
        expect(preview.html).toContain(`src="data:image/png;base64,${Buffer.from("PNG").toString("base64")}"`);
        expect(preview.html).toContain(`data-slot="intro" contenteditable="true"`);
        expect(preview.issues).toBeUndefined();
    });

    it("names what the registry finds wrong with the template", async () => {
        const { herp, service } = setup();
        herp.add("emailTemplate", {
            templateKey: "broken", templateActive: true,
            templateDocument: JSON.stringify({ subject: "x", blocks: [{ type: "text", value: "x", className: "small" }, { type: "barcode" }] }),
        }, TENANT);

        await expect(service.preview({ template: { key: "broken" }, tenant: TENANT })).rejects.toThrow(/Unknown block type "barcode"/);
        herp.add("emailTemplate", {
            templateKey: "styled", templateActive: true,
            templateDocument: JSON.stringify({ subject: "x", blocks: [{ type: "text", value: "x", className: "small" }] }),
        }, TENANT);
        const preview = await service.preview({ template: { key: "styled" }, tenant: TENANT });
        expect(preview.issues).toEqual(["blocks[0].className is not read by email.herp.app/template"]);
    });
});

describe("MailService: the frame and the signature", () => {

    const frame = {
        page: { background: "#f3fafe" },
        footer: [{ type: "text", value: "Gruß, {{context(currentUser:/realName;)}}{{context(currentUser:/password;)}} — {{context(tenant:/title;)}}" }],
    };

    /** The setup with a frame (in the job's tenant, or the default tenant's), the tenant's record and the calling user. */
    function framed(document: unknown = frame, tenant = TENANT) {
        const context = setup();
        const stored = typeof document === "string" ? document : JSON.stringify(document);
        context.herp.add("emailTemplate", { templateKey: "frame", templateActive: true, templateDocument: stored }, tenant);
        context.herp.records.set(TENANT, { tenant: "default", values: { _hid: TENANT, title: "HIS Print & Service" } });
        const caller = context.herp.add("users", { realName: "Johannes Hoffmann", password: "$2b$hash" }, "default", "system");
        return { ...context, caller };
    }

    it("draws a sent mail in the tenant's frame, signed by the calling user and the tenant, never with the password", async () => {
        const { sent, caller, service } = framed();

        await inJob(() => service.send({ ...request, caller }));

        const text = String(sent[0]?.message.text);
        expect(text).toContain("Guten Tag Max Muster,");
        expect(text).toContain("Gruß, Johannes Hoffmann — HIS Print & Service");
        expect(text.indexOf("Guten Tag")).toBeLessThan(text.indexOf("Gruß"));
        expect(String(sent[0]?.message.html)).toContain(`bgcolor="#f3fafe"`);
        expect(String(sent[0]?.message.html)).not.toContain("$2b$hash");
    });

    it("takes the default tenant's frame when the job's tenant has none, and none when the template asks for none", async () => {
        const { herp, sent, caller, service } = framed(frame, "default");

        await inJob(() => service.send({ ...request, caller }));
        expect(String(sent[0]?.message.text)).toContain("Gruß, Johannes Hoffmann");

        herp.add("emailTemplate", { templateKey: "bare", templateActive: true, templateDocument: JSON.stringify({ subject: "Ohne", frame: false, blocks: [{ type: "text", value: "Nur das" }] }) }, TENANT);
        await inJob(() => service.send({ ...request, caller, template: { key: "bare" }, attachments: [], idempotencyKey: "job-2:send" }));
        expect(String(sent[1]?.message.text)).not.toContain("Gruß");
    });

    it("signs the preview with the user the workflow hands in, else with the caller", async () => {
        const { caller, service } = framed();

        const byCaller = await service.preview({ template: { key: "offerMail" }, tenant: TENANT, data: request.data, caller });
        expect(byCaller.html).toContain("Gruß, Johannes Hoffmann — HIS Print &amp; Service");
        const handed = await service.preview({ template: { key: "offerMail" }, tenant: TENANT, data: request.data, caller, currentUser: { realName: "Jemand" } });
        expect(handed.html).toContain("Gruß, Jemand — HIS Print &amp; Service");
    });

    it("signs nothing for an app's own user: a workflow an app's write started has no person", async () => {
        const { herp, sent, service } = framed();
        const appUser = herp.add("users", { realName: "email.herp.app", userType: ["app"] }, "default", "system");

        await inJob(() => service.send({ ...request, caller: appUser }));

        const text = String(sent[0]?.message.text);
        expect(text).not.toContain("email.herp.app");
        expect(text).toContain("— HIS Print & Service");
    });

    it("names what is wrong with the frame, and refuses a frame that does not read", async () => {
        const { service } = framed({ footer: [{ type: "text", value: "x", className: "small" }] });
        const preview = await service.preview({ template: { key: "offerMail" }, tenant: TENANT, data: request.data });
        expect(preview.issues).toEqual(["frame.footer[0].className is not read by email.herp.app/template"]);

        const broken = framed("{ not json");
        await expect(broken.service.preview({ template: { key: "offerMail" }, tenant: TENANT, data: request.data })).rejects.toThrow(/E-mail frame "frame" carries no readable template document/);
    });
});
