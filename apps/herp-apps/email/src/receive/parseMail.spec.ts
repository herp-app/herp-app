import { describe, expect, it, jest } from "@jest/globals";
import type Mail from "nodemailer/lib/mailer";
import type { AttachmentDecision, IAttachmentInfo } from "./parseMail.js";
import { Readable } from "node:stream";
import MailComposer from "nodemailer/lib/mail-composer";
import { attachmentNames, messageIds, parseMail } from "./parseMail.js";

/**
 * @file Specs of reading a received message: the threading ids out of headers
 * with junk around them, the subject, date and addresses (groups flattened,
 * lower-cased, Reply-To among them), a text even for an html-only mail (with an
 * attachment or an inline picture too: paragraphs kept, lines unwrapped) and an
 * html that keeps its cid: links, the attachments in the parser's order with
 * their inline flag, the Content-ID of an inline one and a name for a nameless
 * one — and the handler that takes an attachment, lets it pass or stops
 * reading, the names a list shows, and a source that breaks off. A mail a spam
 * filter flagged (X-Spam-Flag: YES) is marked as spam.
 */

/** A one-pixel PNG, the kind of logo a signature carries. */
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const PDF = Buffer.alloc(3000, "%PDF-1.7 Angebot ");
const PHOTO = Buffer.alloc(1200, 0xff);

/** The bytes nodemailer builds for these options; `keepBcc` keeps the Bcc header in them. */
async function compose(options: Mail.Options, keepBcc = false): Promise<Buffer> {
    const node = new MailComposer(options).compile();
    node.keepBcc = keepBcc;
    return node.build();
}

/** A message as the IMAP server hands it over: one stream of bytes. */
function sourceOf(raw: Buffer | string): Readable {
    return Readable.from([Buffer.isBuffer(raw) ? raw : Buffer.from(raw)]);
}

/** Reads a stream to its end. */
async function bytesOf(content: Readable): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of content) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    return Buffer.concat(chunks);
}

/** Lets the parser run on with whatever it still holds. */
function settle(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 50));
}

/** An offer mail: text and html with a logo in the html, an attached PDF and a photo. */
function offerMail(): Promise<Buffer> {
    return compose({
        from: "verkauf@his-print.de",
        to: "kunde@example.org",
        subject: "Angebot A-1",
        text: "Guten Tag, anbei das Angebot.",
        html: '<p>Guten Tag, anbei das Angebot.</p><img src="cid:logo@his-print.de">',
        attachments: [
            { filename: "logo.png", content: PIXEL, contentType: "image/png", cid: "logo@his-print.de" },
            { filename: "Angebot A-1.pdf", content: PDF, contentType: "application/pdf" },
            { filename: "Foto.jpg", content: PHOTO, contentType: "image/jpeg" },
        ],
    });
}

describe("messageIds", () => {

    it("picks the ids out of the junk around them, in order and with their brackets", () => {
        expect(messageIds("Your message of Mon, 26 Oct 2026 <a@example.org> (Max)")).toEqual(["<a@example.org>"]);
        expect(messageIds(["<a@example.org>", "<b@example.org>,<c@example.org>"])).toEqual(["<a@example.org>", "<b@example.org>", "<c@example.org>"]);
    });

    it("finds nothing in a missing header or one without an id", () => {
        expect(messageIds(undefined)).toEqual([]);
        expect(messageIds("no id here")).toEqual([]);
    });
});

