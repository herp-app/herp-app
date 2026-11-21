import { jest } from '@jest/globals';
import { isHidOfType } from 'herp-types';
import type { IBundle } from "./Bundle.js";
import contentSystemConfiguration from "../content/ContentSystemConfigurations.js";
import FieldService from "../fields/FieldService.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";

/**
 * @file Tests of BundleSchema. They build valid bundle data with a Bundle hid and check that
 * invalid data is refused.
 */

// Register mock BEFORE importing dependent modules
jest.unstable_mockModule('../utils/idProvider/IdProvider', () => {
    return {
        default:  jest.fn().mockImplementation(() => {
            return {
                toString: () => {
                    return 'Document.60225da27a5b7d4bff0bf776';
                },
            };
        }),
    };
});

// Dynamic imports of modules that depend on IdProvider
const { default: Bundle } = await import("./Bundle.js");
const { default: BundleSchema } = await import("./BundleSchema.js");


describe("BundleSchema Tests", () => {

    let schema: InstanceType<typeof BundleSchema>;

    beforeAll(async () => {
        contentSystemConfiguration();
        jest.spyOn(ConfigurationService.getInstance(), "getConfigurationsByType").mockResolvedValue([]);
        jest.spyOn(ConfigurationDAO.getInstance(), "set").mockResolvedValue(undefined);
        await FieldService.getInstance().init();
        schema = new BundleSchema();
    });

    it("should build valid data", async () => {
        const values: IBundle = {
            name: "test",
            label: "Test bundle",
            type: "bundle",
        };
        const data = schema.build(values);
        expect(data).toBeInstanceOf(Bundle);
        expect(data.values).toMatchObject(values);
        expect(data.values._hid).toBeDefined();
        expect(isHidOfType(data.values._hid.toString(), "Bundle")).toBe(true);

    });


    it("should not build invalid data", async () => {
        // @ts-expect-error
        const values: IBundle = {text2: "Test Text"};
        expect(() => {
            schema.build(values);
        }).toThrow();
    });

});
