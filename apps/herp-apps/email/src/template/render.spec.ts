import { describe, expect, it } from "@jest/globals";
import type { IMailFrame, IMailTemplate } from "./types.js";
import type { IMailAsset } from "./images.js";
import { pageOf, renderMail, safeHref } from "./render.js";
import { intrinsicSize } from "./images.js";
import { mmToPx, ptToPx } from "./units.js";

/**
 * @file Specs of the mail renderer: a block document in, subject, html, plain
 * text and CID attachments out — html every client draws (tables and inline
 * styles), images attached once, the preview with the images inlined. And the
 * look: the frame around a mail, the page's colours and background, the dark
 * mode style sheet and round pictures. And the markdown block: safe, inline
 * styled html, readable in the plain text.
 */

const png = (name: string): IMailAsset => ({ data: Buffer.from(name), contentType: "image/png" });

/** The first bytes of a PNG: signature, then the IHDR chunk with the picture's size. */
function pngHeader(width: number, height: number): Buffer {
    const header = Buffer.alloc(24);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header, 0);
    header.writeUInt32BE(13, 8);
    header.write("IHDR", 12, "ascii");
    header.writeUInt32BE(width, 16);
    header.writeUInt32BE(height, 20);
    return header;
}

const offer = {
    number: "A-1",
    total: 132.5,
    positions: [
        { _hid: "Content__x.1", title: "Flyer", notes: "Papier: 135g\nFormat: A5", image: "Asset.logo", price: 120 },
        { _hid: "Content__x.2", title: "Plakat", notes: "", image: "Asset.logo", price: 12.5 },
    ],
};

const positionsTable = {
    type: "table" as const,
    repeat: "{{context(record:/positions;)}}",
    rowClass: "{{context(item:/title;)}}",
    columns: [
        { label: "Artikel", width: 3, cell: [
            { text: "{{context(item:/title;)}}", bold: true, className: "title" },
            { text: "{{context(item:/notes;)}}", slot: "notes" },
            { image: "{{context(item:/image;)}}", width: 20 },
        ] },
        { label: "Preis", align: "right" as const, cell: [{ text: "{{context(item:/price;)}}", format: "currency" as const }] },
    ],
};

function template(blocks: IMailTemplate["blocks"], rest: Partial<IMailTemplate> = {}): IMailTemplate {
    return { subject: "Angebot {{context(record:/number;)}}", blocks, ...rest };
}

/** Intl may use a narrow no-break space before the currency sign. */
const normalize = (value: string) => value.replace(/[\u00a0\u202f]/g, " ");

