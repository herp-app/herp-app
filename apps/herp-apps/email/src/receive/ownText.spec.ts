import { describe, expect, it } from "@jest/globals";
import { ownText } from "./ownText.js";

/**
 * @file Specs of a received mail's own text: the quoted history below the answer goes — Gmail's
 * "Am … schrieb …:" and "On … wrote:" with `>` lines, Outlook's "Von: … Gesendet: …" block behind its
 * underscores — while the answer, its signature and a reply written between quotes stay, pictures
 * written into the text as data URIs go, and a text that is only a quote, or none at all, comes back
 * as it was.
 */

describe("ownText", () => {
    it("drops a German Gmail history", () => {
        const text = [
            "Danke, passt so.",
            "",
            "Am Di., 28. Okt. 2026 um 10:12 Uhr schrieb HIS Verkauf <verkauf@example.test>:",
            "> Sehr geehrter Herr Kunde,",
            "> anbei unser Angebot A-2644001.",
        ].join("\n");
        expect(ownText(text)).toBe("Danke, passt so.");
    });

    it("drops an English history", () => {
        const text = [
            "Sounds good, go ahead.",
            "",
            "On Tue, Oct 28, 2026 at 10:12 AM HIS Sales <sales@example.test> wrote:",
            "> Please find our offer attached.",
        ].join("\n");
        expect(ownText(text)).toBe("Sounds good, go ahead.");
    });

    it("drops an Outlook history behind its separator, keeping the greeting", () => {
        const text = [
            "Hallo,",
            "bitte so drucken.",
            "",
            "Viele Grüße",
            "Max Kunde",
            "",
            "________________________________",
            "Von: HIS Verkauf <verkauf@example.test>",
            "Gesendet: Dienstag, 28. Oktober 2026 10:12",
            "An: Max Kunde <kunde@example.org>",
            "Betreff: Ihr Angebot A-2644001",
            "",
            "Sehr geehrter Herr Kunde,",
            "anbei unser Angebot.",
        ].join("\n");
        expect(ownText(text)).toBe("Hallo,\nbitte so drucken.\n\nViele Grüße\nMax Kunde");
    });

    it("drops a history behind \"Ursprüngliche Nachricht\" and an English Outlook block", () => {
        const german = [
            "Bitte noch 200 Stück dazu.",
            "",
            "-----Ursprüngliche Nachricht-----",
            "Von: HIS Verkauf <verkauf@example.test>",
            "Gesendet: Dienstag, 28. Oktober 2026 10:12",
            "Betreff: Auftrag 264244358",
            "",
            "Ihr Auftrag ist eingegangen.",
        ].join("\n");
        expect(ownText(german)).toBe("Bitte noch 200 Stück dazu.");
        const english = [
            "Thanks!",
            "",
            "From: HIS Sales <sales@example.test>",
            "Sent: Tuesday, October 28, 2026 10:12 AM",
            "To: Max <max@example.org>",
            "Subject: Order",
            "",
            "Your order has arrived.",
        ].join("\n");
        expect(ownText(english)).toBe("Thanks!");
    });

    it("keeps the signature of the answer", () => {
        const text = [
            "Passt.",
            "",
            "-- ",
            "Max Kunde",
            "Tel. 0821 123456",
            "",
            "Am 28.10.2026 um 10:12 schrieb HIS Verkauf <verkauf@example.test>:",
            "> Ihr Angebot",
        ].join("\n");
        expect(ownText(text)).toBe("Passt.\n\n-- \nMax Kunde\nTel. 0821 123456");
    });

    it("keeps a reply written between the quotes", () => {
        const text = [
            "> Welches Papier?",
            "300 g matt.",
            "> Wie viele?",
            "500 Stück.",
        ].join("\n");
        expect(ownText(text)).toBe(text);
    });

    it("drops pictures written into the text as data URIs", () => {
        const logo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
        const text = ["Danke für den Auftrag.", "", "Viele Grüße", `[${logo}]`, "", "", "ISO 9001:2015"].join("\n");
        expect(ownText(text)).toBe("Danke für den Auftrag.\n\nViele Grüße\n\nISO 9001:2015");
        expect(ownText(`Logo <${logo}> und ${logo} Ende`)).toBe("Logo  und  Ende");
        expect(ownText("data: keine Bilddaten")).toBe("data: keine Bilddaten");
    });

    it("keeps a text that is only a quote, or has none", () => {
        expect(ownText("> nur weitergeleitet")).toBe("> nur weitergeleitet");
        expect(ownText("Hallo, kurze Frage.")).toBe("Hallo, kurze Frage.");
        expect(ownText("")).toBe("");
        expect(ownText(undefined)).toBeUndefined();
    });
});
