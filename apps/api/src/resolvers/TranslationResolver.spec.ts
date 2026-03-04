import { jest } from '@jest/globals';

import TranslationService from "../system/translations/TranslationService.js";
import TranslationResolver from "./TranslationResolver.js";


describe("Test TranslationResolver", () => {


    it('smoke test', () => {
        expect(TranslationResolver.getInstance()).toBeInstanceOf(TranslationResolver);
    });

    it("should get a list of languages", () => {
        const mock = jest.spyOn(TranslationService.getInstance(), "getLanguages").mockReturnValueOnce(["en", "de", "es"]);
        const languages = TranslationResolver.getInstance().getLanguages();
        expect(languages).toEqual(["en", "de", "es"]);
    });


    it("should get all Translations of a language", () => {
        const mock = jest.spyOn(TranslationService.getInstance(), "getTranslation");
        TranslationResolver.getInstance().getTranslations("en");
        expect(mock).toHaveBeenCalled();
    });

    it("should translate a string", () => {
        const mock = jest.spyOn(TranslationService.getInstance(), "translate").mockImplementationOnce((language: string, stringId: string) => stringId);
        const translated = TranslationResolver.getInstance().translate("de", "hello world");
        expect(mock).toHaveBeenCalled();
    });

});