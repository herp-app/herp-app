import { describe, expect, it } from "@jest/globals";
import { messageIdFor, normalizeSubject, parseRecipients, replyHeaders } from "./headers.js";

/**
 * @file Specs of an outgoing mail's headers: a Message-ID a re-run reproduces,
 * the threading headers of a reply, the subject a conversation is filed under,
 * and the recipients a workflow hands in.
 */

describe("messageIdFor", () => {

    it("gives the same key the same id, under the sender's domain", () => {
        const id = messageIdFor("job-1:send", "Verkauf@his-print.de");

        expect(id).toMatch(/^<[0-9a-f]{32}@his-print\.de>$/);
        expect(messageIdFor("job-1:send", "verkauf@his-print.de")).toBe(id);
        expect(messageIdFor("job-1:send:loop[1]", "verkauf@his-print.de")).not.toBe(id);
    });

    it("writes an umlaut domain as punycode, as a header without SMTPUTF8 must be", () => {
        expect(messageIdFor("job-1:send", "info@müller-druck.de")).toMatch(/@xn--mller-druck-thb\.de>$/);
    });
});

describe("replyHeaders", () => {

    it("answers the parent and carries its references on", () => {
        expect(replyHeaders({ messageId: "<c@x>", references: ["<a@x>", "<b@x>"] }))
            .toEqual({ inReplyTo: "<c@x>", references: ["<a@x>", "<b@x>", "<c@x>"] });
    });

    it("takes the parent's In-Reply-To when it has no references", () => {
        expect(replyHeaders({ messageId: "<b@x>", inReplyTo: "<a@x>", references: [] }))
            .toEqual({ inReplyTo: "<b@x>", references: ["<a@x>", "<b@x>"] });
    });

    it("keeps the first and the newest ids of a long thread", () => {
        const references = Array.from({ length: 20 }, (_, index) => `<${index}@x>`);
        const reply = replyHeaders({ messageId: "<20@x>", references });

        expect(reply.references).toHaveLength(11);
        expect(reply.references[0]).toBe("<0@x>");
        expect(reply.references.at(-1)).toBe("<20@x>");
    });

    it("threads nothing under a parent without a Message-ID", () => {
        expect(replyHeaders({ references: [] })).toEqual({ references: [] });
    });
});

describe("normalizeSubject", () => {

    it("drops answer and forward markers, repeated and numbered ones too", () => {
        expect(normalizeSubject("Re: AW: Fwd: Angebot A-1")).toBe("Angebot A-1");
        expect(normalizeSubject("WG: Re[2]: Angebot")).toBe("Angebot");
        expect(normalizeSubject("Retouren und Reklamation")).toBe("Retouren und Reklamation");
    });
});

describe("parseRecipients", () => {

    it("reads a comma list and a list of strings, names included", () => {
        expect(parseRecipients("Max Muster <Max@Example.org>, info@example.org")).toEqual([
            { name: "Max Muster", address: "max@example.org" },
            { name: "", address: "info@example.org" },
        ]);
        expect(parseRecipients(["a@example.org", "", "b@example.org"]).map((recipient) => recipient.address))
            .toEqual(["a@example.org", "b@example.org"]);
        expect(parseRecipients(undefined)).toEqual([]);
    });

    it("takes one address per line as a list", () => {
        expect(parseRecipients("a@example.org\r\nMax <b@example.org>\n\n").map((recipient) => recipient.address))
            .toEqual(["a@example.org", "b@example.org"]);
    });

    it("refuses addresses separated by spaces only, which would turn into a display name", () => {
        expect(() => parseRecipients("a@example.org b@example.org")).toThrow(/Not an e-mail address: "a@example.org b@example.org"/);
        expect(() => parseRecipients("Max <a@example.org> b@example.org")).toThrow(/Not an e-mail address/);
        // A quoted address as the name is no second recipient.
        expect(parseRecipients('"a@example.org" <a@example.org>').map((recipient) => recipient.address)).toEqual(["a@example.org"]);
    });

    it("refuses what is no address, naming it", () => {
        expect(() => parseRecipients("Max Muster")).toThrow(/Not an e-mail address: "Max Muster"/);
        expect(() => parseRecipients([42])).toThrow(/Not a recipient: 42/);
    });
});
