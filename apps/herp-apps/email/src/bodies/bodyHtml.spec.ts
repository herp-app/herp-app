/**
 * @jest-environment jsdom
 */
import { describe, expect, it } from "@jest/globals";
import { frameDocument, prepareBody, QUOTE_ATTRIBUTE } from "./bodyHtml.js";

/**
 * @file Specs of how a mail's html is made ready for the sandboxed frame, in a jsdom environment
 * (DOMParser, as the widget parses it): what runs, loads by itself or navigates is gone, links
 * open a new tab, pictures from the internet are noticed; the quoted history at the end is marked
 * for Thunderbird, Gmail, Outlook, Outlook on the web and Apple Mail — with the attribution line
 * above it —, from the attribution line on for a mail without a marker (herp's own reply), never a
 * forward, never a quote with an answer after it, never a mail that is nothing but a quote; and
 * the frame's document carries the
 * CSP first, the mail's styles in its head and the quote hidden until shown.
 */

/** A document parsed the way the widget parses the mail. */
function parsed(html: string): Document {
    return new DOMParser().parseFromString(html, "text/html");
}

function prepared(html: string) {
    return prepareBody(parsed(html));
}

/** The body as the frame shows it while the quote is folded: marked nodes left out. */
function visibleText(html: string): string {
    const doc = parsed(prepared(html).body);
    for (const node of Array.from(doc.querySelectorAll(`[${QUOTE_ATTRIBUTE}]`))) node.remove();
    const texts: string[] = [];
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push(node.textContent ?? "");
    return texts.join(" ").replace(/\s+/g, " ").trim();
}

describe("prepareBody — cleaning", () => {

    it("removes what runs, loads by itself or navigates", () => {
        const { body, styles } = prepared(`<html><head><meta http-equiv="refresh" content="0;url=https://evil.example"><base href="https://evil.example/"><link rel="stylesheet" href="https://evil.example/x.css"><script>alert(1)</script></head>
            <body onload="alert(1)"><p onclick="alert(1)">Hallo</p><iframe src="https://evil.example"></iframe><object data="x.swf"></object><embed src="x"><svg><script>alert(1)</script></svg>
            <form action="https://evil.example/steal"><button formaction="https://evil.example">Senden</button></form><a href="https://example.org" ping="https://evil.example/track">Link</a></body></html>`);

        expect(styles).toBe("");
        for (const gone of ["<meta", "<base", "<link", "<script", "<iframe", "<object", "<embed", "onload", "onclick", "action=", "ping="]) expect(body).not.toContain(gone);
        expect(body).toContain("<p>Hallo</p>");
    });

    it("leaves web, mail and phone links and opens them in a new tab; anything else loses its href", () => {
        const { body } = prepared(`<a href="https://example.org/a">web</a><a href="mailto:info@example.org">mail</a><a href="tel:+49821">phone</a><a href="#unten">anchor</a>
            <a href="java&#10;script:alert(1)">script</a><a href="cid:file@example.org">cid</a><a href="file:///etc/passwd">file</a><a href="data:text/html,x">data</a>`);
        const doc = parsed(body);
        const links = Array.from(doc.querySelectorAll("a")).map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("target"), a.getAttribute("rel")]);

        expect(links).toEqual([
            ["web", "https://example.org/a", "_blank", "noopener noreferrer"],
            ["mail", "mailto:info@example.org", "_blank", "noopener noreferrer"],
            ["phone", "tel:+49821", "_blank", "noopener noreferrer"],
            ["anchor", "#unten", null, null],
            ["script", null, null, null],
            ["cid", null, null, null],
            ["file", null, null, null],
            ["data", null, null, null],
        ]);
    });

    it("notices pictures from the internet — in an img, a background, an inline style or a style element — but not data or cid pictures", () => {
        expect(prepared('<img src="data:image/png;base64,AAAA"><img src="cid:logo@example.org">').externalImages).toBe(false);
        expect(prepared('<img src="https://tracker.example/pixel.gif">').externalImages).toBe(true);
        expect(prepared('<img src="//tracker.example/pixel.gif">').externalImages).toBe(true);
        expect(prepared('<table background="http://example.org/bg.jpg"><tr><td>x</td></tr></table>').externalImages).toBe(true);
        expect(prepared('<div style="background:url(\'https://example.org/bg.jpg\')">x</div>').externalImages).toBe(true);
        expect(prepared('<html><head><style>body{background:url(https://example.org/bg.jpg)}</style></head><body>x</body></html>').externalImages).toBe(true);
    });

    it("keeps the mail's head styles apart, and the body with its own attributes", () => {
        const { styles, body } = prepared('<html><head><style>p{color:red}</style></head><body style="font-family:Calibri" bgcolor="#ffffff"><p>x</p></body></html>');

        expect(styles).toBe("<style>p{color:red}</style>");
        expect(body).toMatch(/^<body style="font-family:Calibri" bgcolor="#ffffff">/);
    });
});

