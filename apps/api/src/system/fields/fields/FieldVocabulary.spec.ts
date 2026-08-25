import { jest } from '@jest/globals';
import type { IValidationOptions, PreparedFieldValues, ValidationMode as TValidationMode } from "../../schemas/ISchema.js";
import type { IFieldVocabulary, IPreparedVocabulary } from "./FieldVocabulary.js";

const get = jest.fn<(bundle: string, entity: string, options: unknown) => Promise<unknown>>();
const getContentSchemaByName = jest.fn(() => ({ name: "Content__system__vocabularies" }));
const getByHerpId = jest.fn<(id: unknown) => Promise<unknown>>();
/** The built filter — a real one carries `values`, which is what the adapter reads. */
const build = jest.fn((mask: unknown) => ({ values: mask }));

jest.unstable_mockModule('../../content/ContentService.js', () => ({
    default: { getInstance: () => ({ get, getContentSchemaByName, getByHerpId }) },
}));

jest.unstable_mockModule('../../filters/FilterService.js', () => ({
    default: { getInstance: () => ({ getFilterSchema: () => ({ build }) }) },
}));

const { default: FieldVocabulary, isVocabularyHid } = await import("./FieldVocabulary.js");
const { ValidationMode } = await import("../../schemas/ISchema.js");
const { StorageTypes } = await import("../../../adapters/MongoAdapter.js");

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

function makeField(options?: Record<string, unknown>, optional = true, vocabulary = "colours", extra?: Partial<IFieldVocabulary>) {
    return new FieldVocabulary({
        _hid: "Field__vocabulary.6a87d8c19bc876ae4968eaac",
        type: "field",
        bundle: BUNDLE,
        name: "colour",
        label: "Colour",
        fieldType: "vocabulary",
        vocabulary,
        optional,
        ...(options ? { options } : {}),
        ...(extra ?? {}),
    });
}

const TERMS = {
    signalRed: { label: "Signal red", active: true },
    mossGreen: { label: "Moss green", active: false },
};

function preparedFor(field: { path: Array<string> }, terms: IPreparedVocabulary["terms"] = TERMS): PreparedFieldValues {
    const prepared: PreparedFieldValues = new Map();
    prepared.set(field.path.join("/"), { terms } as IPreparedVocabulary);
    return prepared;
}

function optionsFor(validationMode: TValidationMode, prepared?: PreparedFieldValues): IValidationOptions {
    return { validationMode, prepared } as unknown as IValidationOptions;
}

