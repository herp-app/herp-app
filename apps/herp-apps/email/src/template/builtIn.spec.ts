import { describe, expect, it } from "@jest/globals";
import { builtInTemplate, BUILT_IN_KEYS } from "./builtIn.js";
import { renderMail } from "./render.js";
import { missingSources, templateIssues } from "../mails/mailService.js";
import { ownText } from "../receive/ownText.js";

/**
 * @file Specs of the built-in templates: "reply" renders the reply text as
 * Markdown with its line breaks, then the answered mail quoted as plain text
 * under an "On …, … wrote:" header below an empty line (which ownText cuts
 * at), and needs both its sources; a quote typed in the Markdown stays in the
 * stored own text; "message" is a subject and a plain text. Both pass the block registry,
 * and every lookup hands out a copy of its own.
 */

const parent = {
    mailDate: "2026-11-03T10:00:00.000Z",
    mailFromName: "Max Muster",
    mailFrom: "max@kunde.example",
    mailText: "Hallo,\nich brauche 500 Flyer.\n\nMax",
};

const reply = { subject: "Re: Anfrage Flyer", text: "Guten Tag Herr Muster,\n\ngern machen wir Ihnen ein Angebot.\nViele Grüße" };

describe("built-in templates", () => {

    it("are reply and message, and pass the block registry", () => {
        expect(BUILT_IN_KEYS).toEqual(["reply", "message"]);
        for (const key of BUILT_IN_KEYS) expect(templateIssues(builtInTemplate(key)!)).toEqual([]);
        expect(builtInTemplate("offer")).toBeUndefined();
        expect(builtInTemplate("toString")).toBeUndefined();
        expect(builtInTemplate(undefined)).toBeUndefined();
    });

    it("hand out a copy each time, so a change to one never reaches the next mail", () => {
        const first = builtInTemplate("reply")!;
        first.blocks.length = 0;

        expect(builtInTemplate("reply")!.blocks.length).toBeGreaterThan(0);
    });

    it("reply: the text with its line breaks, then the answered mail quoted below a header after an empty line", async () => {
        const rendered = await renderMail(builtInTemplate("reply")!, { scopes: { reply, parent } });

        expect(rendered.subject).toBe("Re: Anfrage Flyer");
        expect(rendered.text).toBe([
            "Guten Tag Herr Muster,",
            "",
            "gern machen wir Ihnen ein Angebot.",
            "Viele Grüße",
            "",
            "On 03/11/2026, Max Muster <max@kunde.example> wrote:",
            "",
            "Hallo,",
            "ich brauche 500 Flyer.",
            "",
            "Max",
        ].join("\n"));
        expect(rendered.html).toMatch(/<p style="[^"]*">gern machen wir Ihnen ein Angebot\.<br \/>\nViele Grüße<\/p>/);
        // The stored own text drops the quote at its header.
        expect(ownText(rendered.text)).toBe("Guten Tag Herr Muster,\n\ngern machen wir Ihnen ein Angebot.\nViele Grüße");
    });

    it("reply: the text is Markdown, the quoted mail stays plain text", async () => {
        const rendered = await renderMail(builtInTemplate("reply")!, {
            scopes: {
                reply: { subject: "Re: Anfrage", text: "Gern **liefern** wir:\n\n- 500 Flyer\n- 20 Plakate" },
                parent: { ...parent, mailText: "Bitte **schnell** liefern:\n- Flyer" },
            },
        });

        expect(rendered.html).toContain("<strong>liefern</strong>");
        expect(rendered.html).toMatch(/<li style="[^"]*">500 Flyer<\/li>/);
        // The customer's text is never read as Markdown.
        expect(rendered.html).toContain("Bitte **schnell** liefern:<br/>- Flyer");
        expect(ownText(rendered.text)).toBe("Gern liefern wir:\n\n * 500 Flyer\n * 20 Plakate");
    });

    it("reply: a quote in the typed Markdown stays in the stored own text, the answered mail does not", async () => {
        const render = (text: string) => renderMail(builtInTemplate("reply")!, { scopes: { reply: { subject: "Re", text }, parent } });

        const first = await render("> Bitte bis Freitag liefern.\n\nDas klappt.");
        expect(ownText(first.text)).toBe("Bitte bis Freitag liefern.\n\nDas klappt.");

        const last = await render("Guten Tag,\n\ngern liefern wir.\n\n> Bitte bis Freitag liefern.");
        expect(ownText(last.text)).toBe("Guten Tag,\n\ngern liefern wir.\n\nBitte bis Freitag liefern.");
        expect(last.html).toMatch(/<blockquote style="[^"]*border-left:3px solid #dddddd">/);
    });

    it("reply: a sender without a name is quoted by the address", async () => {
        const rendered = await renderMail(builtInTemplate("reply")!, { scopes: { reply, parent: { ...parent, mailFromName: undefined } } });

        expect(rendered.text).toContain("\n\nOn 03/11/2026, <max@kunde.example> wrote:\n\n");
        expect(ownText(rendered.text)).not.toContain("wrote:");
    });

    it("reply: needs the reply and the answered mail; message: the message", () => {
        expect(missingSources(builtInTemplate("reply")!, { scopes: { reply } })).toEqual(["parent"]);
        expect(missingSources(builtInTemplate("reply")!, {})).toEqual(["reply", "parent"]);
        expect(missingSources(builtInTemplate("message")!, {})).toEqual(["message"]);
    });

    it("message: the subject and the text, nothing else", async () => {
        const rendered = await renderMail(builtInTemplate("message")!, { scopes: { message: { subject: "Ihr Termin", text: "Guten Tag,\nbis *morgen*.\n-- \nMax" } } });

        expect(rendered.subject).toBe("Ihr Termin");
        // Plain text: no Markdown is read, a signature line stays a line.
        expect(rendered.text).toBe("Guten Tag,\nbis *morgen*.\n--\nMax");
        expect(rendered.html).not.toContain("<em>");
        expect(rendered.html).not.toContain("<h2");
    });
});
