import { describe, expect, it } from "@jest/globals";
import { TECHNICAL_KEYWORDS, isJunk, matchesRule, passesInbox, sameKeywords, termKeyOf, userKeywords } from "./keywords.js";

/**
 * @file Specs of IMAP keywords as tags: the user's tags are the flags without a
 * backslash and without a technical marker (compared in any case), each tag
 * once and sorted; two tag lists are compared without regard to order; junk
 * is $Junk or Junk in any case; a keyword's term key is made the way the core
 * makes it; the import rule takes every mail, only mails with its tag (a term
 * key, matched in any case or through the vocabulary's terms, nothing without
 * a tag) or only mails with any tag, and the inbox never takes junk.
 */

describe("userKeywords", () => {

    it("leaves out the system flags and the technical markers, in any case", () => {
        expect(userKeywords(["\\Seen", "\\Flagged", "$Forwarded", "$MDNSent", "$Junk", "$NotJunk", "Junk", "NotJunk", "NonJunk", "$Phishing", "$SubmitPending", "$Submitted", "$MailFlagBit0", "$mailflagbit1", "$MAILFLAGBIT2"])).toEqual([]);
        expect(TECHNICAL_KEYWORDS.size).toBe(13);
    });

    it("keeps the user's tags, each once in its first spelling, sorted without regard to case", () => {
        expect(userKeywords(["Rechnung", "\\Seen", "angebot", "$label1", "rechnung", " Druck "])).toEqual(["$label1", "angebot", "Druck", "Rechnung"]);
        expect(userKeywords(new Set(["b", "A"]))).toEqual(["A", "b"]);
        expect(userKeywords([])).toEqual([]);
    });
});

describe("sameKeywords", () => {

    it("compares without regard to order, but a changed spelling is a change", () => {
        expect(sameKeywords(["a", "b"], ["b", "a"])).toBe(true);
        expect(sameKeywords([], [])).toBe(true);
        expect(sameKeywords(["a"], ["A"])).toBe(false);
        expect(sameKeywords(["a"], ["a", "b"])).toBe(false);
    });
});

describe("termKeyOf", () => {

    it("makes the key the core makes of a new term's label", () => {
        expect(termKeyOf("jh")).toBe("jh");
        expect(termKeyOf("Invoice")).toBe("invoice");
        expect(termKeyOf("$label1")).toBe("label1");
        expect(termKeyOf("Größe-Prüfen")).toBe("grossePrufen");
        expect(termKeyOf("2nd try")).toBe("ndTry");
    });

    it("gives nothing for a keyword without a letter, which the core would call \"term\"", () => {
        expect(termKeyOf("123")).toBeUndefined();
        expect(termKeyOf("$%")).toBeUndefined();
    });
});

describe("isJunk", () => {

    it("finds $Junk and Junk in any case, and nothing else", () => {
        expect(isJunk(["\\Seen", "$Junk"])).toBe(true);
        expect(isJunk(["junk"])).toBe(true);
        expect(isJunk(["$NotJunk", "NonJunk", "Junkmail"])).toBe(false);
    });
});

describe("matchesRule and passesInbox", () => {

    it("takes every mail with the rule all", () => {
        expect(matchesRule({ importRule: "all" }, [])).toBe(true);
    });

    it("takes only mails with the tag for the rule keyword, in any case, and none without a tag", () => {
        const rule = { importRule: "keyword" as const, importTag: "Herp" };

        expect(matchesRule(rule, ["\\Seen", "herp"])).toBe(true);
        expect(matchesRule(rule, ["HERP"])).toBe(true);
        expect(matchesRule(rule, ["herp-later", "Rechnung"])).toBe(false);
        expect(matchesRule({ importRule: "keyword" }, ["herp"])).toBe(false);
        expect(matchesRule({ importRule: "keyword", importTag: "  " }, ["herp"])).toBe(false);
    });

    it("takes a mail whose keyword is the rule's term key, as the core made the key of it", () => {
        const rule = { importRule: "keyword" as const, importTag: "label1" };

        expect(matchesRule(rule, ["$label1"])).toBe(true);
        expect(matchesRule(rule, ["$Label1"])).toBe(true);
        expect(matchesRule(rule, ["$label2"])).toBe(false);
        expect(matchesRule({ importRule: "keyword", importTag: "johannesHoffmann" }, ["Johannes Hoffmann"])).toBe(true);
        // A technical marker is no tag, also when the rule names it.
        expect(matchesRule({ importRule: "keyword", importTag: "forwarded" }, ["$Forwarded"])).toBe(false);
    });

    it("takes a mail whose keyword fits the rule's term by the vocabulary, when the caller hands its terms over", () => {
        const rule = { importRule: "keyword" as const, importTag: "jh2" };
        const termOf = (keyword: string, key: string) => keyword.toLowerCase() === "jh" && key === "jh2";

        expect(matchesRule(rule, ["jh"])).toBe(false);
        expect(matchesRule(rule, ["JH"], termOf)).toBe(true);
        expect(passesInbox(rule, ["jh"], termOf)).toBe(true);
        expect(passesInbox(rule, ["jh", "$Junk"], termOf)).toBe(false);
        expect(matchesRule(rule, ["Rechnung"], termOf)).toBe(false);
    });

    it("takes only mails with a user tag for the rule anyKeyword — a technical marker is none", () => {
        expect(matchesRule({ importRule: "anyKeyword" }, ["\\Seen", "Rechnung"])).toBe(true);
        expect(matchesRule({ importRule: "anyKeyword" }, ["\\Seen", "$Forwarded", "$NotJunk"])).toBe(false);
    });

    it("never takes junk into the inbox, whatever the rule", () => {
        expect(passesInbox({ importRule: "all" }, ["$Junk"])).toBe(false);
        expect(passesInbox({ importRule: "keyword", importTag: "herp" }, ["herp", "Junk"])).toBe(false);
        expect(passesInbox({ importRule: "all" }, ["$NotJunk"])).toBe(true);
        expect(passesInbox({ importRule: "keyword", importTag: "herp" }, ["herp"])).toBe(true);
    });
});
