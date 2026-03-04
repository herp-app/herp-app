import { jest } from '@jest/globals';
import type { IBundle } from "./Bundle.js";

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

    const schema: BundleSchema = new BundleSchema();

    it("should build valid data", async () => {
        const values: IBundle = {
           name: "test",
           label: "Test bundle",
           type: "bundle",
        };
        const data = schema.build(values);
        expect(data).toBeInstanceOf(Bundle);
        expect(data.values).toEqual({
            _hid: "Document.60225da27a5b7d4bff0bf776",
            ...values
        });
    });


    it("should not build invalid data", async () => {
        // @ts-expect-error
        const values: IBundle = {text2: "Test Text"};
        expect(() => {
            schema.build(values);
        }).toThrow();
    });

});