describe("FieldVocabulary", () => {

    beforeEach(() => {
        get.mockReset();
        getByHerpId.mockReset();
        build.mockClear();
    });

    describe("prepare", () => {

        it("loads the terms of its vocabulary", async () => {
            get.mockResolvedValue({ data: [{ values: { terms: TERMS } }] });

            const prepared = await makeField().prepare({} as never);

            expect(prepared).toEqual({ terms: TERMS });
            expect(get).toHaveBeenCalledWith("system", "vocabularies", expect.objectContaining({ limit: 1 }));
            // Built through the filter schema — a hand-written plain object
            // reaches the adapter without `values` and filters nothing.
            expect(build).toHaveBeenCalledWith({ fields: { name: { $eq: "colours" } } });
            expect((get.mock.calls[0][2] as { filter?: unknown }).filter).toEqual({ values: { fields: { name: { $eq: "colours" } } } });
        });

        it("resolves the setting as a hid, which is what the reference picker stores", async () => {
            getByHerpId.mockResolvedValue({ values: { terms: TERMS } });
            const hid = "Content__system__vocabularies.6a87d7cc524043544ee0521a";

            const prepared = await makeField(undefined, true, hid).prepare({} as never);

            expect(prepared).toEqual({ terms: TERMS });
            expect(getByHerpId).toHaveBeenCalled();
            // No name lookup: the hid addresses the record directly.
            expect(get).not.toHaveBeenCalled();
        });

        it("stays undefined when a hid points at nothing, rather than throwing into the write", async () => {
            getByHerpId.mockRejectedValue(new Error("not found"));

            const prepared = await makeField(undefined, true, "Content__system__vocabularies.6a87d7cc524043544ee0521a")
                .prepare({} as never);

            expect(prepared).toBeUndefined();
        });

        it("stays undefined when the vocabulary does not exist, so a write is not blocked on a missing list", async () => {
            get.mockResolvedValue({ data: [] });

            expect(await makeField().prepare({} as never)).toBeUndefined();
        });

        it("stays undefined when loading fails", async () => {
            get.mockRejectedValue(new Error("database unreachable"));

            expect(await makeField().prepare({} as never)).toBeUndefined();
        });

        it("resolves a dotted NAME by name — only the real hid shape addresses by hid", async () => {
            get.mockResolvedValue({ data: [{ values: { terms: TERMS } }] });

            const prepared = await makeField(undefined, true, "colours.v2").prepare({} as never);

            expect(prepared).toEqual({ terms: TERMS });
            expect(getByHerpId).not.toHaveBeenCalled();
            expect(build).toHaveBeenCalledWith({ fields: { name: { $eq: "colours.v2" } } });
        });
    });

    describe("isVocabularyHid", () => {

        it("matches only the real hid shape: type prefix plus 24-hex id", () => {
            expect(isVocabularyHid("Content__system__vocabularies.6a87d7cc524043544ee0521a")).toBe(true);
            expect(isVocabularyHid("colours")).toBe(false);
            expect(isVocabularyHid("colours.v2")).toBe(false);
            expect(isVocabularyHid("colours.6a87d7cc524043544ee0521")).toBe(false); // 23 hex
            expect(isVocabularyHid(".6a87d7cc524043544ee0521a")).toBe(false); // no type
        });
    });

    describe("validate", () => {

        it("accepts a key that exists and is active", () => {
            const field = makeField();

            const result = field.validate(optionsFor(ValidationMode.create, preparedFor(field)), "signalRed");

            expect(result).toBe("signalRed");
        });

        it("rejects a key the vocabulary does not have", () => {
            const field = makeField();

            expect(() => field.validate(optionsFor(ValidationMode.create, preparedFor(field)), "chartreuse"))
                .toThrow(/not a value of the vocabulary "colours"/);
        });

        it("rejects a deactivated term for a new value", () => {
            const field = makeField();

            expect(() => field.validate(optionsFor(ValidationMode.create, preparedFor(field)), "mossGreen"))
                .toThrow(/no longer offered/);
        });

        it("keeps a deactivated term that was already stored, so retiring one does not break existing records", () => {
            const field = makeField();

            const result = field.validate(optionsFor(ValidationMode.update, preparedFor(field)), "mossGreen", "mossGreen");

            expect(result).toBe("mossGreen");
        });

        it("keeps a stored key the vocabulary no longer knows, so swapping the list does not block every update", () => {
            const field = makeField();

            const result = field.validate(optionsFor(ValidationMode.update, preparedFor(field)), "chartreuse", "chartreuse");

            expect(result).toBe("chartreuse");
        });

        it("still rejects an unknown key when it is NEW input, not the stored value", () => {
            const field = makeField();

            expect(() => field.validate(optionsFor(ValidationMode.update, preparedFor(field)), "chartreuse", "signalRed"))
                .toThrow(/not a value of the vocabulary "colours"/);
        });

        it("checks a configured defaultValue like typed input on create", () => {
            const field = makeField(undefined, true, "colours", { defaultValue: "chartreuse" });

            expect(() => field.validate(optionsFor(ValidationMode.create, preparedFor(field)), undefined))
                .toThrow(/not a value of the vocabulary "colours"/);
        });

        it("applies a defaultValue the vocabulary knows", () => {
            const field = makeField(undefined, true, "colours", { defaultValue: "signalRed" });

            const result = field.validate(optionsFor(ValidationMode.create, preparedFor(field)), undefined);

            expect(result).toBe("signalRed");
        });

        it("applies a defaultValue tolerantly when the vocabulary did not resolve", () => {
            const field = makeField(undefined, true, "colours", { defaultValue: "chartreuse" });

            const result = field.validate(optionsFor(ValidationMode.create), undefined);

            expect(result).toBe("chartreuse");
        });

        it("reads a stored value back even when its term is gone entirely", () => {
            const field = makeField();

            const result = field.validate(optionsFor(ValidationMode.saveLoad, preparedFor(field)), "chartreuse");

            expect(result).toBe("chartreuse");
        });

        it("accepts any key when the terms could not be prepared", () => {
            const field = makeField();

            const result = field.validate(optionsFor(ValidationMode.create), "chartreuse");

            expect(result).toBe("chartreuse");
        });

        it("requires a value when the field is not optional", () => {
            const field = makeField(undefined, false);

            expect(() => field.validate(optionsFor(ValidationMode.create, preparedFor(field)), undefined))
                .toThrow();
        });

        it("stores a string, so a report can group by it without resolving anything", () => {
            expect(makeField().storageType).toBe(StorageTypes.String);
        });


        describe("allowedTerms", () => {

            it("accepts a key from the curated subset and rejects one outside it", () => {
                const field = makeField({ allowedTerms: ["signalRed"] });

                expect(field.validate(optionsFor(ValidationMode.create, preparedFor(field)), "signalRed")).toBe("signalRed");
                expect(() => field.validate(optionsFor(ValidationMode.create, preparedFor(field)), "chartreuse"))
                    .toThrow(/not offered/);
            });

            it("enforces the subset even without loaded terms — it is config, not data", () => {
                // Inside a runtime schema the terms may not be resolvable; the
                // curated subset still holds because it needs no lookup.
                const field = makeField({ allowedTerms: ["signalRed"] });

                expect(() => field.validate(optionsFor(ValidationMode.create), "chartreuse"))
                    .toThrow(/not offered/);
            });

            it("keeps a stored key outside the subset writable", () => {
                const field = makeField({ allowedTerms: ["signalRed"] });

                expect(field.validate(optionsFor(ValidationMode.update), "legacy", "legacy")).toBe("legacy");
            });

            it("checks a configured default against the subset", () => {
                const field = makeField({ allowedTerms: ["signalRed"] }, true, "colours", { defaultValue: "mossGreen" });

                expect(() => field.validate(optionsFor(ValidationMode.create))).toThrow(/not offered/);
            });

            it("treats an empty subset as unset — an untouched picker must not lock the field", () => {
                const field = makeField({ allowedTerms: [] });

                expect(field.validate(optionsFor(ValidationMode.create, preparedFor(field)), "signalRed")).toBe("signalRed");
            });
        });
    });
});
