import { describe, expect, it } from "@jest/globals";
import type { ISystemLog } from "./systemLog.js";
import { HerpMailSource } from "../mails/herpSource.js";
import { FakeHerp } from "../testing/fakeHerp.js";
import { MailTagVocabulary, TAG_VOCABULARY } from "./tagVocabulary.js";

/**
 * @file Specs of the tags as terms of the vocabulary "mailTags", against the
 * in-memory herp and its vocabulary routes: a new keyword is added as a term
 * (its key made by the core from the keyword) and its key handed back; a term
 * that exists is not added again, also after an admin renamed its label or
 * when the keyword comes in another case; the vocabulary is created when it is
 * missing (once, also for passes that start together, and by ensure() before
 * any tag); a retired term is left out and told once, an active term with the
 * keyword as its label is taken instead, and a retired term a mail holds stays
 * at its place; a refused add counts as retired only when the vocabulary says
 * so, else it is a failure; a failing vocabulary gives no tags and is told
 * once in the system log; a pass reads the vocabulary once, and only when a
 * mail has tags or the rule needs the terms (load, isTermOf).
 */

/** A system log that keeps what it was told. */
class RecordingLog implements ISystemLog {
    public readonly errors: Array<{ subject: string; message: string }> = [];
    public readonly resolvedSubjects: string[] = [];

    public error(subject: string, message: string): void {
        this.errors.push({ subject, message });
    }

    public resolved(subject: string): void {
        this.resolvedSubjects.push(subject);
    }
}

/** A source that counts its reads of the vocabulary. */
class CountingSource extends HerpMailSource {
    public reads = 0;

    public override vocabulary(name: string) {
        this.reads++;
        return super.vocabulary(name);
    }
}

function setup() {
    const herp = new FakeHerp();
    const source = new CountingSource(herp.content, herp.rest);
    const log = new RecordingLog();
    const warnings: string[] = [];
    const tags = new MailTagVocabulary(source, log, (message) => warnings.push(message));
    return { herp, source, log, warnings, tags };
}

