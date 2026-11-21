import type { IValues } from '../fields/BaseCollection.js';
import ConfigurationDAO from './ConfigurationDAO.js';
import _ from 'lodash';
import { getConfigurationValues } from '../../serverconfig/index.js';

/**
 * @file Loads the configurations through ConfigurationDAO and hands out the documents of a type with
 * their `{{config(path)}}` wild tags replaced by the server config's values. It writes none.
 */

/**
 * Handles loading of configurations
 *
 * @class ConfigurationService
 */
class ConfigurationService {
    private static instance: ConfigurationService;

    private constructor() {}

    public static getInstance(): ConfigurationService {
        if (!ConfigurationService.instance) {
            ConfigurationService.instance = new ConfigurationService();
        }

        return ConfigurationService.instance;
    }

    /**
     * (Re-)loads the configurations
     *
     * @memberof ConfigurationService
     */
    public async loadConfigurations() {
        const configurationDAO = await ConfigurationDAO.getInstance();
        await configurationDAO.loadConfigurations();
    }

    
    /**
     * Checks if a config value has a syntax like {{config(path)}}. This syntax will lookup in the config file for the path and replaces the wilde tag with the value from the config file.
     * This feature enables environment specific values for the config files.
     * @param obj 
     * @returns 
     */
    private _replaceWildTags(obj: IValues): IValues {
        const configValues = getConfigurationValues();

        function runner(obj2: IValues): IValues { // the inner function which will be called recursively
            return _.transform(obj2, function(result, value, key) { // transform to a new object
                if (typeof value === "string") {
                    const matches = value.match(/(\{\{config\()(.*?)(\)\}\})/g);
                    if (matches) {
                        for (const match of matches) {
                            const keyToSearchFor = match.replace("{{config(", "").replace(")}}", "");
                            if (configValues && configValues[keyToSearchFor]) {
                                result[key] = configValues[keyToSearchFor];
                                return;
                            }
                        }
                    }
                }
    
                if (_.isArray(value)) {
                    result[key] = value.map(val => {
                        if (_.isObject(val) && val.constructor === Object) {
                            return runner(val as IValues);
                        }
                        return val;
                    });
                    return;
                }
      
                if (_.isObject(value) && value.constructor === Object) {
                    result[key] = runner(value as IValues);
                    return;
                }
            
                result[key] = value; // if the key is an object run it through the inner function - omitFromObject
            });
        }
        
        return runner(obj); // return the inner function result
    }

    /**
     * Returns all configurations of a specific configuration type
     *
     * @param {string} type
     * @return {*}  {Array<IValues>}
     * @memberof ConfigurationService
     */
    public async getConfigurationsByType(type: string): Promise<Array<IValues>> {
        const configurations =  await ConfigurationDAO.getInstance().getAll(type);

        // look for {{ values }} on each end to replace this with the value from the configs
        const output = configurations.map(config => this._replaceWildTags(config));
        
        return output;
    }
}

// Singleton export
export default ConfigurationService;
