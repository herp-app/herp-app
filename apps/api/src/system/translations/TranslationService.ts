
import type { ITranslation } from './Translation.js';
import _ from 'lodash';
import FileAdapter from '../../adapters/FileAdapter.js';
import ConfigurationService from '../configurations/ConfigurationService.js';
import Translation from './Translation.js';
import TranslationSchema from './TranslationSchema.js';
import * as configs from '../../serverconfig/index.js';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);

/**
 * Service singleton to work with entities
 *
 * @class TranslationService
 */
class TranslationService {
    private static instance: TranslationService;
    private _translations: {[keys: string]: Translation} = {};
    private _untranslated: {[keys: string]: Translation} = {};
    private _configurationDir: string = path.join(__dirname, '/../../../', configs.getConfigurationManagement().path);

    public static getInstance(): TranslationService {
        if (!TranslationService.instance) {
            TranslationService.instance = new TranslationService();
        }

        return TranslationService.instance;
    }

    /**
     * Rebuild the translations from the configuration files, without a restart.
     *
     * Not {@link rebuildRegistry}: these are not arrays but maps keyed by language, and init() merges
     * into them with `setStrings` rather than pushing. Merging is exactly wrong for a reload — a key
     * a service stopped shipping would survive forever — so the maps are replaced outright, and the
     * previous ones are put back if the rebuild fails.
     */
    public async reload(): Promise<void> {
        const previousTranslations = this._translations;
        const previousUntranslated = this._untranslated;

        this._translations = {};
        this._untranslated = {};

        try {
            await this.init();
        } catch (e) {
            this._translations = previousTranslations;
            this._untranslated = previousUntranslated;
            throw e;
        }
    }

    public async init() {
        // load available translations
        const configurationService = ConfigurationService.getInstance();
        const translations = await configurationService.getConfigurationsByType("translation");
        for (const translation of translations) {
            const translationData = new TranslationSchema().build(translation as ITranslation);

            // check if translation is already in store
            if (this._translations[translationData.language]) {
                // merge existing translation
                this._translations[translationData.language] = this._translations[translationData.language].setStrings(translationData.strings);
            } else {
                this._translations[translationData.language] = translationData;
            }
        }

        // load saved untranslated strings
        const untranslated = await configurationService.getConfigurationsByType("untranslated");
        for (const translation of untranslated) {
            const translationData = new TranslationSchema().build(translation as ITranslation);

            // check if untranslated language is already in store
            if (this._untranslated[translationData.language]) {
                // merge existing translation
                this._untranslated[translationData.language] = this._untranslated[translationData.language].setStrings(translationData.strings);
            } else {
                this._untranslated[translationData.language] = translationData;
            }
        }

        if (!this._translations?.en) {
            this._translations.en = new TranslationSchema().build({
                type: "translation",
                language: "en",
                strings: {},
            });
        }
    }

    /**
     *  Get all translation strings of a given language code
     *
     * @param {string} language the code of a language
     * @return {*}  {Translation}
     * @memberof TranslationService
     */
    public getTranslation(language: string): Translation {
        return this._translations[language];
    }


    /**
     *  Get all untranslated strings of a given language code
     *
     * @param {string} language the code of a language
     * @return {*}  {Translation}
     * @memberof TranslationService
     */
    public getUntranslated(language: string): Translation {
        return this._untranslated[language];
    }


    /**
     * Returns Array of available Languages
     */
    public getLanguages = (): Array<string> => {
        return Object.keys(this._translations);
    }


    public translate(language: string, stringId: string) {
        if (this._translations[language]) {
            if (this._translations[language].strings[stringId]) {
                return this._translations[language].strings[stringId];
            }

            // stringId is not translated yet so add this to untranslated
            this._addStringToUntranslated(language, stringId);
        }
        
        return stringId;
    }


    private _addStringToUntranslated(language: string, stringId: string) {
        if (!this._untranslated[language]) {
            this._untranslated[language] = new TranslationSchema().build({language, type: "untranslated", strings: {}});
        }

        if (!this._untranslated[language].strings[stringId]) {
            this._untranslated[language] = this._untranslated[language].setStrings({[stringId]: stringId});
    
            // Save changed untranslated id to configuration
            FileAdapter.getInstance().writeFile(
                this._untranslated[language].values,
                this._configurationDir,
                `untranslated.${language}`,
                "yml",
                ["_hid"],
            );
        }
    }


}

// Singleton export
export default TranslationService;