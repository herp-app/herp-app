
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
     * an app stopped shipping would survive forever — so the maps are replaced outright, and the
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
    };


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
            this._scheduleUntranslatedWrite(language);
        }
    }

    /** Languages whose untranslated file is waiting to be written. */
    private _untranslatedDirty = new Set<string>();
    private _untranslatedFlushTimer?: NodeJS.Timeout;
    private static readonly UNTRANSLATED_FLUSH_DELAY_MS = 2_000;

    /**
     * Collects new keys and writes each language's untranslated file once
     * per flush instead of once per key: a fresh language reports hundreds
     * of keys within seconds, and every one of them rewrote the whole
     * catalog, racing the previous unawaited write on the same file.
     */
    private _scheduleUntranslatedWrite(language: string): void {
        this._untranslatedDirty.add(language);
        if (this._untranslatedFlushTimer) { return; }
        this._untranslatedFlushTimer = setTimeout(() => {
            this._untranslatedFlushTimer = undefined;
            void this.flushUntranslated();
        }, TranslationService.UNTRANSLATED_FLUSH_DELAY_MS);
        this._untranslatedFlushTimer.unref?.();
    }

    /** Writes every pending untranslated file now. */
    public async flushUntranslated(): Promise<void> {
        if (this._untranslatedFlushTimer) {
            clearTimeout(this._untranslatedFlushTimer);
            this._untranslatedFlushTimer = undefined;
        }
        const languages = [...this._untranslatedDirty];
        this._untranslatedDirty.clear();
        for (const language of languages) {
            const untranslated = this._untranslated[language];
            if (!untranslated) { continue; }
            await FileAdapter.getInstance().writeFile(
                untranslated.values,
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