describe("parseMail", () => {

    describe("headers", () => {

        it("reads the Message-ID, the parent out of an In-Reply-To with junk around it, and every id of the References", async () => {
            // Written by hand: nodemailer would tidy up the very junk this is about.
            const raw = [
                "From: kunde@example.org",
                "To: verkauf@his-print.de",
                "Message-ID: <reply-1@example.org>",
                "In-Reply-To: Your message of Mon, 26 Oct 2026 09:30:00 +0100 <offer-1@his-print.de> (Max)",
                "References: <root@his-print.de> <request@example.org>",
                " <offer-1@his-print.de>",
                "Subject: Re: Angebot A-1",
                "",
                "Danke!",
            ].join("\r\n");

            const mail = await parseMail(sourceOf(raw));

            expect(mail.messageId).toBe("<reply-1@example.org>");
            expect(mail.inReplyTo).toBe("<offer-1@his-print.de>");
            expect(mail.references).toEqual(["<root@his-print.de>", "<request@example.org>", "<offer-1@his-print.de>"]);
        });

        it("decodes an encoded-word subject with umlauts and reads the date", async () => {
            const date = new Date("2026-10-26T09:30:00.000Z");
            const raw = await compose({ from: "kunde@example.org", to: "verkauf@his-print.de", subject: "Angebot für Müller & Söhne – Größe A4", date, text: "x" });

            expect(raw.toString()).toMatch(/^Subject: =\?UTF-8\?/m);
            const mail = await parseMail(sourceOf(raw));

            expect(mail.subject).toBe("Angebot für Müller & Söhne – Größe A4");
            expect(mail.date?.toISOString()).toBe(date.toISOString());
        });

        it("keeps the sender's name and lower-cases every address", async () => {
            const raw = await compose({
                from: { name: "Max Müller", address: "Max.Mueller@Example.org" },
                to: ["Verkauf@His-Print.de", "Lager <LAGER@his-print.de>"],
                cc: "Buchhaltung <Buchhaltung@His-Print.de>, chef@HIS-PRINT.de",
                bcc: "Archiv@His-Print.de",
                text: "x",
            }, true);

            const mail = await parseMail(sourceOf(raw));

            expect(mail.from).toEqual({ address: "max.mueller@example.org", name: "Max Müller" });
            expect(mail.to).toEqual(["verkauf@his-print.de", "lager@his-print.de"]);
            expect(mail.cc).toEqual(["buchhaltung@his-print.de", "chef@his-print.de"]);
            expect(mail.bcc).toEqual(["archiv@his-print.de"]);
            expect(mail.replyTo).toEqual([]);
        });

        it("reads the Reply-To addresses, lower-cased and without their names", async () => {
            const raw = await compose({
                from: "noreply@shop.example",
                replyTo: ["Max Müller <Max.Mueller@Example.org>", "Einkauf@Example.org"],
                to: "verkauf@his-print.de",
                text: "x",
            });

            const mail = await parseMail(sourceOf(raw));

            expect(mail.replyTo).toEqual(["max.mueller@example.org", "einkauf@example.org"]);
            expect(mail.from).toEqual({ address: "noreply@shop.example" });
        });

        it("flattens a group of addresses into the list", async () => {
            const raw = [
                "From: kunde@example.org",
                "To: Team Druck: Anna@his-print.de, Ben <Ben@his-print.de>;, verkauf@his-print.de",
                "Subject: Gruppe",
                "",
                "x",
            ].join("\r\n");

            const mail = await parseMail(sourceOf(raw));

            expect(mail.to).toEqual(["anna@his-print.de", "ben@his-print.de", "verkauf@his-print.de"]);
        });

        it("leaves out what a message does not carry, a subject of blanks too", async () => {
            const raw = ["From: kunde@example.org", "Subject:   ", "", "x"].join("\r\n");

            const mail = await parseMail(sourceOf(raw));

            expect(mail.messageId).toBeUndefined();
            expect(mail.inReplyTo).toBeUndefined();
            expect(mail.references).toEqual([]);
            expect(mail.subject).toBeUndefined();
            expect(mail.date).toBeUndefined();
            expect(mail.replyTo).toEqual([]);
            expect(mail.to).toEqual([]);
            expect(mail.cc).toEqual([]);
            expect(mail.bcc).toEqual([]);
            expect(mail.spamFlag).toBeUndefined();
        });

        it("marks a mail a spam filter flagged (X-Spam-Flag: YES, in any case), and only that one", async () => {
            const flagged = async (value: string) => (await parseMail(sourceOf(["From: kunde@example.org", `X-Spam-Flag: ${value}`, "", "x"].join("\r\n")))).spamFlag;

            expect(await flagged("YES")).toBe(true);
            expect(await flagged(" yes ")).toBe(true);
            expect(await flagged("NO")).toBeUndefined();
        });
    });

    describe("text and html", () => {

        it("gives an html-only mail a text and keeps its html", async () => {
            const raw = await compose({ from: "kunde@example.org", to: "verkauf@his-print.de", html: "<p>Guten Tag,</p><p>bitte um ein <b>Angebot</b>.</p>" });

            const mail = await parseMail(sourceOf(raw));

            expect(mail.html).toContain("<p>bitte um ein <b>Angebot</b>.</p>");
            expect(mail.text).toContain("Guten Tag,");
            expect(mail.text).toContain("bitte um ein Angebot.");
            expect(mail.text).not.toContain("<p>");
        });

        it("gives an html-only mail with an attachment or an inline picture a text too, its paragraphs kept and its lines unwrapped", async () => {
            const long = "Wir benötigen 500 Flyer im Format DIN A5, beidseitig farbig bedruckt auf 170 g Bilderdruck matt, bis Ende der Woche.";
            const html = `<p>Guten Tag,</p><p>${long}</p><p>Daten: <a href="https://example.org/daten">https://example.org/daten</a>, <a href="https://example.org/x?id=7">Druckvorlage</a></p><img src="cid:logo@example.org">`;
            const withFile = await compose({ from: "kunde@example.org", to: "verkauf@his-print.de", html, attachments: [{ filename: "Daten.pdf", content: PDF, contentType: "application/pdf" }] });
            const withPicture = await compose({ from: "kunde@example.org", to: "verkauf@his-print.de", html, attachments: [{ filename: "logo.png", content: PIXEL, contentType: "image/png", cid: "logo@example.org" }] });

            for (const raw of [withFile, withPicture]) {
                const mail = await parseMail(sourceOf(raw));

                expect(mail.html).toContain(long);
                expect(mail.text).toBe(`Guten Tag,\n\n${long}\n\nDaten: https://example.org/daten, Druckvorlage [https://example.org/x?id=7]`);
            }
        });

        it("makes no html, and no links, out of a plain-text mail", async () => {
            const raw = await compose({ from: "kunde@example.org", to: "verkauf@his-print.de", text: "Die Daten liegen auf https://example.org/druckdaten" });

            const mail = await parseMail(sourceOf(raw));

            expect(mail.text?.trim()).toBe("Die Daten liegen auf https://example.org/druckdaten");
            expect(mail.html).toBeUndefined();
        });

        it("keeps cid: links in the html instead of inlining the pictures as data urls", async () => {
            const mail = await parseMail(sourceOf(await offerMail()));

            expect(mail.html).toContain('<img src="cid:logo@his-print.de">');
            expect(mail.html).not.toContain("data:");
            expect(mail.text).toBe("Guten Tag, anbei das Angebot.");
        });
    });

    describe("attachments", () => {

        it("lists the attachments in the parser's order, a picture of the html inline with the Content-ID its cid: link names, the attached files not", async () => {
            const mail = await parseMail(sourceOf(await offerMail()));

            expect(mail.attachments).toEqual([
                { index: 0, filename: "logo.png", contentType: "image/png", size: PIXEL.length, inline: true, cid: "logo@his-print.de" },
                { index: 1, filename: "Angebot A-1.pdf", contentType: "application/pdf", size: PDF.length, inline: false },
                { index: 2, filename: "Foto.jpg", contentType: "image/jpeg", size: PHOTO.length, inline: false },
            ]);
        });

        it("names an attachment without a file name after its position", async () => {
            const raw = await compose({
                from: "kunde@example.org",
                to: "verkauf@his-print.de",
                text: "x",
                attachments: [
                    { filename: "Auftrag.pdf", content: PDF, contentType: "application/pdf" },
                    { filename: false, content: Buffer.from("BEGIN:VCALENDAR"), contentType: "application/octet-stream" },
                ],
            });

            expect(raw.toString()).not.toMatch(/name="?attachment/i);
            const mail = await parseMail(sourceOf(raw));

            expect(mail.attachments.map((attachment) => [attachment.filename, attachment.contentType])).toEqual([
                ["Auftrag.pdf", "application/pdf"],
                ["attachment-2", "application/octet-stream"],
            ]);
        });
    });

    describe("the attachment handler", () => {

        it("asks about every attachment, hands a taken one's bytes to the caller and keeps reading after it", async () => {
            const asked: IAttachmentInfo[] = [];
            let taken: Buffer | undefined;

            const mail = await parseMail(sourceOf(await offerMail()), async (info, content): Promise<AttachmentDecision> => {
                asked.push({ ...info });
                if (info.filename !== "Angebot A-1.pdf") return "skip";
                taken = await bytesOf(content);
                return "taken";
            });

            expect(asked.map((info) => info.index)).toEqual([0, 1, 2]);
            expect(taken?.equals(PDF)).toBe(true);
            expect(mail.attachments.map((attachment) => attachment.filename)).toEqual(["logo.png", "Angebot A-1.pdf", "Foto.jpg"]);
            // A taken attachment is counted by whoever took it; the passed ones are counted here.
            expect([0, PDF.length]).toContain(mail.attachments[1].size);
            expect(mail.attachments[2].size).toBe(PHOTO.length);
            expect(mail.text).toBe("Guten Tag, anbei das Angebot.");
        });

        it("stops reading at a stop and resolves with what was read so far", async () => {
            const handler = jest.fn(async (info: IAttachmentInfo, content: Readable): Promise<AttachmentDecision> => {
                if (info.index !== 1) return "skip";
                await bytesOf(content);
                return "stop";
            });

            const mail = await parseMail(sourceOf(await offerMail()), handler);

            expect(mail.subject).toBe("Angebot A-1");
            expect(mail.attachments.map((attachment) => attachment.filename)).toEqual(["logo.png", "Angebot A-1.pdf"]);
            expect(handler).toHaveBeenCalledTimes(2);
            expect(mail.text).toBeUndefined();
        });

        it("reads nothing on after a stop, not even what the source had already handed over", async () => {
            const handler = jest.fn(async (info: IAttachmentInfo): Promise<AttachmentDecision> => info.index === 1 ? "stop" : "skip");

            // The whole mail comes in one chunk, so the parser holds the rest when the handler stops.
            const mail = await parseMail(sourceOf(await offerMail()), handler);
            await settle();

            expect(handler.mock.calls.map(([info]) => info.filename)).toEqual(["logo.png", "Angebot A-1.pdf"]);
            expect(mail.attachments.map((attachment) => attachment.filename)).toEqual(["logo.png", "Angebot A-1.pdf"]);
            expect(mail.text).toBeUndefined();
        });

        it("stops the source when it stops reading", async () => {
            const source = sourceOf(await offerMail());

            await parseMail(source, async () => "stop");

            expect(source.destroyed).toBe(true);
        });

        it("rejects with the handler's error and stops the source", async () => {
            const source = sourceOf(await offerMail());

            await expect(parseMail(source, async (info) => {
                if (info.index === 1) throw new Error("disk full");
                return "skip";
            })).rejects.toThrow("disk full");
            expect(source.destroyed).toBe(true);
        });
    });

    it("rejects when the source breaks off", async () => {
        const raw = await offerMail();
        const source = Readable.from((async function* () {
            yield raw.subarray(0, 600);
            throw new Error("connection lost");
        })());

        await expect(parseMail(source)).rejects.toThrow("connection lost");
    });

    it("rejects a source that fails before the first byte", async () => {
        const source = new Readable({
            read() {
                this.destroy(new Error("no such message"));
            },
        });

        await expect(parseMail(source)).rejects.toThrow("no such message");
    });
});

describe("attachmentNames", () => {

    const info = (filename: string, inline: boolean, index: number): IAttachmentInfo => ({ index, filename, contentType: "application/octet-stream", size: 1, inline });

    it("names the files a person attached, inline pictures of the html left out", () => {
        expect(attachmentNames([info("logo.png", true, 0), info("Angebot A-1.pdf", false, 1), info("Foto.jpg", false, 2)])).toBe("Angebot A-1.pdf, Foto.jpg");
    });

    it("gives nothing when only inline pictures or no attachments came", () => {
        expect(attachmentNames([info("logo.png", true, 0)])).toBeUndefined();
        expect(attachmentNames([])).toBeUndefined();
    });

    it("names the attachments of a parsed mail the same way", async () => {
        const mail = await parseMail(sourceOf(await offerMail()));

        expect(attachmentNames(mail.attachments)).toBe("Angebot A-1.pdf, Foto.jpg");
    });
});
