import { describe, expect, it } from "@jest/globals";
import type { MailComposerOptions, SMTPTransportOptions } from "nodemailer";
import type { IMailTransport, ISentFolder } from "./mailService.js";
import type { IMailbox } from "./herpSource.js";
import type { IMailTemplate } from "../template/types.js";
import { runInTenant } from "herp-connect";
import { HerpMailSource } from "./herpSource.js";
import { MailService } from "./mailService.js";
import { FakeHerp } from "../testing/fakeHerp.js";

/**
 * @file Specs of sending one mail end to end against an in-memory herp and a
 * recording transport: sent over the mailbox's send account, stored before it
 * goes out (with its own text only — a reply's quote goes out, but is not
 * stored), threaded as a reply, sent once however often the node runs, failed
 * with the server's reason, copied into the Sent folder as the bytes that went
 * out — and the preview with its images inlined.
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
        expect(wire).toContain("Guten Tag,\ngern machen wir ein Angebot.\n\nOn 02/11/2026, Max Muster <kunde@example.org> wrote:");
        expect(wire).toContain("ich brauche 500 Flyer.");
        const stored = herp.get(result.mail)!;
        expect(stored.mailText).toBe("Guten Tag,\ngern machen wir ein Angebot.");
        expect(stored.mailSubject).toBe("Re: Anfrage Flyer");
        // The html stays whole, as it went out.
        expect(String(stored.mailHtml)).toContain("ich brauche 500 Flyer.");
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
        expect([...herp.records.keys()].filter((hid) => hid.startsWith("Content__email__mail.")).length).toBe(1);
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

        const mail = [...herp.records.values()].find((record) => String(record.values._hid).startsWith("Content__email__mail."));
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

        const mail = [...herp.records.values()].find((record) => String(record.values._hid).startsWith("Content__email__mail."));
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
        expect(herp.writes.filter((write) => write.hid.startsWith("Content__email__mail."))).toHaveLength(0);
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
            templateDocument: JSON.stringify({ subject: "x", blocks: [{ type: "text", value: "x", className: "small" }, { type: "markdown", body: "# x" }] }),
        }, TENANT);

        await expect(service.preview({ template: { key: "broken" }, tenant: TENANT })).rejects.toThrow(/"markdown" is not available for mail/);
        herp.add("emailTemplate", {
            templateKey: "styled", templateActive: true,
            templateDocument: JSON.stringify({ subject: "x", blocks: [{ type: "text", value: "x", className: "small" }] }),
        }, TENANT);
        const preview = await service.preview({ template: { key: "styled" }, tenant: TENANT });
        expect(preview.issues).toEqual(["blocks[0].className is not read by mail"]);
    });
});