describe("renderMail", () => {

    it("binds the subject and folds its line breaks into one line", async () => {
        const mail = await renderMail(template([], { subject: "Ihr Angebot {{context(record:/number;)}}\nvon heute" }), { data: offer });

        expect(mail.subject).toBe("Ihr Angebot A-1 von heute");
        expect(mail.html).toContain("<title>Ihr Angebot A-1 von heute</title>");
    });

    it("formats the subject's parts like a text block's", async () => {
        const mail = await renderMail(template([], {
            subject: [{ text: "Ihr Angebot vom " }, { text: "{{context(record:/date;)}}", format: "date" }, { text: " über " }, { text: "{{context(record:/total;)}}", format: "currency" }],
        }), { data: { date: "2026-10-23", total: { amount: 132.5, unit: "EUR" } } });

        expect(normalize(mail.subject)).toBe("Ihr Angebot vom 23.10.2026 über 132,50 €");
    });

    it("folds every kind of line break in the subject, and in linear time", async () => {
        const started = performance.now();
        const mail = await renderMail(template([], { subject: `Re: {{context(record:/subject;)}}` }), { data: { subject: `a${" ".repeat(50000)}b` } });

        expect(performance.now() - started).toBeLessThan(1000);
        expect(mail.subject.startsWith("Re: a ")).toBe(true);
        expect(mail.subject.endsWith(" b")).toBe(true);
    });

    it("hides the preheader in the mail and leaves it out of the plain text", async () => {
        const mail = await renderMail(template([{ type: "text", value: "Hallo" }], { preheader: "Gültig bis Freitag" }));

        expect(mail.html).toContain(`data-skip-in-text="true">Gültig bis Freitag`);
        expect(mail.text).not.toContain("Gültig bis Freitag");
        expect(mail.text).toContain("Hallo");
        expect((await renderMail(template([]))).html).not.toContain("data-skip-in-text");
    });

    it("lays out with tables and inline styles only, in the template's column width and language", async () => {
        const mail = await renderMail(template([positionsTable, { type: "columns", columns: [{ blocks: [] }, { blocks: [] }] }], { width: 640 }), { data: offer });

        expect(mail.html).not.toMatch(/display:\s*flex/);
        expect(mail.html).not.toContain("<style");
        expect(mail.html).toContain("max-width:640px");
        expect(mail.html).toContain(`<html dir="ltr" lang="de-DE">`);
    });

    it("converts the template's mm and pt to px and keeps line breaks", async () => {
        const mail = await renderMail(template([{ type: "text", style: "meta", value: "Zeile 1\nZeile 2" }], {
            styles: { meta: { size: 9, spacing: 2, bold: true, color: "#555" } },
        }));

        expect(mail.html).toContain(
            `<td style="color:#555;font-family:Helvetica, Arial, sans-serif;font-size:12px;line-height:1.4;font-weight:600"><div>Zeile 1<br/>Zeile 2</div></td></tr>`
            + `<tr><td height="8" style="height:8px;line-height:8px;font-size:1px" data-skip-in-text="true">`,
        );
    });

    it("keeps the room below a block out of its fill, so two filled blocks stay apart", async () => {
        const mail = await renderMail(template([{ type: "text", style: "note", value: "eins" }, { type: "text", style: "note", value: "zwei" }], {
            styles: { note: { background: "#eeeeee" } },
        }));

        expect((mail.html.match(/background-color:#eeeeee"><div>/g) ?? []).length).toBe(2);
        expect(mail.html).toContain(`</div></td></tr><tr><td height="15" style="height:15px;line-height:15px;font-size:1px" data-skip-in-text="true">`);
    });

    it("puts the font on every cell that holds text, nested ones too — Outlook resets them to the body's", async () => {
        const mail = await renderMail(template([
            { ...positionsTable, style: "small" },
            { type: "totals", style: "small", rows: [{ label: "Gesamt", value: "{{context(record:/total;)}}" }] },
            { type: "columns", style: "small", columns: [{ blocks: [{ type: "text", value: "links" }] }] },
        ], { styles: { small: { size: 8, font: "Arial" } } }), { data: offer });

        const small = "font-family:Arial, Helvetica, Arial, sans-serif;font-size:11px";
        expect(mail.html).toMatch(new RegExp(`<th [^>]*style="color:#111111;${small};line-height:1.4;font-weight:600`));
        expect(mail.html).toMatch(new RegExp(`<td align="left" valign="top" [^>]*style="color:#111111;${small};line-height:1.4;padding:8px`));
        expect(mail.html).toContain(`<td style="color:#111111;${small};line-height:1.4;padding:4px 8px">Gesamt</td>`);
        // A columns block's token reaches the blocks inside it.
        expect(mail.html).toContain(`<td style="color:#111111;${small};line-height:1.4"><div>links</div></td>`);
    });

    it("places a block by its token's align as the cell's align attribute, never as an inline text-align", async () => {
        const mail = await renderMail(template([
            { type: "image", style: "centered", asset: "Asset.logo" },
            { type: "totals", style: "centered", rows: [{ label: "Gesamt", value: "1" }] },
        ], { styles: { centered: { align: "center" } } }), { loadAsset: async () => png("logo") });

        expect(mail.html).toContain(`<td align="center" style="color:#111111;font-family:Helvetica, Arial, sans-serif;font-size:14px;line-height:1.4"><img`);
        // Totals stay at the right, as in the PDF.
        expect(mail.html).toContain(`<td align="right" style="color:#111111;font-family:Helvetica, Arial, sans-serif;font-size:14px;line-height:1.4"><table`);
        expect(mail.html).not.toMatch(/<td align="[a-z]+" style="[^"]*text-align:center/);
    });

    it("holds the column for Outlook with a fixed-width table only Outlook reads", async () => {
        const mail = await renderMail(template([{ type: "text", value: "x" }], { width: 640 }));

        expect(mail.html).toContain(`<!--[if mso]><table role="presentation" align="center" width="640" border="0" cellpadding="0" cellspacing="0"><tr><td><![endif]-->`);
        expect(mail.html).toContain("<!--[if mso]></td></tr></table><![endif]-->");
        expect(mail.html).not.toContain("data-mso");
    });

    it("escapes data instead of rendering it as markup", async () => {
        const mail = await renderMail(template([{ type: "text", value: "{{context(record:/name;)}}" }]), { data: { name: "<b>Muster</b>" } });

        expect(mail.html).toContain("&lt;b&gt;Muster&lt;/b&gt;");
    });

    it("drops the empty lines of an address", async () => {
        const mail = await renderMail(template([{ type: "address", lines: ["Muster GmbH", "{{context(record:/missing;)}}", "Hauptstr. 5"] }]), { data: {} });

        expect(mail.html).toContain("Muster GmbH<br/>Hauptstr. 5");
    });

    it("prints one table row per entry, with relative widths as percentages", async () => {
        const mail = await renderMail(template([positionsTable]), { data: offer, loadAsset: async () => png("logo") });

        expect(mail.html).toContain(`font-weight:600;border-bottom:2px solid #111111;padding:6px 8px;width:75.00%;text-align:left">Artikel</th>`);
        expect((mail.html.match(/<td align="left" valign="top" width="75.00%"/g) ?? []).length).toBe(2);
        expect(normalize(mail.html)).toContain("120,00 €");
        expect(mail.html).toContain("Papier: 135g<br/>Format: A5");
        // An empty run is left out; what needs a stylesheet is not drawn in a mail.
        expect(mail.html).toContain(`<div style="font-weight:600">Plakat</div><img`);
        expect(mail.html).not.toContain("class=");
    });

    it("leaves the header out when the table says so", async () => {
        const mail = await renderMail(template([{ ...positionsTable, headerRepeat: false }]), { data: offer });

        expect(mail.html).not.toContain("<thead>");
    });

    it("aligns the positions and the totals as tables in the plain text", async () => {
        const mail = await renderMail(template([
            positionsTable,
            { type: "totals", rows: [{ label: "Gesamt", value: "{{context(record:/total;)}}", format: "currency", strong: true }] },
        ]), { data: offer });

        expect(normalize(mail.text)).toMatch(/Artikel\s+Preis\n/);
        expect(normalize(mail.text)).toMatch(/Flyer\s+120,00 €\nPapier: 135g\nFormat: A5\n/);
        expect(normalize(mail.text)).toMatch(/Gesamt\s+132,50 €/);
    });

    it("wraps a long description inside its column of the plain text", async () => {
        const notes = "Papier: 135g Bilderdruck glänzend, beidseitig bedruckt, Lieferung frei Haus innerhalb Deutschlands";
        const mail = await renderMail(template([positionsTable]), { data: { positions: [{ ...offer.positions[0], notes }] } });

        expect(Math.max(...mail.text.split("\n").map((line) => line.length))).toBeLessThan(80);
    });

    it("repeats a totals row per entry and sets the strong one off", async () => {
        const mail = await renderMail(template([{ type: "totals", rows: [
            { repeat: "{{context(record:/taxes;)}}", label: [{ text: "MwSt. " }, { text: "{{context(item:/rate;)}}", format: "percent" }], value: "{{context(item:/tax;)}}", format: "currency" },
            { label: "Gesamt", value: "{{context(record:/total;)}}", format: "currency", strong: true },
        ] }]), { data: { taxes: [{ rate: 0.19, tax: 19 }, { rate: 0.07, tax: 7 }], total: 126 } });

        const html = normalize(mail.html);
        expect(html).toContain("MwSt. 19 %");
        expect(html).toContain("MwSt. 7 %");
        expect(html).toContain(`<td style="color:#111111;font-family:Helvetica, Arial, sans-serif;font-size:14px;line-height:1.4;padding:4px 8px;font-weight:600;border-top:1px solid #111111">Gesamt</td>`);
        expect(html).toContain(`<td align="right" style="color:#111111;font-family:Helvetica, Arial, sans-serif;font-size:14px;line-height:1.4"><table`);
    });

    it("attaches an image once however often the mail shows it", async () => {
        const reads: string[] = [];
        const mail = await renderMail(template([positionsTable, { type: "image", asset: "Asset.logo", width: 40 }]), {
            data: offer,
            loadAsset: async (hid) => { reads.push(hid); return png(hid); },
        });

        expect(reads).toEqual(["Asset.logo"]);
        expect(mail.attachments).toEqual([{
            cid: expect.stringMatching(/^image1\.[0-9a-f-]{36}@herp$/),
            filename: "image1.png",
            contentType: "image/png",
            content: Buffer.from("Asset.logo"),
        }]);
        expect(mail.html.split(`src="cid:${mail.attachments[0]?.cid}"`).length - 1).toBe(3);
        // The size as CSS too: Apple Mail ignores the attributes on a cid: image.
        expect(mail.html).toContain(`width:151px" width="151"/>`);
    });

    it("gives every mail its own Content-IDs — clients cache inline images by cid across messages", async () => {
        const blocks: IMailTemplate["blocks"] = [{ type: "image", asset: "Asset.logo" }];
        const [first, second] = await Promise.all([1, 2].map(() => renderMail(template(blocks), { loadAsset: async () => png("logo") })));

        expect(first?.attachments[0]?.cid).not.toBe(second?.attachments[0]?.cid);
    });

    it("fits a cell image into its box as the PDF does, the picture's proportions kept", async () => {
        const table = (part: { width: number; height: number }) => template([{ type: "table", repeat: "{{context(record:/rows;)}}", columns: [{ cell: [{ image: "Asset.wide", ...part }] }] }]);
        const loadAsset = async (): Promise<IMailAsset> => ({ data: pngHeader(200, 100), contentType: "image/png" });

        const mail = await renderMail(table({ width: 20, height: 20 }), { data: { rows: [{}] }, loadAsset });
        const unknown = await renderMail(table({ width: 20, height: 20 }), { data: { rows: [{}] }, loadAsset: async () => png("no header") });

        expect(mail.html).toMatch(/<img [^>]*height="38" [^>]*style="[^"]*width:76px;height:38px;margin-top:8px" width="76"\/>/);
        expect(unknown.html).toMatch(/<img [^>]*style="[^"]*width:76px;margin-top:8px" width="76"\/>/);
        expect(unknown.html).not.toContain(`height="76"`);
    });

    it("takes the next fallback for an image a mail cannot show, and prints nothing without one", async () => {
        const loadAsset = async (hid: string): Promise<IMailAsset | undefined> => hid === "Asset.svg"
            ? { data: Buffer.from("<svg/>"), contentType: "image/svg+xml" }
            : hid === "Asset.jpg" ? { data: Buffer.from("JPG"), contentType: "image/jpeg; charset=binary" } : undefined;

        const mail = await renderMail(template([
            { type: "image", asset: "Asset.svg", fallback: ["Asset.jpg"] },
            { type: "image", asset: "Asset.missing" },
        ]), { loadAsset });

        expect(mail.attachments.map((attachment) => [attachment.filename, attachment.contentType])).toEqual([["image1.jpg", "image/jpeg"]]);
        expect((mail.html.match(/<img/g) ?? []).length).toBe(1);
    });

    it("inlines the images in the preview, where a browser resolves no cid", async () => {
        const mail = await renderMail(template([{ type: "image", asset: "Asset.logo" }]), { preview: true, loadAsset: async () => png("PNG") });

        expect(mail.html).toContain(`src="data:image/png;base64,${Buffer.from("PNG").toString("base64")}"`);
        expect(mail.attachments).toEqual([]);
    });

    it("marks slots editable in the preview only, a row's slot under the row's hid", async () => {
        const blocks: IMailTemplate["blocks"] = [{ type: "text", slot: "intro", value: "Hallo" }, positionsTable];
        const overrides = { "Content__x.1.notes": "Bearbeitet" };

        const preview = await renderMail(template(blocks), { data: offer, overrides, preview: true });
        const sent = await renderMail(template(blocks), { data: offer, overrides });

        expect(preview.html).toContain(`<div data-slot="intro" contenteditable="true">Hallo</div>`);
        expect(preview.html).toContain(`<div data-slot="Content__x.1.notes" contenteditable="true">Bearbeitet</div>`);
        // The emptied second row's notes stay editable in the preview.
        expect(preview.html).toContain(`data-slot="Content__x.2.notes"`);
        expect(sent.html).toContain("<div>Bearbeitet</div>");
        expect(sent.html).not.toContain("data-slot");
    });

    it("draws a spacer as a cell of its height and leaves it out of the plain text", async () => {
        const mail = await renderMail(template([{ type: "spacer", height: 8 }]));

        expect(mail.html).toContain(`<td height="30" style="color:#111111;font-family:Helvetica, Arial, sans-serif;font-size:1px;line-height:30px;height:30px" data-skip-in-text="true">`);
        expect(mail.text.trim()).toBe("");
    });

    it("puts columns side by side in a row, relative widths as percentages", async () => {
        const mail = await renderMail(template([{ type: "columns", columns: [
            { blocks: [{ type: "text", value: "links" }] },
            { width: 2, blocks: [{ type: "text", value: "rechts" }] },
        ] }]));

        expect(mail.html).toContain(`<td width="33.33%" valign="top" data-id="__react-email-column" style="vertical-align:top;padding-right:23px">`);
        expect(mail.html).toContain(`<td width="66.67%" valign="top" data-id="__react-email-column" style="vertical-align:top">`);
    });

    it("paints a button with its style token and places it by the token's align", async () => {
        const mail = await renderMail(template([{ type: "button", style: "cta", label: "Angebot {{context(record:/number;)}} ansehen", href: "https://example.org/{{context(record:/number;)}}" }], {
            styles: { cta: { background: "#0a5", color: "#fff", align: "center" } },
        }), { data: offer });

        expect(mail.html).toContain(`<td align="center"><a href=`);
        expect(mail.html).toMatch(/<a href="https:\/\/example.org\/A-1" class="herp-button" style="[^"]*background-color:#0a5;color:#fff/);
        expect(mail.html).toContain("Angebot A-1 ansehen");
        expect(mail.text).toContain("Angebot A-1 ansehen https://example.org/A-1");
    });

    it("draws no button that leads nowhere or somewhere unsafe", async () => {
        for (const href of ["javascript:alert(1)", "/relative", "{{context(record:/missing;)}}"]) {
            const mail = await renderMail(template([{ type: "button", label: "Klick", href }]), { data: {} });
            expect(mail.html).not.toContain("<a ");
        }
        expect((await renderMail(template([{ type: "button", label: "", href: "https://example.org" }]))).html).not.toContain("<a ");
    });

    it("refuses a block type it does not know, nested ones too", async () => {
        await expect(renderMail(template([{ type: "columns", columns: [{ blocks: [{ type: "barcode" } as never] }] }])))
            .rejects.toThrow(/Unknown block type "barcode"/);
        await expect(renderMail(template([{ type: "barcode" } as never]))).rejects.toThrow(/Unknown block type "barcode"/);
    });
});

describe("renderMail: markdown", () => {

    const markdown = (body: string, rest: Partial<IMailTemplate> = {}, data: unknown = {}) =>
        renderMail(template([{ type: "markdown", body }], rest), { data });

    /** The html the markdown block put into its cell. */
    const cell = (html: string) => /<div>([\s\S]*)<\/div><\/td>/.exec(html)?.[1] ?? "";

    it("makes paragraphs of empty lines and a line break of a single one", async () => {
        const mail = await markdown("Guten Tag,\n\nanbei das Angebot.\nViele Grüße");

        expect(cell(mail.html)).toMatch(/^<p style="margin:0 0 12px;[^"]*">Guten Tag,<\/p>\n<p style="margin:0 0 0;[^"]*">anbei das Angebot\.<br \/>\nViele Grüße<\/p>$/);
        expect(mail.text).toBe("Guten Tag,\n\nanbei das Angebot.\nViele Grüße");
    });

    it("draws bold, italic, underlined and inline code", async () => {
        const html = cell((await markdown("**fett**, *kursiv*, <u>unterstrichen</u> und `code`")).html);

        expect(html).toContain("<strong>fett</strong>, <em>kursiv</em>, <u>unterstrichen</u> und <code style=\"font-family:Menlo, Consolas, 'Courier New', monospace;font-size:13px\">code</code>");
    });

    it("underlines only a pair in one paragraph; a lone <u> or </u> stays text", async () => {
        const lone = cell((await markdown("Hallo <u>wichtig\n\nZweiter Absatz </u>")).html);

        expect(lone).not.toContain("<u>");
        expect(lone).not.toContain("</u>");
        expect(lone).toContain("Hallo &lt;u&gt;wichtig</p>");
        expect(lone).toContain("Zweiter Absatz &lt;/u&gt;</p>");
        expect(cell((await markdown("<u>a</u> <u>b")).html)).toContain("<u>a</u> &lt;u&gt;b");
        expect(cell((await markdown("**<u>fett</u>** und <u>**fett**</u>")).html))
            .toContain("<strong><u>fett</u></strong> und <u><strong>fett</strong></u>");
        // A pair across the end of a bold is no pair.
        expect(cell((await markdown("**a<u>b** c</u>")).html)).toContain("<strong>a&lt;u&gt;b</strong> c&lt;/u&gt;");
    });

    it("draws lists with margins Outlook reads, nested ones too", async () => {
        const html = cell((await markdown("- Flyer\n- Plakat\n  - A1\n\n1. eins\n2. zwei")).html);

        expect(html).toContain("<ul style=\"margin:0 0 12px 24px;padding:0\">");
        expect(html).toContain("<ul style=\"margin:4px 0 0 24px;padding:0\">");
        expect(html).toContain("<ol style=\"margin:0 0 0 24px;padding:0\">");
        expect(html).toMatch(/<li style="margin:0 0 4px;font-family:Helvetica, Arial, sans-serif;font-size:14px">Flyer<\/li>/);
    });

    it("keeps headings modest and in the mail's font", async () => {
        const html = cell((await markdown("# Angebot\n\n## Positionen\n\n### Details\n\nText", { page: { font: "Georgia" } })).html);

        expect(html).toContain("<h1 style=\"margin:0 0 8px;font-family:Georgia, Helvetica, Arial, sans-serif;font-size:20px;line-height:1.3;font-weight:600\">Angebot</h1>");
        expect(html).toMatch(/<h2 style="[^"]*font-size:18px[^"]*">Positionen<\/h2>/);
        expect(html).toMatch(/<h3 style="[^"]*font-size:16px[^"]*">Details<\/h3>/);
    });

    it("sets a quote off with a grey line at its left", async () => {
        const html = cell((await markdown("> Sie schrieben:\n> bitte bis Freitag")).html);

        expect(html).toMatch(/^<blockquote style="margin:0 0 0;padding:0 0 0 12px;border-left:3px solid #dddddd">\n<p [^>]*>Sie schrieben:<br \/>\nbitte bis Freitag<\/p>\n<\/blockquote>$/);
    });

    it("keeps a safe link and drops a javascript: or relative one, its text kept", async () => {
        const html = cell((await markdown("[Angebot](https://example.org/a?x=1&y=2) [klick](javascript:alert(1)) [intern](/mails) <javascript:alert(2)>")).html);

        expect(html).toContain("<a href=\"https://example.org/a?x=1&amp;y=2\">Angebot</a>");
        expect(html.match(/<a /g)).toHaveLength(1);
        expect(html).toContain(" klick intern javascript:alert(2)");
        expect(html).not.toContain("javascript:alert(1)");
    });

    it("links addresses and mail addresses written out, as mail programs do", async () => {
        const html = cell((await markdown("www.example.org oder info@example.org")).html);

        expect(html).toContain("<a href=\"http://www.example.org\" data-text-format=\"autoLink\">www.example.org</a>");
        expect(html).toContain("<a href=\"mailto:info@example.org\" data-text-format=\"autoLink\">info@example.org</a>");
    });

    it("writes a found address once in the plain text, a written link with its address", async () => {
        const mail = await markdown("Siehe [hier](https://example.org/a?x=1), www.example.org, info@example.org und https://example.org/b");

        expect(mail.text).toBe("Siehe hier https://example.org/a?x=1, www.example.org, info@example.org und https://example.org/b");
    });

    it("paints the links in the page's link colour", async () => {
        const html = cell((await markdown("[Angebot](https://example.org)", { page: { link: "#429DDA" } })).html);

        expect(html).toContain("<a href=\"https://example.org\" style=\"color:#429DDA\">Angebot</a>");
    });

    it("shows raw html as text", async () => {
        const mail = await markdown("<script>alert(1)</script> <b onclick=\"x()\">fett</b> <u onclick=\"x()\">u</u>");

        expect(mail.html).not.toContain("<script>");
        expect(cell(mail.html)).toContain("&lt;script&gt;alert(1)&lt;/script&gt; &lt;b onclick=&quot;x()&quot;&gt;fett&lt;/b&gt; &lt;u onclick=&quot;x()&quot;&gt;u&lt;/u&gt;");
    });

    it("draws no image of the markdown, only its alt text", async () => {
        const html = cell((await markdown("![Logo](https://example.org/logo.png) ![](cid:x)")).html);

        expect(html).not.toContain("<img");
        expect(html).toMatch(/^<p [^>]*>Logo <\/p>$/);
    });

    it("binds the body from a scope, and the bound text is never read as an expression again", async () => {
        const mail = await renderMail(template([{ type: "markdown", body: "{{context(reply:/text;)}}" }]), {
            scopes: { reply: { text: "Hallo **{{context(record:/number;)}}**" } },
            data: offer,
        });

        expect(cell(mail.html)).toContain("Hallo <strong>{{context(record:/number;)}}</strong>");
    });

    it("sits in the block frame with the style token's text, and draws nothing for an empty body", async () => {
        const mail = await markdown("Hallo", { styles: { intro: { color: "#ff0000", size: 12 } } });
        const styled = await renderMail(template([{ type: "markdown", style: "intro", body: "Hallo" }], { styles: { intro: { color: "#ff0000", size: 12 } } }));

        expect(mail.html).toMatch(/<td style="color:#111111;font-family:Helvetica, Arial, sans-serif;font-size:14px;line-height:1.4"><div><p /);
        expect(styled.html).toMatch(new RegExp(`<td style="[^"]*color:#ff0000[^"]*"><div><p style="margin:0 0 0;font-family:Helvetica, Arial, sans-serif;font-size:${ptToPx(12)}px">Hallo</p>`));
        expect((await markdown("{{context(record:/missing;)}}")).html).not.toContain("<div>");
    });

    it("has no slot in the preview — it is edited where its markdown comes from", async () => {
        const mail = await renderMail(template([{ type: "markdown", body: "Hallo" }]), { preview: true });

        expect(mail.html).not.toContain("data-slot");
        expect(mail.html).not.toContain("contenteditable");
    });

    it("reads well as plain text: paragraphs, lists, headings as typed, a quote without \"> \", links with their address", async () => {
        const mail = await markdown([
            "# Ihr Angebot",
            "",
            "Guten Tag,",
            "",
            "- 500 Flyer",
            "- 20 Plakate",
            "",
            "1. bestellen",
            "2. zahlen",
            "",
            "> Bitte bis Freitag",
            "",
            "Mehr unter [unserer Seite](https://example.org).",
        ].join("\n"));

        expect(mail.text).toBe([
            "Ihr Angebot",
            "",
            "Guten Tag,",
            "",
            " * 500 Flyer",
            " * 20 Plakate",
            "",
            " 1. bestellen",
            " 2. zahlen",
            "",
            // No "> ": mail programs and ownText would take the line for the quoted history.
            "Bitte bis Freitag",
            "",
            "Mehr unter unserer Seite https://example.org.",
        ].join("\n"));
    });
});

describe("renderMail: frame and page", () => {

    const frame: IMailFrame = {
        styles: { title: { color: "#0000ff" } },
        header: [{ type: "text", style: "title", value: "HEADER" }],
        footer: [{ type: "text", style: "title", value: "Gruß, {{context(currentUser:/realName;)}} von {{context(tenant:/title;)}}" }],
    };

    it("draws the frame's header, the mail, the frame's footer and then the mail's after, each part with its own styles", async () => {
        const mail = await renderMail(template(
            [{ type: "text", style: "title", value: "BODY" }],
            { styles: { title: { color: "#ff0000" } }, after: [{ type: "text", style: "title", value: "QUOTE" }] },
        ), { data: offer, frame, currentUser: { realName: "Johannes" }, tenant: { title: "HIS" } });

        const order = ["HEADER", "BODY", "Gruß, Johannes von HIS", "QUOTE"].map((text) => mail.text.indexOf(text));
        expect(order.every((at) => at >= 0)).toBe(true);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
        // The last colour written before a text is the one of its cell.
        const colorBefore = (text: string) => [...mail.html.slice(0, mail.html.indexOf(text)).matchAll(/color:(#[0-9a-f]{3,6})/gi)].at(-1)?.[1];
        expect(colorBefore("HEADER")).toBe("#0000ff");
        expect(colorBefore("BODY")).toBe("#ff0000");
        expect(colorBefore("QUOTE")).toBe("#ff0000");
    });

    it("leaves a mail without a look as the plain column it was: no wrapper, no style sheet", async () => {
        const mail = await renderMail(template([{ type: "text", value: "Hallo" }]), {});
        expect(mail.html).not.toContain("herp-page");
        expect(mail.html).not.toContain("<style");
    });

    it("carries the page's colour on a full-width table and its picture once on its cell, attached by cid", async () => {
        const mail = await renderMail(template([{ type: "text", value: "Hallo" }], {
            page: { background: "#f3fafe", backgroundImage: "Asset.arc", color: "#303841", link: "#429DDA" },
        }), { loadAsset: async () => png("arc") });

        expect(mail.html).toMatch(/<table[^>]*class="herp-page"[^>]*bgcolor="#f3fafe"/);
        // The picture is on the cell only, said not to repeat: the `background` attribute next to it always
        // tiles, and a picture on the table as well would be drawn below the cell's.
        const table = mail.html.match(/<table[^>]*class="herp-page"[^>]*>/)?.[0] ?? "";
        expect(table).not.toContain("background-image");
        expect(mail.html).toMatch(/<td class="herp-page-cell" style="padding:24px 16px;background-image:url\(cid:image1\.[^)"&]*@herp\);background-repeat:no-repeat;background-position:left top" background="cid:image1\.[^"]*@herp">/);
        expect(mail.html.match(/background-image/g)).toHaveLength(1);
        expect(mail.attachments.map((file) => file.filename)).toEqual(["image1.png"]);
        expect(mail.html).toMatch(/<td[^>]*color:#303841[^>]*>[\s\S]*Hallo/);
        expect(mail.html).toContain(".herp-page a:not(.herp-button){color:#429DDA}");
    });

    it("writes the dark colours and picture into a media query that wins over the inline colours", async () => {
        const mail = await renderMail(template([{ type: "text", value: "Hallo" }], {
            page: { background: "#f3fafe", dark: { background: "#303841", backgroundImage: "Asset.dark", color: "#fff", link: "#9cf" } },
        }), { preview: true, loadAsset: async () => png("dark") });

        expect(mail.html).toContain("<meta name=\"color-scheme\" content=\"light dark\"");
        // The colour on the page, the picture on the cell that carries the light one.
        expect(mail.html).toContain("@media (prefers-color-scheme: dark){.herp-page{background-color:#303841!important}");
        expect(mail.html).toMatch(/\.herp-page-cell\{background-image:url\("data:image\/png;base64,[^"]+"\)!important;background-repeat:no-repeat!important;background-position:left top!important\}/);
        expect(mail.html).toContain("body{background-color:#303841!important}");
        expect(mail.html).toContain(".herp-page td,.herp-page th,.herp-page div{color:#fff!important}");
        expect(mail.html).toContain(".herp-page a:not(.herp-button){color:#9cf!important}");
    });

    it("leaves out a colour css could not take as it is", async () => {
        const mail = await renderMail(template([{ type: "text", value: "Hallo" }], {
            page: { background: "red}</style><script>", link: "#429DDA" },
        }), {});
        expect(mail.html).not.toContain("<script>");
        expect(mail.html).toMatch(/bgcolor="#ffffff"/);
    });

    it("takes the frame's look under the mail's, the dark colours one by one", () => {
        expect(pageOf(
            { background: "#eee", color: "#333", dark: { background: "#000", color: "#fff" } },
            { color: "#111", dark: { color: "#ddd" } },
        )).toEqual({ background: "#eee", color: "#111", dark: { background: "#000", color: "#ddd" } });
        expect(pageOf(undefined, undefined)).toEqual({});
    });

    it("takes the width from the mail, else from the frame", async () => {
        const framed = await renderMail(template([]), { frame: { width: 640 } });
        expect(framed.html).toContain("max-width:640px");
        const own = await renderMail(template([], { width: 500 }), { frame: { width: 640 } });
        expect(own.html).toContain("max-width:500px");
    });

    it("puts the column at the left when the page asks for it, Outlook's table too", async () => {
        const left = await renderMail(template([{ type: "text", value: "Hallo" }]), { frame: { page: { align: "left" } } });
        expect(left.html).toMatch(/<table align="left"[^>]*style="max-width:600px;margin-left:0"/);
        expect(left.html).toContain(`<table role="presentation" align="left" width="600"`);
        const centred = await renderMail(template([{ type: "text", value: "Hallo" }]), {});
        expect(centred.html).toMatch(/<table align="center"[^>]*style="max-width:600px"/);
    });

    it("draws a round image as a circle", async () => {
        const mail = await renderMail(template([{ type: "image", asset: "Asset.avatar", width: 11, round: true }]), { loadAsset: async () => png("avatar") });
        expect(mail.html).toMatch(/<img[^>]*border-radius:50%/);
    });
});

describe("safeHref", () => {

    it("lets through what a mail may link to and nothing else", () => {
        expect(safeHref(" https://example.org ")).toBe("https://example.org");
        expect(safeHref("mailto:info@example.org")).toBe("mailto:info@example.org");
        expect(safeHref("tel:+49821")).toBe("tel:+49821");
        expect(safeHref("JavaScript:alert(1)")).toBeUndefined();
        expect(safeHref("data:text/html,x")).toBeUndefined();
    });
});

describe("intrinsicSize", () => {

    it("reads the size a PNG, a GIF and a JPEG state in their header", () => {
        const gif = Buffer.alloc(10);
        gif.write("GIF89a", 0, "ascii");
        gif.writeUInt16LE(320, 6);
        gif.writeUInt16LE(200, 8);
        // SOI, an APP0 segment of 16 bytes, then the SOF0 frame header: precision, height, width.
        const jpeg = Buffer.concat([
            Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.alloc(14),
            Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80]), Buffer.alloc(8),
        ]);

        expect(intrinsicSize(pngHeader(200, 100), "image/png")).toEqual({ width: 200, height: 100 });
        expect(intrinsicSize(gif, "image/gif")).toEqual({ width: 320, height: 200 });
        expect(intrinsicSize(jpeg, "image/jpeg")).toEqual({ width: 640, height: 480 });
        expect(intrinsicSize(Buffer.from("PNG"), "image/png")).toBeUndefined();
    });
});

describe("units", () => {

    it("converts mm and pt to whole px", () => {
        expect(mmToPx(4)).toBe(15);
        expect(mmToPx(25.4)).toBe(96);
        expect(ptToPx(9)).toBe(12);
        expect(ptToPx(6.5)).toBe(9);
    });
});
