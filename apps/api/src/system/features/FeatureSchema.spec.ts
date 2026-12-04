import { jest } from '@jest/globals';
import _ from 'lodash';
import { isHidOfType } from 'herp-types';
import type { IFeature } from "./Feature.js";
import contentSystemConfiguration from "../content/ContentSystemConfigurations.js";
import FieldService from "../fields/FieldService.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import Feature from "./Feature.js";
import FeatureSchema from "./FeatureSchema.js";

/**
 * @file Tests of FeatureSchema. A feature builds with a Feature hid and keeps what an install review
 * reads from it (`enabledByDefault`, `requires`). The `requires` list builds as it stands in the
 * yml, an empty key (null) is no list, an update build replaces the list as a whole, and a broken
 * list is refused.
 */

const BUNDLE = 'Bundle.6b0c9dc5ca24059368734e15';
const OTHER_BUNDLE = 'Bundle.6b0c9dc5138f5fad0053a747';
const FEATURE = 'Feature.6b0c9dc4af1ef5ae44d841aa';
const OTHER_FEATURE = 'Feature.6b0c9dc4b424acbe3e527323';

describe("FeatureSchema", () => {

    let schema: FeatureSchema;

    const minimal: IFeature = { type: "feature", bundle: BUNDLE, name: "supplierData", label: "Supplier data" };

    beforeAll(async () => {
        contentSystemConfiguration();
        jest.spyOn(ConfigurationService.getInstance(), "getConfigurationsByType").mockResolvedValue([]);
        jest.spyOn(ConfigurationDAO.getInstance(), "set").mockResolvedValue(undefined);
        await FieldService.getInstance().init();
        schema = new FeatureSchema();
    });

    it("builds a feature with a Feature hid", () => {
        const feature = schema.build(minimal);
        expect(feature).toBeInstanceOf(Feature);
        expect(feature.values).toMatchObject(minimal);
        expect(isHidOfType(feature._hid.toString(), "Feature")).toBe(true);
        expect(feature.name).toBe("supplierData");
        expect(feature.label).toBe("Supplier data");
        expect(feature.bundle).toBe(BUNDLE);
        expect(feature.enabledByDefault).toBe(false);
        expect(feature.requires).toEqual([]);
    });

    it("keeps the description, the default of the install review and what the feature needs", () => {
        const values: IFeature = {
            ...minimal,
            _hid: FEATURE,
            description: "Supplier prices and delivery times per variant.",
            enabledByDefault: true,
            requires: [
                { bundle: OTHER_BUNDLE, label: "Masterdata" },
                { bundle: BUNDLE, feature: OTHER_FEATURE },
            ],
        };
        const feature = schema.build(values);
        expect(feature.values).toMatchObject(values);
        expect(feature.enabledByDefault).toBe(true);
        expect(feature.requires).toEqual([
            { bundle: OTHER_BUNDLE, label: "Masterdata" },
            { bundle: BUNDLE, feature: OTHER_FEATURE },
        ]);
    });

    it("refuses a feature without a name or without a bundle", () => {
        expect(() => schema.build({ type: "feature", bundle: BUNDLE, label: "No name" } as IFeature)).toThrow();
        expect(() => schema.build({ type: "feature", name: "noBundle", label: "No bundle" } as IFeature)).toThrow();
    });

    it("builds an unchanged list as it stands in the file, so a load writes nothing back", () => {
        const document: IFeature = {
            ...minimal,
            _hid: FEATURE,
            description: "Supplier prices and delivery times per variant.",
            enabledByDefault: true,
            requires: [
                { bundle: OTHER_BUNDLE, label: "Masterdata" },
                { bundle: BUNDLE, feature: OTHER_FEATURE },
            ],
        };
        // A load compares this way: a generated key or an undefined one would count as a change.
        expect(_.isEqual(schema.build(document, undefined, { applyDefaults: false }).values, document)).toBe(true);
    });

    it("replaces the list in an update build: no entry takes keys of the stored entry at its place", () => {
        const values: IFeature = { ...minimal, _hid: FEATURE };
        const stored: IFeature = { ...values, requires: [{ bundle: BUNDLE, feature: OTHER_FEATURE, label: "x" }] };
        const updated = schema.build({ ...values, requires: [{ bundle: OTHER_BUNDLE }] }, stored);
        expect(updated.values.requires).toStrictEqual([{ bundle: OTHER_BUNDLE }]);
    });

    it("keeps the stored list in an update build that does not send it", () => {
        const values: IFeature = { ...minimal, _hid: FEATURE };
        const requires = [{ bundle: BUNDLE, feature: OTHER_FEATURE, label: "x" }];
        const updated = schema.build({ ...values, label: "Supplier data renamed" }, { ...values, requires });
        expect(updated.values.requires).toStrictEqual(requires);
    });

    it("takes an empty `requires:` key of a yml (null) as no list", () => {
        const values: IFeature = { ...minimal, _hid: FEATURE };
        expect(Object.keys(schema.build({ ...values, requires: null }).values)).not.toContain("requires");
        // The build a load compares the file with.
        expect(schema.build({ ...values, requires: null }, undefined, { applyDefaults: false }).values).toStrictEqual(values);
    });

    it("empties the list for a null in an update build", () => {
        const values: IFeature = { ...minimal, _hid: FEATURE };
        const updated = schema.build({ ...values, requires: null }, { ...values, requires: [{ bundle: OTHER_BUNDLE }] });
        expect(updated.values.requires).toBeUndefined();
    });

    it("refuses a requirement that names no bundle hid", () => {
        expect(() => schema.build({ ...minimal, requires: [{ bundle: "masterdata" }] })).toThrow(/is not the hid of a bundle/);
    });

    it("refuses an entry with a key it does not know, which the build alone would drop without a word", () => {
        const entry = { bundle: OTHER_BUNDLE, version: "1.0.0" };
        expect(() => schema.build({ ...minimal, requires: [entry] })).toThrow(/unknown key "version"/);
    });

    it("refuses a feature that needs itself", () => {
        expect(() => schema.build({ ...minimal, _hid: FEATURE, requires: [{ bundle: BUNDLE, feature: FEATURE }] })).toThrow(/names the unit itself/);
    });
});
