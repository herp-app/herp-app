import { jest } from '@jest/globals';
import _ from "lodash";
import type { ITranslation } from "./Translation.js";

// Register mock BEFORE importing dependent modules
jest.unstable_mockModule('../utils/idProvider/IdProvider', () => {
    return {
        default:  jest.fn().mockImplementation(() => {
            return {
                toString: () => {
                    return 'Translation.60225da27a5b7d4bff0bf776';
                 },
            };
        }),
    };
});

// Dynamic imports of modules that depend on IdProvider
const { default: Translation } = await import("./Translation.js");
const { default: TranslationSchema } = await import("./TranslationSchema.js");


describe("TranslationSchema Tests", () => {

    const schema: InstanceType<typeof TranslationSchema> = new TranslationSchema();

    it("should build valid data", async () => {
        const values: ITranslation = {
           type: "translation",
           language: "de",
           strings: {
                "hello world": "Hallo Welt",
                "How are you doing?": "Wie geht es dir?",
           }
        };

        const data = schema.build(values);
        expect(data).toBeInstanceOf(Translation);
        expect(data.values._hid).toMatch(/^Translation\./);
        expect(_.omit(data.values, "_hid")).toEqual(values);
    });


    it("should not build invalid data", async () => {
        // @ts-expect-error
        const values: ITranslation = {text2: "Test Text"};
        expect(() => {
            schema.build(values);
        }).toThrow();
    });

});
