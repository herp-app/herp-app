import type { IIndex, IIndexStore } from "./IIndex.js";
import _ from 'lodash';
import { readYamlFile, writeYamlFile } from "./IndexProviderUtils.js";

let indexStore: IIndexStore = {};
const indexFile: string = "indexes.yml";


export interface IFileImport {
    file: string;
    path: string;
    data: any; // should use ConfigurationTypes instead of any but causes to much work for now.
    oldData?: any;
}


/**
 * loads indexes from configuration file
 */
export function loadIndexes() {
    if (Object.keys(indexStore).length === 0) {
        const readFile = readYamlFile(indexFile);
        if (readFile && readFile.length === 1) {
            indexStore = readFile[0];
        }
    }
}


/**
 * saves the current index state in a file
 */
export function saveIndexes() {
    writeYamlFile(indexFile, indexStore);
}


/**
 * register a new index. if the index not exists value and name will be added
 * @param name name of the index
 * @param value start value of the index. 0 if not set
 */
export function registerIndex(name: string, value: number = 0) {
    loadIndexes();

    if (!indexStore.hasOwnProperty(name)) {
        indexStore[name] = {
            name,
            value,
        };
    }

    saveIndexes();
    return getIndex(name);
}


/**
 * get the current index state of an index name
 * @param name an index name already registered.
 */
export function getIndex(name: string): IIndex {
        loadIndexes();

    if (indexStore[name]) {
        return _.clone(indexStore[name]);
    }
    
    throw Error("Index does not exist");
}


/**
 * rises a index up to 1 and returns the new index
 * @param name 
 */
export function indexUp(name: string): IIndex {
    loadIndexes();
    if (indexStore[name]) {
        indexStore[name].value = indexStore[name].value + 1;
        saveIndexes();
        return getIndex(name);
    }

    throw Error("Index does not exist");
}

/**
 * resets an index back to a value (0 by default) and returns the new index.
 * Used by the IndexService's scheduled reset (e.g. weekly serial counters).
 * @param name an index name already registered.
 * @param value the value to reset to. 0 if not set.
 */
export function resetIndex(name: string, value: number = 0): IIndex {
    loadIndexes();
    if (indexStore[name]) {
        indexStore[name].value = value;
        saveIndexes();
        return getIndex(name);
    }

    throw Error("Index does not exist");
}


/**
 * sets (or clears) the reset cron expression of an index. Registers the index
 * first if it does not exist yet. Pass undefined to remove the reset.
 * @param name name of the index
 * @param reset cron expression, e.g. "0 0 * * 1" (Monday 00:00); undefined clears it
 */
export function setReset(name: string, reset?: string): IIndex {
    loadIndexes();

    if (!indexStore.hasOwnProperty(name)) {
        indexStore[name] = { name, value: 0 };
    }

    if (reset === undefined) {
        delete indexStore[name].reset;
    } else {
        indexStore[name].reset = reset;
    }

    saveIndexes();
    return getIndex(name);
}


/**
 * Returns all registered indexes
 */
export function getAllIndexes(): IIndexStore {
    loadIndexes();
    return _.cloneDeep(indexStore);
}

const IndexProvider = {
    getIndex,
    getAllIndexes,
    registerIndex,
    indexUp,
    resetIndex,
    setReset,
};

export default IndexProvider;