describe("prepareBody — the quoted history", () => {

    it("folds Thunderbird's quote from the line that names its writer", () => {
        const html = `<p>Passt so, danke!</p><p>-- <br>HIS Verkauf</p>
            <div class="moz-cite-prefix">Am 03.11.2026 um 10:12 schrieb Kunde:<br></div>
            <blockquote type="cite"><p>Anbei die Daten.</p></blockquote>`;

        expect(prepared(html).hasQuote).toBe(true);
        expect(visibleText(html)).toBe("Passt so, danke! -- HIS Verkauf");
    });

    it("folds Gmail's quote, and leaves a Gmail forward open", () => {
        const reply = `<div dir="ltr">Gerne, bis morgen.</div><br><div class="gmail_quote"><div dir="ltr" class="gmail_attr">Am Mo., 3. Nov. 2026 um 10:12 Uhr schrieb Verkauf &lt;verkauf@example.org&gt;:<br></div><blockquote class="gmail_quote"><div>Treffen morgen?</div></blockquote></div>`;
        const forward = `<div dir="ltr">Zur Info.</div><div class="gmail_quote"><div dir="ltr" class="gmail_attr">---------- Forwarded message ---------<br>From: Kunde</div><div>Die Bestellung.</div></div>`;

        expect(visibleText(reply)).toBe("Gerne, bis morgen.");
        expect(prepared(forward).hasQuote).toBe(false);
        expect(visibleText(forward)).toBe("Zur Info. ---------- Forwarded message --------- From: Kunde Die Bestellung.");
    });

    it("folds Outlook's quote from its bordered header block to the end, and leaves an Outlook forward open", () => {
        const reply = `<div class="WordSection1"><p class="MsoNormal">Ja, freigegeben.</p><p class="MsoNormal">&nbsp;</p>
            <div style="border:none;border-top:solid #E1E1E1 1.0pt;padding:3.0pt 0cm 0cm 0cm"><p class="MsoNormal"><b>Von:</b> Verkauf<br><b>Gesendet:</b> Montag<br><b>Betreff:</b> AW: Freigabe</p></div>
            <p class="MsoNormal">Bitte um Freigabe.</p><p class="MsoNormal">Gruß</p></div>`;
        const forward = reply.replace("AW: Freigabe", "WG: Freigabe");

        expect(visibleText(reply)).toBe("Ja, freigegeben.");
        expect(prepared(forward).hasQuote).toBe(false);
    });

    it("folds Outlook on the web's quote together with the line above it", () => {
        const html = `<div>Danke!</div><div id="appendonsend"></div><hr style="display:inline-block;width:98%" tabindex="-1"><div id="divRplyFwdMsg" dir="ltr"><b>Von:</b> Verkauf<br><b>Betreff:</b> Angebot</div><div>Anbei das Angebot.</div>`;
        const doc = parsed(prepared(html).body);

        expect(doc.querySelector("hr")?.hasAttribute(QUOTE_ATTRIBUTE)).toBe(true);
        expect(doc.querySelector("#appendonsend")?.hasAttribute(QUOTE_ATTRIBUTE)).toBe(true);
        expect(visibleText(html)).toBe("Danke!");
    });

    it("folds Apple Mail's quote with the attribution line above it", () => {
        const html = `<div>Super, danke.</div><div><br></div><div>Am 03.11.2026 um 10:12 schrieb Verkauf &lt;verkauf@example.org&gt;:</div><blockquote type="cite"><div>Hier das Angebot.</div></blockquote>`;
        const doc = parsed(prepared(html).body);

        expect(doc.querySelectorAll("div")[2]?.hasAttribute(QUOTE_ATTRIBUTE)).toBe(true);
        expect(visibleText(html)).toBe("Super, danke.");
    });

    it("leaves a quote open that has an answer after it, and a mail that is nothing but a quote", () => {
        const inline = `<p>Zu Ihren Fragen:</p><blockquote type="cite"><p>Welche Auflage?</p></blockquote><p>500 Stück.</p>`;
        const onlyQuote = `<blockquote type="cite"><p>Anbei die Daten.</p></blockquote>`;

        expect(prepared(inline).hasQuote).toBe(false);
        expect(prepared(onlyQuote).hasQuote).toBe(false);
        expect(visibleText(onlyQuote)).toBe("Anbei die Daten.");
    });

    it("folds a mail without a marker from its attribution line on — herp's own reply, a plain Outlook mail", () => {
        const herpReply = `<table><tbody><tr><td><div>Hallo, ok das ist schon ok so! Danke :)<br/><br/></div></td></tr></tbody></table>
            <table><tbody><tr><td style="color:#555555"><div>On 29/10/2026, Kunde &lt;kunde@example.org&gt; wrote:</div></td></tr><tr><td height="8"> </td></tr></tbody></table>
            <table><tbody><tr><td style="color:#555555"><div>Ich brauche noch etwas Zeit.</div></td></tr></tbody></table>`;
        const plain = `<p>Passt.</p><p>Am 03.11.2026 um 10:12 schrieb Verkauf &lt;verkauf@example.org&gt;:</p><p>Hier das Angebot.</p>`;
        const notAQuote = `<p>Herr Müller schrieb mir dazu:</p><p>Die Auflage bleibt.</p>`;

        expect(visibleText(herpReply)).toBe("Hallo, ok das ist schon ok so! Danke :)");
        expect(visibleText(plain)).toBe("Passt.");
        expect(prepared(notAQuote).hasQuote).toBe(false);
    });

    it("marks loose text of the history too", () => {
        const html = `<div>Danke!</div><div class="moz-cite-prefix">Am 03.11.2026 schrieb Kunde:</div>loser Text am Ende`;

        expect(visibleText(html)).toBe("Danke!");
    });
});

