import { describe, expect, it } from "@jest/globals";
import { Readable } from "node:stream";
import MailComposer from "nodemailer/lib/mail-composer";
import { currentTenant } from "herp-connect";
import { HerpMailSource } from "../mails/herpSource.js";
import { FakeHerp } from "../testing/fakeHerp.js";
import { parseMail } from "./parseMail.js";
import { MailTextReload, textReloadResponse } from "./textReload.js";

/**
 * @file Specs of the task "Read missing mail texts": every tenant's mails without a text and with a
 * copy on a server are read once more and get their own text — from the html when that is all the
 * copy has (an html mail with an attachment) — in the mail's tenant, while mails with a text, or
 * without a copy, are left alone; a copy without any text stays empty, a failed read is counted and
 * the run goes on, and a second start while one runs starts nothing.
 */

const ON_SERVER = { mailImapFolder: "INBOX", mailImapUidValidity: "1700000000", mailImapUid: 1 };
const PDF = Buffer.alloc(2000, "%PDF-1.7 ");

/** The bytes of a mail as a sender's client writes it. */
function raw(options: { text?: string; html?: string; withFile?: boolean }): Promise<Buffer> {
    return new MailComposer({
        from: "kunde@example.org",
        to: "verkauf@his-print.de",
        subject: "Druckdaten",
        ...options,
        attachments: options.withFile ? [{ filename: "Daten.pdf", content: PDF, contentType: "application/pdf" }] : [],
    }).compile().build();
}

/** Waits until the run is no longer under way. */
async function finished(reload: MailTextReload): Promise<void> {
    const start = Date.now();
    while (reload.status().running) {
        if (Date.now() - start > 2000) throw new Error("Timed out waiting for the run");
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

/** Two tenants, and a server whose copies (raw bytes, or the failure of reading one) the specs fill in. */
function setup() {
    const herp = new FakeHerp();
    const first = herp.add("tenants", {}, "default", "system");
    const second = herp.add("tenants", {}, "default", "system");
    const copies: Record<string, Buffer | Error> = {};
    const reads: Array<{ mail: string; tenant?: string; current?: string }> = [];
    const reload = new MailTextReload({
        source: new HerpMailSource(herp.content, herp.rest),
        read: async (mail, tenant) => {
            reads.push({ mail, tenant, current: currentTenant() });
            const copy = copies[mail];
            if (!copy) throw new Error(`No copy of ${mail} on the server`);
            if (copy instanceof Error) throw copy;
            return parseMail(Readable.from([copy]));
        },
        concurrency: 1,
    });
    return { herp, first, second, copies, reads, reload };
}

describe("MailTextReload", () => {

    it("writes the own text of every tenant's mails without one, in the mail's tenant — from the html when the copy has nothing else", async () => {
        const { herp, first, second, copies, reads, reload } = setup();
        const htmlOnly = herp.add("mail", { mailSubject: "Druckdaten", ...ON_SERVER }, first);
        const quoting = herp.add("mail", { mailSubject: "Re: Angebot", ...ON_SERVER }, second);
        copies[htmlOnly] = await raw({ html: "<p>Guten Tag,</p><p>anbei die Daten.</p>", withFile: true });
        copies[quoting] = await raw({ text: "Passt so, danke!\n\nAm 03.11.2026 um 10:12 schrieb HIS Verkauf <verkauf@example.test>:\n> Anbei das Angebot.\n" });

        reload.start();
        await finished(reload);

        expect(herp.get(htmlOnly)?.mailText).toBe("Guten Tag,\n\nanbei die Daten.");
        expect(herp.get(quoting)?.mailText).toBe("Passt so, danke!");
        expect(herp.writes.map((write) => [write.hid, write.tenant])).toEqual([[htmlOnly, first], [quoting, second]]);
        expect(reads.map((read) => [read.mail, read.tenant, read.current])).toEqual([[htmlOnly, first, first], [quoting, second, second]]);
        expect(reload.status()).toMatchObject({ running: false, mails: 2, filled: 2, empty: 0, failed: 0 });
    });

    it("leaves mails with a text, and mails without a copy on a server, alone", async () => {
        const { herp, first, reads, reload } = setup();
        herp.add("mail", { mailText: "Schon da.", ...ON_SERVER }, first);
        herp.add("mail", { mailSubject: "Sent from herp, not yet found in the Sent folder" }, first);

        reload.start();
        await finished(reload);

        expect(reads).toEqual([]);
        expect(herp.writes).toEqual([]);
        expect(reload.status()).toMatchObject({ mails: 0, filled: 0 });
    });

    it("keeps a mail whose copy has no text either, counts a failed read and goes on", async () => {
        const { herp, first, copies, reload } = setup();
        const picture = herp.add("mail", { ...ON_SERVER }, first);
        const gone = herp.add("mail", { ...ON_SERVER, mailImapUid: 2 }, first);
        const fine = herp.add("mail", { ...ON_SERVER, mailImapUid: 3 }, first);
        copies[picture] = await raw({ html: '<img src="cid:photo@example.org">', withFile: true });
        copies[gone] = new Error('The mail is no longer in "INBOX" on the server');
        copies[fine] = await raw({ text: "Bitte um Rückruf." });

        reload.start();
        await finished(reload);

        expect(herp.get(picture)?.mailText).toBeUndefined();
        expect(herp.get(gone)?.mailText).toBeUndefined();
        expect(herp.get(fine)?.mailText).toBe("Bitte um Rückruf.");
        expect(reload.status()).toMatchObject({ mails: 3, filled: 1, empty: 1, failed: 1 });
    });

    it("starts nothing while a run is under way, and answers the task with its share done", async () => {
        const { herp, first, reload } = setup();
        herp.add("mail", { ...ON_SERVER }, first);

        const started = reload.start();
        const again = reload.start();

        expect(again.startedAt).toBe(started.startedAt);
        expect(textReloadResponse(again).done).toBe(false);
        await finished(reload);
        expect(textReloadResponse(reload.status())).toMatchObject({ done: true, data: { mails: 1, failed: 1 } });
    });
});