describe("MailTagVocabulary", () => {

    it("adds a new keyword as a term and hands back the key the core made of it", async () => {
        const { herp, tags } = setup();
        herp.addVocabulary(TAG_VOCABULARY, { invoice: { label: "Invoice", active: true } });

        const keys = await tags.pass().keysOf(["\\Seen", "Invoice", "$label1", "$Forwarded"]);

        expect(keys).toEqual(["label1", "invoice"]);
        expect(herp.vocabularyCalls).toEqual([`POST /vocabularies/${TAG_VOCABULARY}/terms $label1`]);
        expect(herp.terms(TAG_VOCABULARY)).toEqual({ invoice: { label: "Invoice", active: true }, label1: { label: "$label1", active: true } });
    });

    it("does not add a term that exists: renamed by an admin, or the keyword in another case", async () => {
        const { herp, tags } = setup();
        herp.addVocabulary(TAG_VOCABULARY, {
            jh: { label: "Johannes Hoffmann", active: true },
            invoice: { label: "Invoice", active: true },
            urgent: { label: "Express", active: true },
        });

        expect(await tags.pass().keysOf(["jh", "INVOICE", "Urgent"])).toEqual(["invoice", "jh", "urgent"]);
        expect(herp.vocabularyCalls).toEqual([]);
    });

    it("finds a term by its label when the core made another key of it", async () => {
        const { herp, tags } = setup();
        herp.addVocabulary(TAG_VOCABULARY, { term: { label: "1", active: true } });

        expect(await tags.pass().keysOf(["1"])).toEqual(["term"]);
        expect(herp.vocabularyCalls).toEqual([]);
    });

    it("creates the vocabulary when it is missing, then adds the terms", async () => {
        const { herp, tags } = setup();

        const keys = await tags.pass().keysOf(["Rechnung"]);

        expect(keys).toEqual(["rechnung"]);
        expect(herp.vocabularyCalls).toEqual([`POST /vocabularies ${TAG_VOCABULARY}`, `POST /vocabularies/${TAG_VOCABULARY}/terms Rechnung`]);
        expect(herp.all("vocabularies", "default", "system")).toEqual([expect.objectContaining({ name: TAG_VOCABULARY, label: "Mail tags", terms: { rechnung: { label: "Rechnung", active: true } } })]);
    });

    it("takes the vocabulary another process created a moment earlier", async () => {
        const { herp, source, log } = setup();
        // The first read finds nothing; the vocabulary appears before the create.
        let first = true;
        const racing = Object.assign(Object.create(source) as CountingSource, {
            vocabulary: async (name: string) => {
                if (first) {
                    first = false;
                    herp.addVocabulary(TAG_VOCABULARY, { herp: { label: "herp", active: true } });
                    return undefined;
                }
                return source.vocabulary(name);
            },
        });

        expect(await new MailTagVocabulary(racing, log, () => undefined).pass().keysOf(["herp"])).toEqual(["herp"]);
        expect(log.errors).toEqual([]);
    });

    it("leaves a retired term out, does not add it again and tells it once", async () => {
        const { herp, tags, warnings } = setup();
        herp.addVocabulary(TAG_VOCABULARY, { herp: { label: "herp", active: true }, old: { label: "Alt", active: false } });

        expect(await tags.pass().keysOf(["herp", "old"])).toEqual(["herp"]);
        expect(await tags.pass().keysOf(["Alt"])).toEqual([]);

        expect(herp.vocabularyCalls).toEqual([]);
        expect(herp.terms(TAG_VOCABULARY)?.old).toEqual({ label: "Alt", active: false });
        expect(warnings).toHaveLength(2);
        expect(await tags.pass().keysOf(["old", "Alt"])).toEqual([]);
        expect(warnings).toHaveLength(2);
    });

    it("leaves a keyword out when its term was retired after the pass read the vocabulary", async () => {
        const { herp, source, log } = setup();
        herp.addVocabulary(TAG_VOCABULARY, { neu: { label: "Neu", active: false } });
        const warnings: string[] = [];
        // The pass reads the vocabulary before the admin retired the term: it does not know it.
        let first = true;
        const stale = Object.assign(Object.create(source) as CountingSource, {
            vocabulary: async (name: string) => {
                const found = await source.vocabulary(name);
                if (!first || !found) return found;
                first = false;
                return { ...found, terms: {} };
            },
        });

        expect(await new MailTagVocabulary(stale, log, (message) => warnings.push(message)).pass().keysOf(["Neu"])).toEqual([]);
        expect(herp.vocabularyCalls).toEqual([`POST /vocabularies/${TAG_VOCABULARY}/terms Neu`]);
        expect(warnings).toHaveLength(1);
        expect(log.errors).toEqual([]);
    });

    it("gives no tags when the core refuses a term for another reason, such as a vocabulary deleted meanwhile", async () => {
        const { herp, source, log } = setup();
        const hid = herp.addVocabulary(TAG_VOCABULARY);
        const warnings: string[] = [];
        const deleting = Object.assign(Object.create(source) as CountingSource, {
            addVocabularyTerm: (vocabulary: string, label: string) => {
                herp.records.delete(hid);
                return source.addVocabularyTerm(vocabulary, label);
            },
        });

        expect(await new MailTagVocabulary(deleting, log, (message) => warnings.push(message)).pass().keysOf(["Neu"])).toBeUndefined();
        expect(warnings).toEqual([]);
        expect(log.errors).toHaveLength(1);
        expect(log.errors[0]?.message).toContain("does not exist");
    });

    it("takes an active term with the keyword as its label when the term of the keyword's own key was retired", async () => {
        const { herp, tags, warnings } = setup();
        herp.addVocabulary(TAG_VOCABULARY, { jh: { label: "jh (old)", active: false }, jh2: { label: "jh", active: true } });

        expect(await tags.pass().keysOf(["jh"])).toEqual(["jh2"]);
        expect(herp.vocabularyCalls).toEqual([]);
        expect(warnings).toEqual([]);
    });

    it("keeps the term a mail holds, also a retired one, at its place", async () => {
        const { herp, tags, warnings } = setup();
        herp.addVocabulary(TAG_VOCABULARY, {
            jh: { label: "jh (old)", active: false },
            jh2: { label: "jh", active: true },
            alt: { label: "Alt", active: false },
            neu: { label: "neu", active: true },
        });
        const pass = tags.pass();

        // Held: "jh" stays rather than becoming "jh2"; "alt" stays at index 2 although "x" before it is gone.
        expect(await pass.keysOf(["jh", "alt", "neu"], ["jh", "x", "alt"])).toEqual(["jh", "neu", "alt"]);
        // A retired key whose place is beyond the new list cannot stay.
        expect(await pass.keysOf(["alt"], ["x", "y", "alt"])).toEqual([]);
        // Not held: left out and told.
        expect(await pass.keysOf(["alt", "neu"])).toEqual(["neu"]);
        expect(warnings).toHaveLength(1);
    });

    it("matches a keyword with a term key by the terms load() read", async () => {
        const { herp, tags } = setup();
        herp.addVocabulary(TAG_VOCABULARY, { jh2: { label: "jh", active: true }, term: { label: "123", active: true } });
        const pass = tags.pass();

        expect(pass.isTermOf("jh", "jh2")).toBe(false);
        await pass.load();
        expect(pass.isTermOf("JH", "jh2")).toBe(true);
        expect(pass.isTermOf("123", "term")).toBe(true);
        expect(pass.isTermOf("jh", "term")).toBe(false);
    });

    it("creates the vocabulary once when passes that start together find it missing", async () => {
        const { herp, tags } = setup();

        const keys = await Promise.all([tags.pass().keysOf(["Rechnung"]), tags.pass().keysOf(["Rechnung"]), tags.ensure()]);

        expect(keys.slice(0, 2)).toEqual([["rechnung"], ["rechnung"]]);
        expect(herp.vocabularyCalls.filter((call) => call === `POST /vocabularies ${TAG_VOCABULARY}`)).toHaveLength(1);
        expect(herp.all("vocabularies", "default", "system")).toHaveLength(1);
    });

    it("ensure creates the vocabulary without any tag, asks nothing once it was found, and tells a failure without throwing", async () => {
        const { herp, source, log, tags } = setup();
        herp.vocabularyDown = true;

        await tags.ensure();
        expect(log.errors).toHaveLength(1);

        herp.vocabularyDown = false;
        await tags.ensure();
        // The failed try stopped at the read, before any create.
        expect(herp.vocabularyCalls).toEqual([`POST /vocabularies ${TAG_VOCABULARY}`]);
        expect(herp.terms(TAG_VOCABULARY)).toEqual({});
        expect(log.resolvedSubjects).toEqual([log.errors[0]?.subject]);

        const reads = source.reads;
        await tags.ensure();
        expect(source.reads).toBe(reads);
    });

    it("gives no tags when the vocabulary fails, tells it once and works again afterwards", async () => {
        const { herp, source, log, tags } = setup();
        herp.addVocabulary(TAG_VOCABULARY);
        herp.vocabularyDown = true;

        const pass = tags.pass();
        expect(await pass.keysOf(["herp"])).toBeUndefined();
        expect(await pass.keysOf(["Rechnung"])).toBeUndefined();
        // The failed read is not tried again in the same pass.
        expect(source.reads).toBe(1);
        expect(log.errors).toHaveLength(2);
        expect(new Set(log.errors.map((entry) => entry.subject)).size).toBe(1);

        herp.vocabularyDown = false;
        expect(await tags.pass().keysOf(["herp"])).toEqual(["herp"]);
        expect(log.resolvedSubjects).toEqual([log.errors[0]?.subject]);
    });

    it("gives no tags when adding a term fails for another reason than the term", async () => {
        const { herp, source, log } = setup();
        herp.addVocabulary(TAG_VOCABULARY);
        const failing = Object.assign(Object.create(source) as CountingSource, {
            addVocabularyTerm: () => Promise.reject(Object.assign(new Error("403 forbidden"), { response: { status: 403 } })),
        });

        expect(await new MailTagVocabulary(failing, log, () => undefined).pass().keysOf(["Neu"])).toBeUndefined();
        expect(log.errors).toHaveLength(1);
    });

    it("reads the vocabulary once per pass, and not at all for a mail without tags", async () => {
        const { herp, source, tags } = setup();
        herp.addVocabulary(TAG_VOCABULARY);

        const pass = tags.pass();
        expect(await pass.keysOf(["\\Seen", "$Forwarded"])).toEqual([]);
        expect(source.reads).toBe(0);
        expect(await pass.keysOf(["herp"])).toEqual(["herp"]);
        expect(await pass.keysOf(["herp", "Rechnung"])).toEqual(["herp", "rechnung"]);
        expect(source.reads).toBe(1);
        // The term added in the pass is known to the rest of it: added once.
        expect(herp.vocabularyCalls).toEqual([`POST /vocabularies/${TAG_VOCABULARY}/terms herp`, `POST /vocabularies/${TAG_VOCABULARY}/terms Rechnung`]);

        await tags.pass().keysOf(["herp"]);
        expect(source.reads).toBe(2);
        expect(herp.vocabularyCalls).toHaveLength(2);
    });
});
