import { describe, expect, it } from "@jest/globals";
import { Readable } from "node:stream";
import Fastify from "fastify";
import MailComposer from "nodemailer/lib/mail-composer";
import { HerpMailSource } from "../mails/herpSource.js";
import { FakeHerp } from "../testing/fakeHerp.js";
import { parseMail } from "../receive/parseMail.js";
import { MailGoneError } from "../attachments/mailGone.js";
import { registerBodyRoutes } from "../routes/bodyRoutes.js";
import { MailBodies, type MailReader } from "./mailBodies.js";

/**
 * @file Specs of a mail's html read live from its server: the inline pictures written in as data
 * URIs (an unknown `cid:` left as it is, a picture that is no image left out, a background picture
 * in css as well), one server read per
 * mail and place while the record is read on every request — in the tenant asked —, the html herp
 * sent for a mail without a copy on a server or one the server lost (marked gone), nothing for a
 * text mail, a failed read not kept, and the cache dropping the bodies unused longest. Also the
 * body route: 410 with `gone: true` for a gone mail herp has no html of, 404 for other failures.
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
        if (!raw) throw new MailGoneError("The mail is no longer on the server");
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

    it("writes a picture into a background in css too, quoted as an attribute writes it or not", async () => {
        const raw = await new MailComposer({
            from: "verkauf@his-print.de",
            to: "kunde@example.org",
            subject: "Angebot",
            html: '<table style="background-image:url(&quot;cid:arc@herp&quot;);background-repeat:no-repeat"><tr><td background="cid:arc@herp">Hallo</td></tr></table>'
                + '<div style="background:url(cid:arc@herp) no-repeat">x</div>',
            attachments: [{ filename: "arc.png", content: LOGO, contentType: "image/png", cid: "arc@herp" }],
        }).compile().build();
        const { bodies, mail } = setup({ raw });

        const { html } = await bodies.body(mail, TENANT);

        const picture = `data:image/png;base64,${LOGO.toString("base64")}`;
        expect(html).toContain(`url(&quot;${picture}&quot;);background-repeat:no-repeat`);
        expect(html).toContain(`background="${picture}"`);
        expect(html).toContain(`url(${picture}) no-repeat`);
        expect(html).not.toContain("cid:arc@herp");
    });

    it("reads the server once per mail and place, the record every time — a mail the tenant cannot read is refused, cached or not", async () => {
        const { bodies, mail, reads } = setup({ raw: await signedMail() });

        const first = await bodies.body(mail, TENANT);
        const second = await bodies.body(mail, TENANT);

        expect(second).toEqual(first);
        expect(reads).toEqual([mail]);
        await expect(bodies.body(mail, "Content__system__tenants.6adbdd2b3c4f5a6b7c8d9e12")).rejects.toThrow();
    });

    it("shows the html herp sent for a mail without a copy on a server, and for one the server no longer has — marked gone", async () => {
        const unplaced = setup({ mail: { mailImapKey: undefined, mailImapFolder: undefined, mailHtml: "<p>Sent by herp</p>" } });
        const lost = setup({ mail: { mailHtml: "<p>Sent by herp</p>" } });

        expect(await unplaced.bodies.body(unplaced.mail, TENANT)).toEqual({ html: "<p>Sent by herp</p>" });
        expect(unplaced.reads).toEqual([]);
        expect(await lost.bodies.body(lost.mail, TENANT)).toEqual({ html: "<p>Sent by herp</p>", gone: true });
    });

    it("shows the stored html, not marked gone, when the server cannot be read for another reason", async () => {
        const { bodies, mail } = setup({ mail: { mailHtml: "<p>Sent by herp</p>" }, raw: new Error("connection reset") });

        expect(await bodies.body(mail, TENANT)).toEqual({ html: "<p>Sent by herp</p>" });
    });

    it("answers nothing for a text mail, and fails as gone for a lost mail herp has no html of", async () => {
        const text = setup({ raw: await new MailComposer({ from: "a@example.org", to: "b@example.org", text: "Nur Text." }).compile().build() });
        const lost = setup();

        expect(await text.bodies.body(text.mail, TENANT)).toEqual({});
        const failure = lost.bodies.body(lost.mail, TENANT);
        await expect(failure).rejects.toThrow(MailGoneError);
        await expect(failure).rejects.toThrow("no longer on the server");
    });

    it("does not keep a read that found the mail gone: the next request reads again", async () => {
        const { bodies, mail, reads, serve } = setup();

        await expect(bodies.body(mail, TENANT)).rejects.toThrow(MailGoneError);
        serve(await signedMail());

        expect(await bodies.body(mail, TENANT)).not.toHaveProperty("gone");
        expect(reads).toEqual([mail, mail]);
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

/** The header the core's authenticated proxy names its user in. */
const CALLER = { "x-herp-caller": "Content__system__users.6adbdd2b3c4f5a6b7c8d9e12" };

describe("body route", () => {

    async function server(options: Parameters<typeof setup>[0] = {}) {
        const context = setup(options);
        const fastify = Fastify();
        registerBodyRoutes(fastify, context.bodies);
        await fastify.ready();
        return { ...context, fastify };
    }

    it("answers 410 with gone: true for a mail gone from its server that herp has no html of", async () => {
        const { fastify, mail } = await server();

        const response = await fastify.inject({ method: "GET", headers: CALLER, url: `/api/mails/${mail}/body?tenant=${TENANT}` });

        expect(response.statusCode).toBe(410);
        expect(response.json()).toEqual({ error: "The mail is no longer on the server", gone: true });
        await fastify.close();
    });

    it("answers the stored html with gone: true for a gone mail herp sent", async () => {
        const { fastify, mail } = await server({ mail: { mailHtml: "<p>Sent by herp</p>" } });

        const response = await fastify.inject({ method: "GET", headers: CALLER, url: `/api/mails/${mail}/body?tenant=${TENANT}` });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({ html: "<p>Sent by herp</p>", gone: true });
        await fastify.close();
    });

    it("answers 404 when the server cannot be read for another reason", async () => {
        const { fastify, mail } = await server({ raw: new Error("connection reset") });

        const response = await fastify.inject({ method: "GET", headers: CALLER, url: `/api/mails/${mail}/body?tenant=${TENANT}` });

        expect(response.statusCode).toBe(404);
        expect(response.json()).toEqual({ error: "connection reset" });
        await fastify.close();
    });
});
