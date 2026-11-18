import { jest } from "@jest/globals";
import { contentTypeOf, isHidOfType } from "herp-types";
import type { IValues } from "../system/fields/BaseCollection.js";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import VocabularyResolver, { toTermKey } from "./VocabularyResolver.js";
import ContentResolver from "./ContentResolver.js";
import vocabularySystemConfiguration from "../system/vocabularies/VocabularySystemConfigurations.js";
import EventLogService from "../system/eventLogs/EventLogService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import ValidationError from "../system/schemas/ValidationError.js";

/**
 * @file Tests of VocabularyResolver and toTermKey. They cover the permission gates, adding,
 * renaming, colouring and retiring terms (also that the content schema refuses a bad colour on
 * the generic content route), the order of writes, how a vocabulary is found and creating one.
 */

// Touch the generator so the module graph primes (see jestPrime).
void ConfigurationGenerator;

// Events are asserted on, never delivered — the log schema and socket layer
// are not booted here.
const emitMock = jest.spyOn(EventLogService.getInstance(), "emit").mockImplementation(() => {});

interface ITermSeed {
    label?: string;
    active?: boolean;
    color?: string;
}

interface IContentChangePayload {
    before?: IValues;
    after?: IValues;
    actor?: string;
}

describe("toTermKey", () => {

    it("mints a readable camelCase key from a label", () => {
        expect(toTermKey("Signal red", [])).toBe("signalRed");
    });

    it("folds accents and umlauts instead of dropping them", () => {
        expect(toTermKey("Grün matt", [])).toBe("grunMatt");
        expect(toTermKey("Weiß", [])).toBe("weiss");
    });

    it("suffixes rather than collides, because a key in use must never be reassigned", () => {
        expect(toTermKey("Signal red", ["signalRed"])).toBe("signalRed2");
        expect(toTermKey("Signal red", ["signalRed", "signalRed2"])).toBe("signalRed3");
    });

    it("never starts a key with a digit", () => {
        expect(toTermKey("3M vinyl", [])).toBe("mVinyl");
    });

    it("falls back to a usable key when nothing survives normalisation", () => {
        expect(toTermKey("+++", [])).toBe("term");
    });
});