describe("frameDocument", () => {

    const body = prepared(`<html><head><style>p{color:red}</style></head><body><p>Danke!</p><div class="moz-cite-prefix">Am 03.11.2026 schrieb Kunde:</div><blockquote type="cite">Alt</blockquote></body></html>`);

    it("puts the CSP first — the mail's own styles and data pictures only — and the mail's styles into the head", () => {
        const doc = parsed(frameDocument(body, { showQuote: false, loadImages: false }));
        const first = doc.head.querySelector("meta[http-equiv]");

        expect(doc.head.children[1]).toBe(first);
        expect(first?.getAttribute("content")).toBe("default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:");
        expect(doc.head.querySelector('meta[name="referrer"]')?.getAttribute("content")).toBe("no-referrer");
        expect(Array.from(doc.head.querySelectorAll("style")).map((style) => style.textContent)).toContain("p{color:red}");
        expect(doc.body.querySelector("p")?.textContent).toBe("Danke!");
    });

    it("allows pictures from the internet only when asked, and hides the quote until shown", () => {
        const folded = frameDocument(body, { showQuote: false, loadImages: false });
        const open = frameDocument(body, { showQuote: true, loadImages: true });

        expect(folded).toContain(`[${QUOTE_ATTRIBUTE}]{display:none!important}`);
        expect(open).not.toContain(`[${QUOTE_ATTRIBUTE}]{display:none!important}`);
        expect(open).toContain("img-src data: https: http:");
    });
});
