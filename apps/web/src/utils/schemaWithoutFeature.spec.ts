import type { IField, ISchema } from "herp-types";
import schemaWithoutFeature from "./schemaWithoutFeature";

/**
 * @file Spec of the schema a generated config form renders: the key `feature` is taken out, every
 * other field stays the same object in the same order, the schema that was handed in is not
 * changed, and the result is always a new object, also when there was no `feature` to take out.
 */

// The hids of the system fields, as a schema endpoint sends them. The three others are from `herp-cli hid`.
const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

const makeField = (hid: string, fieldType: string, name: string, extra: Partial<IField> = {}): IField => ({
    _hid: hid,
    type: "field",
    bundle: SYSTEM_BUNDLE,
    name,
    label: name,
    fieldType,
    ...extra,
});

const HID = makeField("Field__hid.6b0cd76afc116d88dbe9ea38", "hid", "_hid");
const TYPE = makeField("Field__string.611cd6db004a7a68c2c569b0", "string", "type");
const BUNDLE = makeField("Field__reference.611cd68087bf126856c05a5d", "reference", "bundle", { protected: true, reference: { type: "Bundle" } });
const FEATURE = makeField("Field__reference.6b0cb7e15bde0e73cde5740b", "reference", "feature", { optional: true, protected: true, reference: { type: "Feature" } });
const NAME = makeField("Field__string.611cd68ff5e47a6879d9070e", "string", "name", { protected: true });
const LABEL = makeField("Field__string.611cd71361556f68fb9b894d", "string", "label");

/** A config schema as its endpoint sends it: `feature` stands right after `bundle`. */
const schemaWithFeature = (): ISchema => ({ _hid: HID, type: TYPE, bundle: BUNDLE, feature: FEATURE, name: NAME, label: LABEL });

describe("schemaWithoutFeature", () => {
    it("takes `feature` out of the schema", () => {
        const result = schemaWithoutFeature(schemaWithFeature());

        expect(Object.prototype.hasOwnProperty.call(result, "feature")).toBe(false);
        expect(result.feature).toBeUndefined();
    });

    it("keeps every other field, the same objects in the same order", () => {
        const result = schemaWithoutFeature(schemaWithFeature());

        expect(Object.keys(result)).toEqual(["_hid", "type", "bundle", "name", "label"]);
        expect(result._hid).toBe(HID);
        expect(result.type).toBe(TYPE);
        expect(result.bundle).toBe(BUNDLE);
        expect(result.name).toBe(NAME);
        expect(result.label).toBe(LABEL);
    });

    it("does not change the schema it was handed", () => {
        const source = schemaWithFeature();

        const result = schemaWithoutFeature(source);

        expect(result).not.toBe(source);
        expect(Object.keys(source)).toEqual(["_hid", "type", "bundle", "feature", "name", "label"]);
        expect(source.feature).toBe(FEATURE);
        expect(source).toEqual(schemaWithFeature());
    });

    it("takes a frozen schema, as a designer state holds it", () => {
        const source = Object.freeze(schemaWithFeature());

        const result = schemaWithoutFeature(source);

        expect(Object.keys(result)).toEqual(["_hid", "type", "bundle", "name", "label"]);
        expect(source.feature).toBe(FEATURE);
    });

    it("returns an equal schema when there is no `feature`", () => {
        const source: ISchema = { _hid: HID, type: TYPE, bundle: BUNDLE, name: NAME, label: LABEL };

        const result = schemaWithoutFeature(source);

        expect(result).toEqual(source);
        expect(Object.keys(result)).toEqual(["_hid", "type", "bundle", "name", "label"]);
    });

    it("returns a new object also then, so a form may delete more keys from it", () => {
        const source: ISchema = { _hid: HID, type: TYPE, name: NAME };

        const result = schemaWithoutFeature(source);
        delete result._hid;
        delete result.type;

        expect(result).not.toBe(source);
        expect(Object.keys(result)).toEqual(["name"]);
        expect(Object.keys(source)).toEqual(["_hid", "type", "name"]);
    });

    it("takes out the key of the document only, a sub field with that name stays", () => {
        const subFeature = makeField("Field__string.6b0cd76abaf8648ffb9af4bc", "string", "feature");
        const settings = makeField("Field__document.6b0cd7972bd62327d3e1bf48", "document", "settings", { fields: { feature: subFeature } });
        const source: ISchema = { bundle: BUNDLE, feature: FEATURE, settings };

        const result = schemaWithoutFeature(source);

        expect(Object.keys(result)).toEqual(["bundle", "settings"]);
        expect(result.settings).toBe(settings);
        expect(result.settings.fields).toEqual({ feature: subFeature });
    });
});
