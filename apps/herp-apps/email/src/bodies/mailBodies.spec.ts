import { describe, expect, it } from "@jest/globals";
import { Readable } from "node:stream";
import MailComposer from "nodemailer/lib/mail-composer";
import { HerpMailSource } from "../mails/herpSource.js";
import { FakeHerp } from "../testing/fakeHerp.js";
import { parseMail } from "../receive/parseMail.js";
import { MailBodies, type MailReader } from "./mailBodies.js";

/**
 * @file Specs of a mail's html read live from its server: the inline pictures written in as data
 * URIs (an unknown `cid:` left as it is, a picture that is no image left out), one server read per
 * mail and place while the record is read on every request — in the tenant asked —, the html herp
 * sent for a mail without a copy on a server or one the server lost, nothing for a text mail, a
 * failed read not kept, and the cache dropping the bodies unused longest.
 */

const TENANT = "Content__system__tenants.6adbdd2b3c4f5a6b7c8d9e0f";
const LOGO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const ON_SERVER = { mailImapFolder: "INBOX", mailImapUidValidity: "1700000000", mailImapUid: 1 };

/** An html mail with a signature logo, an attached PDF that also carries a Content-ID, and a link to a picture nobody sent. */
function signedMail(): Promise<Buffer> {
    return new MailComposer({
        from: "kunde@example.org",
        to: "verkauf@his-print.de",
        subject: "Druckdaten",
        text: "Anbei die Daten.",
        html: '<p>Anbei die Daten.</p><img src="cid:logo@example.org"><img src="cid:missing@example.org"><a href="cid:daten@example.org">PDF</a>',
        attachments: [
            { filename: "logo.png", content: LOGO, contentType: "image/png", cid: "logo@example.org" },
            { filename: "Daten.pdf", content: Buffer.alloc(500, "%PDF"), contentType: "application/pdf", cid: "daten@example.org" },
        ],
    }).compile().build();
}

/** A mail stored in the tenant, and a server that holds `raw` for it (or fails). */
function setup(options: { mail?: Record<string, unknown>; raw?: Buffer | Error; maxCache?: number } = {}) {
    const herp = new FakeHerp();
    const mail = herp.add("mail", { mailSubject: "Druckdaten", mailImapKey: "box|INBOX|1700000000|1", ...ON_SERVER, ...options.mail }, TENANT);
    const reads: string[] = [];
    let raw = options.raw;
    const read: MailReader = async (hid, _tenant, onAttachment) => {
        reads.push(hid);
        if (!raw) throw new Error("The mail is no longer on the server");
        if (raw instanceof Error) throw raw;
        return parseMail(Readable.from([raw]), onAttachment);
    };
    const bodies = new MailBodies(new HerpMailSource(herp.content, herp.rest), read, options.maxCache);
    return { herp, mail, reads, bodies, serve: (next: Buffer | Error | undefined) => { raw = next; } };
}

describe("MailBodies", () => {

    it("writes the inline pictures into the html as data URIs, and leaves a cid: link it has no picture for", async () => {
        const { bodies, mail } = setup({ raw: await signedMail() });

        const { html } = await bodies.body(mail, TENANT);

        expect(html).toContain(`<img src="data:image/png;base64,${LOGO.toString("base64")}">`);
        expect(html).toContain('<img src="cid:missing@example.org">');
        expect(html).toContain('<a href="cid:daten@example.org">');
    });

    it("reads the server once per mail and place, the record every time — a mail the tenant cannot read is refused, cached or not", async () => {
        const { bodies, mail, reads } = setup({ raw: await signedMail() });

        const first = await bodies.body(mail, TENANT);
        const second = await bodies.body(mail, TENANT);

        expect(second).toEqual(first);
        expect(reads).toEqual([mail]);
        await expect(bodies.body(mail, "Content__system__tenants.6adbdd2b3c4f5a6b7c8d9e12")).rejects.toThrow();
    });

    it("shows the html herp sent for a mail without a copy on a server, and for one the server no longer has", async () => {
        const unplaced = setup({ mail: { mailImapKey: undefined, mailImapFolder: undefined, mailHtml: "<p>Sent by herp</p>" } });
        const lost = setup({ mail: { mailHtml: "<p>Sent by herp</p>" } });

        expect(await unplaced.bodies.body(unplaced.mail, TENANT)).toEqual({ html: "<p>Sent by herp</p>" });
        expect(unplaced.reads).toEqual([]);
        expect(await lost.bodies.body(lost.mail, TENANT)).toEqual({ html: "<p>Sent by herp</p>" });
    });

    it("answers nothing for a text mail, and fails for a lost mail herp has no html of", async () => {
        const text = setup({ raw: await new MailComposer({ from: "a@example.org", to: "b@example.org", text: "Nur Text." }).compile().build() });
        const lost = setup();

        expect(await text.bodies.body(text.mail, TENANT)).toEqual({});
        await expect(lost.bodies.body(lost.mail, TENANT)).rejects.toThrow("no longer on the server");
    });

    it("does not keep a failed read: the next request reads again", async () => {
        const { bodies, mail, reads, serve } = setup({ raw: new Error("connection reset") });

        await expect(bodies.body(mail, TENANT)).rejects.toThrow("connection reset");
        serve(await signedMail());

        expect((await bodies.body(mail, TENANT)).html).toContain("Anbei die Daten.");
        expect(reads).toEqual([mail, mail]);
    });

    it("drops the bodies unused longest once the cache holds more than it may", async () => {
        const raw = await signedMail();
        const herp = new FakeHerp();
        const one = herp.add("mail", { ...ON_SERVER, mailImapKey: "box|INBOX|1700000000|1" }, TENANT);
        const two = herp.add("mail", { ...ON_SERVER, mailImapKey: "box|INBOX|1700000000|2", mailImapUid: 2 }, TENANT);
        const reads: string[] = [];
        const read: MailReader = async (hid, _tenant, onAttachment) => {
            reads.push(hid);
            return parseMail(Readable.from([raw]), onAttachment);
        };
        // Room for one body.
        const size = ((await new MailBodies(new HerpMailSource(herp.content, herp.rest), read).body(one, TENANT)).html ?? "").length;
        reads.length = 0;
        const bodies = new MailBodies(new HerpMailSource(herp.content, herp.rest), read, size + 10);

        await bodies.body(one, TENANT);
        await bodies.body(two, TENANT);
        await bodies.body(two, TENANT);
        await bodies.body(one, TENANT);

        expect(reads).toEqual([one, two, one]);
    });
});
