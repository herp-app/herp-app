import TranslationService from "../system/translations/TranslationService.js";

/**
 * Service singleton to work with entities
 *
 * @class EntityService
 */
class TranslationResolver {
    private static instance: TranslationResolver;
    
    /**
     * Creates an instance of EntityService.
     * @memberof EntityService
     */
    private constructor() {

    }

    public static getInstance(): TranslationResolver {
        if (!TranslationResolver.instance) {
            TranslationResolver.instance = new TranslationResolver();
        }

        return TranslationResolver.instance;
    }

    /**
     * Get a list of all available languages
     *
     * @return {*} 
     * @memberof TranslationResolver
     */
    getLanguages() {
        return TranslationService.getInstance().getLanguages();
    }

    /**
     * Get all translations of a language
     *
     * @param {string} language
     * @return {*} 
     * @memberof TranslationResolver
     */
    getTranslations(language: string) {
        return TranslationService.getInstance().getTranslation(language);
    }
 

    /**
     * Translate a single string to a language
     *
     * @param {string} language
     * @param {string} stringId
     * @return {*} 
     * @memberof TranslationResolver
     */
    translate(language: string, stringId: string) {
        return TranslationService.getInstance().translate(language, stringId);
    }


}

export default TranslationResolver;
