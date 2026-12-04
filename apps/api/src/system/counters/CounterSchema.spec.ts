import { FIXTURE_BUNDLE_HID, FIXTURE_FEATURE_HID, fixtureHid } from "../../../test/configTree/configTree.js";
import { ofFeature } from "../../../test/configTypes/featureKeyField.js";
import { FEATURE_HID } from "../configTypes/keyRules.js";
import type { IValues } from "../fields/BaseCollection.js";
import FieldString from "../fields/fields/FieldString.js";
import ValidationError from "../schemas/ValidationError.js";
import CounterSchema from "./CounterSchema.js";

/**
 * @file Tests of CounterSchema for the key `feature`. A counter of a bundle names the feature it
 * belongs to in `feature`. The schema declares the key inline as a plain text, the way it declares
 * `bundle`: counters belong to the database phase of the boot, before the field registry, so the
 * schema may not look the system field up. That is why this spec boots nothing. It is also why it
 * does not run the check of the other schemas (test/configTypes/featureKeyField.ts), which asks for
 * the protected reference field.
 *
 * A build keeps a Feature hid right after `bundle`. A build without the key adds no key and no
 * default. A text field cannot check a hid, so the build itself refuses a text that is not exactly
 * `Feature.<24 lower-case hex>`, which is what the writers take: both ask the one pattern of
 * keyRules, a file that boots nothing either. A value that is no text is refused
 * by the field. An empty value is a counter of the core, as it is for the writers.
 */

const FEATURE = FIXTURE_FEATURE_HID;
const HEX = FEATURE.split(".")[1];

/** A counter of the core, as its yml holds it. */
const COUNTER: IValues = { _hid: fixtureHid("Counter", "anyDoc"), type: "counter", bundle: FIXTURE_BUNDLE_HID, name: "parcelNumbers", label: "Parcel numbers" };

/** Texts that are no hid of a feature: a name, a hid that is too short, a hid of another type, upper-case hex and a hid with a blank. */
const NO_FEATURE_HIDS = ["tracking", "Feature.6b0c", `Entity.${HEX}`, `Feature.${HEX.toUpperCase()}`, ` ${FEATURE}`];

describe("CounterSchema, the key feature", () => {

    // No TestSetup: the schema has to build with no service booted.
    const schema = new CounterSchema();

    it("declares the key inline, right after bundle: an optional text without a default", () => {
        const names = Object.keys(schema.fields);
        expect(names[names.indexOf("feature") - 1]).toBe("bundle");

        const field = schema.fields.feature;
        expect(field).toBeInstanceOf(FieldString);
        expect(field.optional).toBe(true);
        expect(field.defaultValue).toBeUndefined();
    });

    it("a build with a feature keeps it, right after bundle", () => {
        const built = schema.build(ofFeature(COUNTER)).cloneValues();

        expect(built.feature).toBe(FEATURE);
        // Entries, not the object: the order of the keys is what a yml would hold.
        expect(Object.entries(built)).toEqual(Object.entries(ofFeature(COUNTER)));
        expect(Object.keys(built)).toEqual(["_hid", "type", "bundle", "feature", "name", "label"]);
    });

    it("a build without the key adds no key and no default", () => {
        const built = schema.build(COUNTER).cloneValues();

        expect("feature" in built).toBe(false);
        expect(Object.entries(built)).toEqual(Object.entries(COUNTER));
    });

    it("built without defaults, a counter equals its input with the key and without it", () => {
        expect(schema.build(COUNTER, undefined, { applyDefaults: false }).cloneValues()).toEqual(COUNTER);
        expect(schema.build(ofFeature(COUNTER), undefined, { applyDefaults: false }).cloneValues()).toEqual(ofFeature(COUNTER));
    });

    it.each(NO_FEATURE_HIDS)("a build refuses the text %p, which is no hid of a feature", (value) => {
        const build = () => schema.build(ofFeature(COUNTER, value));

        expect(build).toThrow(ValidationError);
        expect(build).toThrow(`The value "${value}" is not the hid of a feature (expected Feature.<24 lower-case hex characters>) for field [feature] in schema Counter`);
    });

    it("a build takes a text exactly when the writers take it: both ask the one pattern of keyRules", () => {
        for (const value of [FEATURE, fixtureHid("Feature", "featureSibling"), ...NO_FEATURE_HIDS]) {
            let builds = true;
            try {
                schema.build(ofFeature(COUNTER, value));
            } catch {
                builds = false;
            }
            expect([value, builds]).toEqual([value, FEATURE_HID.test(value)]);
        }
    });

    it("a build refuses such a text without defaults too, so no way of building takes it", () => {
        expect(() => schema.build(ofFeature(COUNTER, "tracking"), undefined, { applyDefaults: false })).toThrow(ValidationError);
    });

    it.each([[7], [true], [{ _hid: FEATURE }]])("a build refuses %p, which is no text", (value) => {
        const build = () => schema.build(ofFeature(COUNTER, value));

        expect(build).toThrow(ValidationError);
        expect(build).toThrow("for field [feature] in schema Counter");
    });

    it.each([[null], [""]])("a build takes %p: an empty key is a counter of the core, as for the writers", (value) => {
        expect(() => schema.build(ofFeature(COUNTER, value))).not.toThrow();
    });

    it("refuses nothing else for the key: the other keys of a counter build as before", () => {
        const counter = { ...ofFeature(COUNTER), period: "year", start: 1000, kind: "serial" };
        expect(schema.build(counter).cloneValues()).toEqual(counter);
        expect(() => schema.build({ ...ofFeature(COUNTER), period: "fortnight" })).toThrow("for field [period] in schema Counter");
    });
});
