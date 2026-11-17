import { jest } from '@jest/globals';
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Translation, { type ITranslation } from "./Translation.js";
import TranslationService from "./TranslationService.js";
import _ from 'lodash';
import { when } from "jest-when";
import FileAdapter from "../../adapters/FileAdapter.js";

// @ts-ignore 
TranslationService.getInstance = jest.fn().mockImplementation(() => { return new TranslationService(); });

describe("Translation App Tests", () => {

    const translations: Array<ITranslation> = [
        {
            _hid: "Translation.5e464570b8bb5fe826741c97",
            type: "translation",
            language: "de",
            strings: {
                "hello": "hallo",
                "world": "Welt"
            }
        },
        {
            _hid: "Translation.5e464570b8bb5fe826741c97",
            type: "translation",
            language: "de",
            strings: {
                "world": "Erde",
                "my house": "Mein Haus",
            }
        },
    ];
    
    const untranslated: Array<ITranslation> = [
        {
            _hid: "Translation.5e464570b8bb5fe826741c97",
            type: "untranslated",
            language: "de",
            strings: {
                "Page %1 of %2": "Page %1 of %2",
                "Save": "Save",
            }
        },
    ];

    const configurationServiceMock = jest.spyOn(ConfigurationService.getInstance(), "getConfigurationsByType");
    // Disable system configurations for this tests
    const systemConfigurationServiceMock = jest.spyOn(SystemConfigurationService.getInstance(), "getConfigurationsByType");

    const configurationDAOMock = jest.spyOn(ConfigurationDAO.getInstance(), "set"); 

    const writeFileMock = jest.spyOn(FileAdapter.getInstance(), 'writeFile');

    beforeEach(() => {
        systemConfigurationServiceMock.mockImplementation(() => ([]));
        when(configurationServiceMock).calledWith("translation").mockImplementation(async () => (translations));
        when(configurationServiceMock).calledWith("untranslated").mockImplementation(async () => (untranslated));
        configurationDAOMock.mockImplementation(async item => {});
        writeFileMock.mockImplementation(async () => {});
    });

    afterEach(() => {
        systemConfigurationServiceMock.mockClear();
        configurationServiceMock.mockClear();
        configurationDAOMock.mockClear();
        writeFileMock.mockClear();
    });

    it('smoke test', () => {
        expect(TranslationService.getInstance()).toBeInstanceOf(TranslationService);
    });

    it("should load all translations", async () => {
        const translationService = TranslationService.getInstance();
        await translationService.init();

        const german = translationService.getTranslation("de");
        expect(german.strings.hello).toBe("hallo");
        expect(german.strings.world).toBe("Welt");
        expect(german.strings["my house"]).toBe("Mein Haus");


        const germanUntranslated = translationService.getUntranslated("de");
        expect(germanUntranslated.strings).toHaveProperty("Page %1 of %2");
        expect(germanUntranslated.strings).toHaveProperty("Save");
    });


    it("should translate a string", async () => {
        const translationService = TranslationService.getInstance();
        await translationService.init();

        const translated = translationService.translate("de", "hello");
        expect(translated).toBe("hallo");
    });
    

    it("should add a unknown string to untranslated", async () => {
        const translationService = TranslationService.getInstance();
        await translationService.init();

        const translated = translationService.translate("de", "Cheese cake");
        expect(translated).toBe("Cheese cake");

        const germanUntranslated = translationService.getUntranslated("de");
        expect(germanUntranslated.strings).toHaveProperty("Cheese cake");

        // New keys are written in one batch — flush the pending write first.
        await translationService.flushUntranslated();
        expect(writeFileMock).toHaveBeenCalled();
    });
    
    
});