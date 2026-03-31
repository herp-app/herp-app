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
};

export default IndexProvider;