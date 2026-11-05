import { describe, expect, it } from "@jest/globals";
import type { IAnsweredMail } from "./reply.js";
import { addressList, replyRecipients, replySubject } from "./reply.js";
import { parseRecipients } from "./headers.js";

/**
 * @file Specs of the reply rules: an answer to an incoming mail goes to its
 * Reply-To, else its sender, with the other recipients in copy; an answer to
 * a mail we sent goes to its recipients again; our own addresses never get
 * it; everything lower-cased, each once, in order, as bare addresses the
 * recipients input reads back unchanged — and the subject with one "Re: ".
 */

const OWN = ["verkauf@his-print.de", "info@his-print.de"];

function mail(overrides: Partial<IAnsweredMail> = {}): IAnsweredMail {
    return { direction: "in", from: "kunde@example.org", replyTo: [], to: ["verkauf@his-print.de"], cc: [], subject: "Anfrage", ...overrides };
}

describe("replyRecipients", () => {

    it("answers an incoming mail to its sender and copies the others it went to, without our own addresses", () => {
        const recipients = replyRecipients(mail({ to: ["verkauf@his-print.de", "chef@example.org"], cc: ["info@his-print.de", "lager@example.org"] }), OWN);

        expect(recipients).toEqual({ to: ["kunde@example.org"], cc: ["chef@example.org", "lager@example.org"] });
    });

    it("answers to the Reply-To of an incoming mail instead of its sender, and copies nobody twice", () => {
        const recipients = replyRecipients(mail({
            from: "noreply@shop.example",
            replyTo: ["max@kunde.example", "einkauf@kunde.example"],
            to: ["verkauf@his-print.de", "max@kunde.example"],
            cc: ["chef@example.org", "Chef@Example.org"],
        }), OWN);

        expect(recipients).toEqual({ to: ["max@kunde.example", "einkauf@kunde.example"], cc: ["chef@example.org"] });
    });

    it("answers a mail we sent to its recipients again, its copies in copy, our own addresses left out", () => {
        const recipients = replyRecipients(mail({
            direction: "out",
            from: "verkauf@his-print.de",
            to: ["kunde@example.org", "info@his-print.de"],
            cc: ["kunde@example.org", "chef@example.org", "verkauf@his-print.de"],
        }), OWN);

        expect(recipients).toEqual({ to: ["kunde@example.org"], cc: ["chef@example.org"] });
    });

    it("lower-cases, keeps the first of each address in order and leaves out what is no address", () => {
        const recipients = replyRecipients(mail({
            replyTo: ["Max@Kunde.Example", "max@kunde.example", "", "undisclosed-recipients"],
            to: ["B@example.org", "a@example.org", "b@example.org", "Muster, Max <m@example.org>"],
        }), ["VERKAUF@his-print.de"]);

        expect(recipients).toEqual({ to: ["max@kunde.example"], cc: ["b@example.org", "a@example.org"] });
    });

    it("has nobody to answer when an incoming mail names neither a Reply-To nor a sender", () => {
        expect(replyRecipients(mail({ from: undefined }), OWN)).toEqual({ to: [], cc: [] });
    });
});

describe("addressList", () => {

    it("writes bare addresses the recipients input reads back as they are", () => {
        const { to, cc } = replyRecipients(mail({ to: ["verkauf@his-print.de", "chef@example.org", "lager@example.org"] }), OWN);

        expect(addressList(to)).toBe("kunde@example.org");
        expect(addressList(cc)).toBe("chef@example.org, lager@example.org");
        expect(parseRecipients(addressList(cc)).map((recipient) => recipient.address)).toEqual(cc);
        expect(addressList([])).toBe("");
    });
});

describe("replySubject", () => {

    it("puts one Re: in front of the subject without the markers it collected", () => {
        expect(replySubject("AW: Re: Anfrage Flyer")).toBe("Re: Anfrage Flyer");
        expect(replySubject("Anfrage Flyer")).toBe("Re: Anfrage Flyer");
        expect(replySubject(undefined)).toBe("Re: ");
    });
});