describe("VocabularyResolver", () => {

    const test = new TestSetup();
    // The vocabularies entity is not part of the TestSetup default boot;
    // registering it before beforeAll folds it into the same init.
    vocabularySystemConfiguration();

    const VOCAB_HID = "Content__system__vocabularies.6a87d7cc524043544ee05299";
    const USER_STAMP = "Content__system__users.60225da27a5b7d4bff0bf776";

    /** The mocked adapter's storage: full hid -> raw record values. */
    let records: Map<string, IValues>;

    beforeAll(async () => {
        await test.beforeAll();
    });
    afterAll(async () => {
        await test.afterAll();
    });
    beforeEach(async () => {
        await test.beforeEach();
        emitMock.mockClear();
        records = new Map();

        // A minimal store behind the mocked adapter, so the real ContentService
        // and schema stack run — the serialization specs need writes a later
        // read actually sees.
        test.mocks.MongoAdapter.findDocumentById.mockImplementation(async (...args: Array<unknown>) =>
            records.get(String(args[1])));
        test.mocks.MongoAdapter.findDocuments.mockImplementation(async (...args: Array<unknown>) => {
            const options = args[2] as { filter?: { values?: { fields?: { name?: { $eq?: unknown } } } } } | undefined;
            const name = options?.filter?.values?.fields?.name?.$eq;
            const all = Array.from(records.values());
            return name === undefined ? all : all.filter(record => record.name === name);
        });
        test.mocks.MongoAdapter.countDocuments.mockImplementation(async (...args: Array<unknown>) => {
            const filter = args[2] as { values?: { fields?: { name?: { $eq?: unknown } } } } | undefined;
            const name = filter?.values?.fields?.name?.$eq;
            const all = Array.from(records.values());
            return (name === undefined ? all : all.filter(record => record.name === name)).length;
        });
        test.mocks.MongoAdapter.updateDocumentById.mockImplementation(async (...args: Array<unknown>) => {
            const id = String(args[1]);
            const content = args[2] as { values: IValues };
            const next = { ...(records.get(id) ?? {}), ...content.values };
            records.set(id, next);
            return next;
        });
        test.mocks.MongoAdapter.createDocument.mockImplementation(async (...args: Array<unknown>) => {
            const content = args[1] as { _hid?: { toString(): string }, values: IValues };
            records.set(String(content._hid ?? content.values._hid), content.values);
            return content.values;
        });
    });
    afterEach(async () => {
        await test.afterEach();
    });

    const userWith = (schema: string, actions: Array<string>) =>
        test.createUser(ContentGenerator.users.user([ContentGenerator.users.permission(schema, actions)]));

    function seedVocabulary(args?: { hid?: string, name?: string, terms?: Record<string, ITermSeed> }): string {
        const hid = args?.hid ?? VOCAB_HID;
        records.set(hid, {
            _hid: hid,
            name: args?.name ?? "colours",
            label: "Colours",
            terms: args?.terms ?? {},
            createdBy: USER_STAMP,
            updatedBy: USER_STAMP,
            createdAt: new Date(),
            updatedAt: new Date(),
        });
        return hid;
    }

    function storedTerms(hid: string = VOCAB_HID): Record<string, ITermSeed> {
        return (records.get(hid)?.terms ?? {}) as Record<string, ITermSeed>;
    }

    function emittedChange(index = 0): IContentChangePayload {
        const event = emitMock.mock.calls[index][0] as { payload?: { data?: unknown } };
        return (event.payload?.data ?? {}) as IContentChangePayload;
    }

    describe("permission gates", () => {

        it("getVocabularies is gated on manage — content read is not enough", async () => {
            seedVocabulary();
            const reader = userWith("Content__system__vocabularies", ["read"]);
            await expect(VocabularyResolver.getInstance().getVocabularies(reader))
                .rejects.toBeInstanceOf(PermissionError);

            const manager = userWith("Vocabulary", ["manage"]);
            const listed = await VocabularyResolver.getInstance().getVocabularies(manager);
            expect(listed.data).toEqual([expect.objectContaining({ hid: VOCAB_HID, name: "colours" })]);
            expect(listed.length).toBe(1);
        });

        it("createVocabulary requires manage — extend is the wrong half", async () => {
            const extender = userWith("Vocabulary", ["extend"]);
            await expect(VocabularyResolver.getInstance().createVocabulary({ user: extender, name: "finishes" }))
                .rejects.toBeInstanceOf(PermissionError);
        });

        it("getTerms is gated on the CONTENT read permission, not on a Vocabulary action", async () => {
            seedVocabulary({ terms: { signalRed: { label: "Signal red", active: true } } });

            const extender = userWith("Vocabulary", ["extend", "manage"]);
            await expect(VocabularyResolver.getInstance().getTerms({ user: extender, vocabulary: "colours" }))
                .rejects.toBeInstanceOf(PermissionError);

            const reader = userWith("Content__system__vocabularies", ["read"]);
            const result = await VocabularyResolver.getInstance().getTerms({ user: reader, vocabulary: "colours" });
            expect(result.terms).toMatchObject({ signalRed: { label: "Signal red" } });
        });

        it("addTerm requires extend and is denied BEFORE any data access", async () => {
            seedVocabulary();
            const manager = userWith("Vocabulary", ["manage"]);

            await expect(VocabularyResolver.getInstance().addTerm({ user: manager, vocabulary: "colours", label: "Signal red" }))
                .rejects.toBeInstanceOf(PermissionError);
            expect(test.mocks.MongoAdapter.findDocuments).not.toHaveBeenCalled();
            expect(test.mocks.MongoAdapter.findDocumentById).not.toHaveBeenCalled();
        });

        it("updateTerm requires manage — extend must not curate", async () => {
            seedVocabulary({ terms: { signalRed: { label: "Signal red", active: true } } });
            const extender = userWith("Vocabulary", ["extend"]);

            await expect(VocabularyResolver.getInstance().updateTerm({ user: extender, vocabulary: "colours", key: "signalRed", active: false }))
                .rejects.toBeInstanceOf(PermissionError);
        });

        it("colouring a term is curation — extend may not set a colour", async () => {
            seedVocabulary({ terms: { signalRed: { label: "Signal red", active: true } } });
            const extender = userWith("Vocabulary", ["extend"]);

            await expect(VocabularyResolver.getInstance().updateTerm({ user: extender, vocabulary: "colours", key: "signalRed", color: "red" }))
                .rejects.toBeInstanceOf(PermissionError);
            expect(storedTerms().signalRed.color).toBeUndefined();
        });
    });

    describe("addTerm", () => {

        it("mints a key, persists the term and emits content:update with before/after", async () => {
            seedVocabulary({ terms: { mossGreen: { label: "Moss green", active: true } } });
            const user = userWith("Vocabulary", ["extend"]);

            const added = await VocabularyResolver.getInstance().addTerm({ user, vocabulary: "colours", label: "Signal red" });

            expect(added).toEqual({ key: "signalRed", label: "Signal red" });
            expect(storedTerms()).toMatchObject({
                mossGreen: { label: "Moss green" },
                signalRed: { label: "Signal red", active: true },
            });

            // The write bypasses ContentResolver, so the resolver emits the
            // content-change event itself — Versions diffs before vs. after.
            expect(emitMock).toHaveBeenCalledTimes(1);
            expect(emitMock.mock.calls[0][0]).toMatchObject({
                name: "content:update",
                action: "update",
                source: ["content", "system", "vocabularies", VOCAB_HID],
                payload: { content: VOCAB_HID },
            });
            const change = emittedChange();
            expect(change.actor).toBe(user._hid.toString());
            expect((change.before?.terms as Record<string, ITermSeed>).signalRed).toBeUndefined();
            expect((change.after?.terms as Record<string, ITermSeed>).signalRed).toMatchObject({ label: "Signal red" });
        });

        it("is idempotent by label — case and whitespace fold — and then writes nothing", async () => {
            seedVocabulary({ terms: { signalRed: { label: "Signal red", active: true } } });
            const user = userWith("Vocabulary", ["extend"]);

            const added = await VocabularyResolver.getInstance().addTerm({ user, vocabulary: "colours", label: "  signal RED " });

            expect(added).toEqual({ key: "signalRed", label: "Signal red" });
            expect(test.mocks.MongoAdapter.updateDocumentById).not.toHaveBeenCalled();
            expect(emitMock).not.toHaveBeenCalled();
        });

        it("refuses to resurrect a retired label instead of returning its dead key", async () => {
            seedVocabulary({ terms: { mossGreen: { label: "Moss green", active: false } } });
            const user = userWith("Vocabulary", ["extend"]);

            await expect(VocabularyResolver.getInstance().addTerm({ user, vocabulary: "colours", label: "moss green" }))
                .rejects.toThrow(/retired.*reactivate/s);
            expect(test.mocks.MongoAdapter.updateDocumentById).not.toHaveBeenCalled();
        });

        it("rejects an unknown vocabulary and an empty label", async () => {
            const user = userWith("Vocabulary", ["extend"]);

            await expect(VocabularyResolver.getInstance().addTerm({ user, vocabulary: "nope", label: "Signal red" }))
                .rejects.toBeInstanceOf(ValidationError);
            await expect(VocabularyResolver.getInstance().addTerm({ user, vocabulary: "colours", label: "   " }))
                .rejects.toBeInstanceOf(ValidationError);
        });
    });

    describe("write serialization", () => {

        it("lands BOTH of two concurrent adds — the later write must not drop the earlier term", async () => {
            seedVocabulary();
            const user = userWith("Vocabulary", ["extend"]);
            const resolver = VocabularyResolver.getInstance();

            const [first, second] = await Promise.all([
                resolver.addTerm({ user, vocabulary: "colours", label: "Signal red" }),
                resolver.addTerm({ user, vocabulary: "colours", label: "Moss green" }),
            ]);

            expect(first.key).toBe("signalRed");
            expect(second.key).toBe("mossGreen");
            expect(Object.keys(storedTerms()).sort()).toEqual(["mossGreen", "signalRed"]);
        });

        it("collapses concurrent adds of the same label into one term", async () => {
            seedVocabulary();
            const user = userWith("Vocabulary", ["extend"]);
            const resolver = VocabularyResolver.getInstance();

            const [first, second] = await Promise.all([
                resolver.addTerm({ user, vocabulary: "colours", label: "Signal red" }),
                resolver.addTerm({ user, vocabulary: "colours", label: "signal red" }),
            ]);

            expect(first.key).toBe("signalRed");
            expect(second.key).toBe("signalRed");
            expect(Object.keys(storedTerms())).toEqual(["signalRed"]);
            expect(test.mocks.MongoAdapter.updateDocumentById).toHaveBeenCalledTimes(1);
        });

        it("keeps the chain alive after a rejected write", async () => {
            seedVocabulary({ terms: { mossGreen: { label: "Moss green", active: false } } });
            const user = userWith("Vocabulary", ["extend"]);
            const resolver = VocabularyResolver.getInstance();

            await expect(resolver.addTerm({ user, vocabulary: "colours", label: "moss green" }))
                .rejects.toBeInstanceOf(ValidationError);

            const added = await resolver.addTerm({ user, vocabulary: "colours", label: "Signal red" });
            expect(added.key).toBe("signalRed");
            expect(storedTerms()).toMatchObject({ signalRed: { label: "Signal red" } });
        });
    });

    describe("_find addressing", () => {

        it("addresses by hid directly when the identifier has the real hid shape", async () => {
            seedVocabulary({ terms: { signalRed: { label: "Signal red", active: true } } });
            const reader = userWith("Content__system__vocabularies", ["read"]);

            const result = await VocabularyResolver.getInstance().getTerms({ user: reader, vocabulary: VOCAB_HID });

            expect(result.terms).toMatchObject({ signalRed: { label: "Signal red" } });
            expect(test.mocks.MongoAdapter.findDocumentById).toHaveBeenCalled();
            expect(test.mocks.MongoAdapter.findDocuments).not.toHaveBeenCalled();
        });

        it("resolves a plain name through the name filter", async () => {
            seedVocabulary({ terms: { signalRed: { label: "Signal red", active: true } } });
            const reader = userWith("Content__system__vocabularies", ["read"]);

            const result = await VocabularyResolver.getInstance().getTerms({ user: reader, vocabulary: "colours" });

            expect(result.terms).toMatchObject({ signalRed: { label: "Signal red" } });
            expect(test.mocks.MongoAdapter.findDocumentById).not.toHaveBeenCalled();
        });

        it("treats a dotted NAME as a name — a legacy vocabulary with a dot stays reachable", async () => {
            seedVocabulary({ name: "colours.v2", terms: { signalRed: { label: "Signal red", active: true } } });
            const reader = userWith("Content__system__vocabularies", ["read"]);

            const result = await VocabularyResolver.getInstance().getTerms({ user: reader, vocabulary: "colours.v2" });

            expect(result.terms).toMatchObject({ signalRed: { label: "Signal red" } });
            expect(test.mocks.MongoAdapter.findDocumentById).not.toHaveBeenCalled();
        });
    });

    describe("updateTerm", () => {

        it("relabels without touching the key or the active state", async () => {
            seedVocabulary({ terms: { signalRed: { label: "Signal red", active: true } } });
            const user = userWith("Vocabulary", ["manage"]);

            const updated = await VocabularyResolver.getInstance().updateTerm({ user, vocabulary: "colours", key: "signalRed", label: "Crimson" });

            expect(updated).toEqual({ key: "signalRed", label: "Crimson", active: true });
            expect(storedTerms()).toMatchObject({ signalRed: { label: "Crimson", active: true } });
            expect(emitMock).toHaveBeenCalledTimes(1);
            expect(emitMock.mock.calls[0][0]).toMatchObject({ name: "content:update" });
        });

        it("deactivates while keeping the label readable", async () => {
            seedVocabulary({ terms: { signalRed: { label: "Signal red", active: true } } });
            const user = userWith("Vocabulary", ["manage"]);

            const updated = await VocabularyResolver.getInstance().updateTerm({ user, vocabulary: "colours", key: "signalRed", active: false });

            expect(updated).toEqual({ key: "signalRed", label: "Signal red", active: false });
            expect(storedTerms()).toMatchObject({ signalRed: { label: "Signal red", active: false } });
        });

        it("sets a colour and keeps it while relabelling or retiring", async () => {
            seedVocabulary({ terms: { signalRed: { label: "Signal red", active: true } } });
            const user = userWith("Vocabulary", ["manage"]);
            const resolver = VocabularyResolver.getInstance();

            const coloured = await resolver.updateTerm({ user, vocabulary: "colours", key: "signalRed", color: "#c0392b" });
            expect(coloured).toEqual({ key: "signalRed", label: "Signal red", active: true, color: "#c0392b" });

            await resolver.updateTerm({ user, vocabulary: "colours", key: "signalRed", label: "Crimson", active: false });
            expect(storedTerms().signalRed).toEqual({ label: "Crimson", active: false, color: "#c0392b" });
        });

        it("accepts the herp-ui colours and the semantic names", async () => {
            seedVocabulary({ terms: { signalRed: { label: "Signal red", active: true } } });
            const user = userWith("Vocabulary", ["manage"]);
            const resolver = VocabularyResolver.getInstance();

            await resolver.updateTerm({ user, vocabulary: "colours", key: "signalRed", color: "primary" });
            expect(storedTerms().signalRed.color).toBe("primary");
            await resolver.updateTerm({ user, vocabulary: "colours", key: "signalRed", color: "warning" });
            expect(storedTerms().signalRed.color).toBe("warning");
        });

        it("stores an older MUI colour name as its herp-ui colour", async () => {
            seedVocabulary({ terms: { signalRed: { label: "Signal red", active: true } } });
            const user = userWith("Vocabulary", ["manage"]);
            const resolver = VocabularyResolver.getInstance();

            const coloured = await resolver.updateTerm({ user, vocabulary: "colours", key: "signalRed", color: "blueGrey" });
            expect(coloured.color).toBe("grey");
            expect(storedTerms().signalRed.color).toBe("grey");
        });

        it("removes the colour on null or an empty string, leaving no key behind", async () => {
            seedVocabulary({ terms: {
                signalRed: { label: "Signal red", active: true, color: "red" },
                mossGreen: { label: "Moss green", active: true, color: "green" },
            } });
            const user = userWith("Vocabulary", ["manage"]);
            const resolver = VocabularyResolver.getInstance();

            const cleared = await resolver.updateTerm({ user, vocabulary: "colours", key: "signalRed", color: null });
            expect(cleared).toEqual({ key: "signalRed", label: "Signal red", active: true });
            expect(storedTerms().signalRed).toEqual({ label: "Signal red", active: true });

            await resolver.updateTerm({ user, vocabulary: "colours", key: "mossGreen", color: "" });
            expect(storedTerms().mossGreen).toEqual({ label: "Moss green", active: true });
        });

        it("refuses a colour a chip cannot show and writes nothing", async () => {
            seedVocabulary({ terms: { signalRed: { label: "Signal red", active: true } } });
            const user = userWith("Vocabulary", ["manage"]);

            for (const color of ["#fff", "crimson", "rgb(255,0,0)", "constructor", "#000;}body{display:none"]) {
                await expect(VocabularyResolver.getInstance().updateTerm({ user, vocabulary: "colours", key: "signalRed", color }))
                    .rejects.toBeInstanceOf(ValidationError);
            }
            expect(test.mocks.MongoAdapter.updateDocumentById).not.toHaveBeenCalled();
        });

        it("the content schema refuses a bad colour too, so the generic content routes cannot store one", async () => {
            seedVocabulary({ terms: { signalRed: { label: "Signal red", active: true } } });
            const editor = userWith("Content__system__vocabularies", ["read", "update"]);

            await expect(ContentResolver.getInstance().updateContent({
                user: editor,
                bundle: "system",
                entity: "vocabularies",
                id: VOCAB_HID,
                content: { terms: { signalRed: { label: "Signal red", active: true, color: "#000;}body{display:none" } } },
            })).rejects.toBeInstanceOf(ValidationError);
            expect(test.mocks.MongoAdapter.updateDocumentById).not.toHaveBeenCalled();

            // A valid colour still goes through the same route.
            await ContentResolver.getInstance().updateContent({
                user: editor,
                bundle: "system",
                entity: "vocabularies",
                id: VOCAB_HID,
                content: { terms: { signalRed: { label: "Signal red", active: true, color: "#c0392b" } } },
            });
            expect(storedTerms().signalRed.color).toBe("#c0392b");
        });

        it("hands the colour out on the term reads and keeps old terms without one valid", async () => {
            seedVocabulary({ terms: {
                signalRed: { label: "Signal red", active: true, color: "red" },
                mossGreen: { label: "Moss green", active: true },
            } });
            const reader = userWith("Content__system__vocabularies", ["read"]);
            const manager = userWith("Vocabulary", ["manage"]);

            const read = await VocabularyResolver.getInstance().getTerms({ user: reader, vocabulary: "colours" });
            expect(read.terms.signalRed).toMatchObject({ label: "Signal red", color: "red" });
            expect(read.terms.mossGreen.color).toBeUndefined();

            const listed = await VocabularyResolver.getInstance().getVocabularies(manager);
            expect(listed.data[0].terms.signalRed).toMatchObject({ color: "red" });
        });

        it("rejects an empty label and an unknown key", async () => {
            seedVocabulary({ terms: { signalRed: { label: "Signal red", active: true } } });
            const user = userWith("Vocabulary", ["manage"]);

            await expect(VocabularyResolver.getInstance().updateTerm({ user, vocabulary: "colours", key: "signalRed", label: "   " }))
                .rejects.toThrow(/needs a label/);
            await expect(VocabularyResolver.getInstance().updateTerm({ user, vocabulary: "colours", key: "chartreuse", label: "X" }))
                .rejects.toThrow(/not a term/);
        });
    });

    describe("createVocabulary", () => {

        it("rejects a dotted name — it could never be told apart from a hid", async () => {
            const user = userWith("Vocabulary", ["manage"]);

            await expect(VocabularyResolver.getInstance().createVocabulary({ user, name: "colours.v2" }))
                .rejects.toThrow(/must not contain a dot/);
        });

        it("creates the record and emits content:create so Versions starts a history", async () => {
            const user = userWith("Vocabulary", ["manage"]);

            const created = await VocabularyResolver.getInstance().createVocabulary({ user, name: "finishes", label: "Finishes" });

            expect(created).toMatchObject({ name: "finishes", label: "Finishes", terms: {} });
            expect(isHidOfType(created.hid, contentTypeOf("system", "vocabularies"))).toBe(true);

            expect(emitMock).toHaveBeenCalledTimes(1);
            expect(emitMock.mock.calls[0][0]).toMatchObject({
                name: "content:create",
                action: "create",
                source: ["content", "system", "vocabularies", created.hid],
                payload: { content: created.hid },
            });
            const change = emittedChange();
            expect(change.actor).toBe(user._hid.toString());
            expect(change.after).toMatchObject({ name: "finishes" });
        });

        it("rejects a name that is already taken", async () => {
            seedVocabulary();
            const user = userWith("Vocabulary", ["manage"]);

            await expect(VocabularyResolver.getInstance().createVocabulary({ user, name: "colours" }))
                .rejects.toThrow(/already exists/);
        });
    });
});
