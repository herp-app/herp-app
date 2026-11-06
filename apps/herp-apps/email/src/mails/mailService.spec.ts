import { describe, expect, it } from "@jest/globals";
import type { MailComposerOptions, SMTPTransportOptions } from "nodemailer";
import type { IMailTransport } from "./mailService.js";
import type { IMailTemplate } from "../template/types.js";
import { runInTenant } from "herp-connect";
import { HerpMailSource } from "./herpSource.js";
import { MailService } from "./mailService.js";
import { FakeHerp } from "../testing/fakeHerp.js";

/**
 * @file Specs of sending one mail end to end against an in-memory herp and a
 * recording transport: stored before it goes out, threaded as a reply, sent
 * once however often the node runs, failed with the server's reason — and the
 * preview with its images inlined.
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

/** A recording transport; `fail` makes the next send fail like an SMTP server refusing. */
function transport(fail?: { code: string; responseCode: number; response: string }) {
    const sent: Array<{ options: SMTPTransportOptions; message: MailComposerOptions }> = [];
    const send: IMailTransport = {
        async send(options, message) {
            sent.push({ options, message });
            await new Promise((resolve) => setTimeout(resolve, 5));
            if (fail) throw Object.assign(new Error(fail.response), fail);
            return { accepted: ["kunde@example.org"], rejected: [], response: "250 2.0.0 Ok: queued" };
        },
    };
    return { sent, send };
}

function setup(fail?: Parameters<typeof transport>[0]) {
    const herp = new FakeHerp();
    herp.add("emailTemplate", { templateKey: "offerMail", templateActive: true, templateDocument: JSON.stringify(offerMail) }, TENANT);
    const mailbox = herp.add("mailbox", {
        mailboxKey: "sales", mailboxActive: true, mailboxAddress: "Verkauf@his-print.de", mailboxSenderName: "HIS Verkauf",
        mailboxSmtpHost: "mail.his", mailboxSmtpSecurity: "starttls", mailboxUser: "verkauf", mailboxPassword: "geheim",
    }, TENANT);
    herp.assets.set("logo", { filename: "logo.png", mimeType: "image/png", data: Buffer.from("PNG") });
    herp.assets.set("offer", { filename: "Angebot A-1.pdf", mimeType: "application/pdf", data: Buffer.from("%PDF") });
    const { sent, send } = transport(fail);
    const service = new MailService(new HerpMailSource(herp.content, herp.rest), send);
    return { herp, mailbox, sent, service };
}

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

    it("stores the mail, sends it from the mailbox and marks it sent — all in the job's tenant", async () => {
        const { herp, mailbox, sent, service } = setup();

        const result = await inJob(() => service.send(request));

        expect(sent).toHaveLength(1);
        const { options, message } = sent[0]!;
        expect(options).toMatchObject({ host: "mail.his", auth: { user: "verkauf", pass: "geheim" } });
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
        herp.add("mailbox", { mailboxKey: "sales", mailboxActive: true, mailboxAddress: "b@his-print.de", mailboxSmtpHost: "mail.his" }, TENANT);

        await expect(inJob(() => service.send(request))).rejects.toThrow('Mailbox key "sales" is ambiguous in this tenant');
    });

    it("fails instead of skipping when a used key comes back with other recipients", async () => {
        const { sent, service } = setup();
        await inJob(() => service.send(request));

        // A While loop re-run from its first pass after a reclaim: same key, another record.
        await expect(inJob(() => service.send({ ...request, to: "other@example.org" }))).rejects.toThrow(/is no re-run of it/);
        expect(sent).toHaveLength(1);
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
