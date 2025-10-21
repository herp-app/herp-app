import Translation, { ITranslation } from "./Translation.js";
import TranslationSchema from "./TranslationSchema.js";

jest.mock('../utils/idProvider/IdProvider', () => {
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


describe("TranslationSchema Tests", () => {

    const schema: TranslationSchema = new TranslationSchema();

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
        expect(data.values).toEqual({
            ...values,
            _hid: "Translation.60225da27a5b7d4bff0bf776",
        });
    });


    it("should not build invalid data", async () => {
        // @ts-expect-error
        const values: ITranslation = {text2: "Test Text"};
        expect(() => {
            schema.build(values);
        }).toThrowError();
    });

});
