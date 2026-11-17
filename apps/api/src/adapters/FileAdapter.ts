import * as Fs from 'fs';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import { consoleLog } from '../system/utils/helper.js';

// File formats, that his Adapter can de-/encode
// When adding a file format, please update the _encode() and _decode() function
type FileFormat = 'yml' | 'yaml';

/**
 * A wrapper to contain the actual file data itself and meta data of the file
 *
 * @export
 * @class FileData
 * @template T
 */
export class FileData<T> {
    constructor(
        public path: string,
        public filename: string,
        public fileFormat: FileFormat,
        public data?: T,
    ) {}

    public get fullPath(): string {
        return this.path + this.filename + '.' + this.fileFormat;
    }
}

/**
 * An adapter singleton which can en-/decode UTF-8 files, like yml
 *
 * @class FileAdapter
 */
class FileAdapter {
    private static instance: FileAdapter;

    private constructor() {}

    /**
     * Returns the instance of the FileAdapter
     *
     * @static
     * @return {*}  {FileAdapter}
     * @memberof FileAdapter
     */
    public static getInstance(): FileAdapter {
        if (!FileAdapter.instance) {
            FileAdapter.instance = new FileAdapter();
        }

        return FileAdapter.instance;
    }

    /**
     * The decoding of the data from the file happens here
     *
     * @private
     * @template T
     * @param {Buffer} fileData
     * @param {FileFormat} fileFormat
     * @return {*}  {T[]}
     * @memberof FileAdapter
     */
    private _decode<T>(fileData: Buffer, fileFormat: FileFormat, fileName: string): T[] {
        switch (fileFormat) {
            case 'yml':
            case 'yaml':
                try {
                    return yaml.loadAll(fileData.toString()) as T[];
                } catch (error) {
                    throw new Error(`File ${fileName} decoding error. This file does not full fill the yml specifications`);
                }
            default:
                throw Error('File format for decoding not supported: ' + fileFormat);
        }
    }

    /**
     * The encoding of the data for the file happens here
     *
     * @private
     * @param {unknown} data
     * @param {FileFormat} fileFormat
     * @return {*}  {string}
     * @memberof FileAdapter
     */
    private _encode(data: unknown, fileFormat: FileFormat): string {
        switch (fileFormat) {
            case 'yml':
            case 'yaml':
                if (Array.isArray(data)) {
                    return data.reduce((totalString, singleData) => totalString + '\n---\n' + yaml.dump(singleData), '');
                }
                return yaml.dump(data);
            default:
                throw Error('File format for encoding not supported: ' + fileFormat);
        }
    }

    /**
     * Handles the reading of the file data and all of it's exemptions
     *
     * @private
     * @param {string} path
     * @param {string} filename
     * @return {*}  {Promise<Buffer>}
     * @memberof FileAdapter
     */
    private async _readFileData(path: string, filename: string, fileFormat: FileFormat): Promise<Buffer> {
        const fullPath = Path.join(path, filename + '.' + fileFormat);
        try {
            await Fs.promises.access(fullPath, Fs.constants.F_OK);
        } catch (error) {
            throw new Error(`File does not exist: ${fullPath}`);
        }
        try {
            await Fs.promises.access(fullPath, Fs.constants.R_OK);
        } catch (error) {
            throw new Error(`Permission error: Can not read file ${fullPath}`);
        }
        try {
            return await Fs.promises.readFile(fullPath);
        } catch (error) {
            throw new Error(`Something gone wrong when reading from ${fullPath}: ${error}`);
        }
    }

    /**
     * Read a single File
     *
     * @template T
     * @param {string} path
     * @param {string} filename
     * @param {FileFormat} fileFormat
     * @return {*}  {Promise<Array<FileData<T>>>}
     * @memberof FileAdapter
     */
    public async readFile<T>(path: string, filename: string, fileFormat: FileFormat): Promise<Array<FileData<T>>> {
        // normalize the path
        path = Path.normalize(path + '/');
        const fileData = await this._readFileData(path, filename, fileFormat);
        return this._decode<T>(fileData, fileFormat, filename).map((data) => new FileData<T>(path, filename, fileFormat, data));
    }

    /**
     * Read all files in a directory
     *
     * @template T
     * @param {string} path
     * @param {Array<FileFormat>} fileFormats
     * @param {boolean} [recursive=false] include sub-folders?
     * @param {RegExp} [fileNameFilter]
     * @return {*}  {Promise<Array<FileData<T>>>}
     * @memberof FileAdapter
     */
    public async readFilesInDirectory<T>(
        path: string,
        fileFormats: Array<FileFormat>,
        recursive: boolean = false,
        fileNameFilter?: RegExp,
    ): Promise<Array<FileData<T>>> {
        // normalize the path
        path = Path.normalize(path + '/');

        // get all filenames in the directory
        try {
            await Fs.promises.access(path, Fs.constants.F_OK);
        } catch (error) {
            throw new Error(`Directory does not exist: ${path}`);
        }
        try {
            await Fs.promises.access(path, Fs.constants.R_OK);
        } catch (error) {
            throw new Error(`Permission error: Can not read directory: ${path}`);
        }
        let filesFullPaths: Fs.Dirent[];
        try {
            filesFullPaths = await Fs.promises.readdir(path, { withFileTypes: true });
        } catch (error) {
            throw new Error(`Something gone wrong when reading Directory: ${path} \nError: ${error}`);
        }
        const filesMeta = filesFullPaths
            // filter out: all non files, all wrong file formats, all files that don't full fill the optional regex
            .filter((fileName) => {
                const isFile = fileName.isFile();
                const formatCorrect = fileFormats.includes(Path.parse(fileName.name).ext.substring(1) as FileFormat);
                const regexCorrect = fileNameFilter !== undefined ? fileNameFilter.test(Path.parse(fileName.name).name) : true;

                return isFile && formatCorrect && regexCorrect;
            })
            // create FileData with the path but without the data itself (yet)
            .map(
                (filteredFileName) =>
                    new FileData<T>(
                        path,
                        Path.parse(filteredFileName.name).name,
                        Path.parse(filteredFileName.name).ext.substring(1) as FileFormat,
                    ),
            );

        // start search of the sub-folders when recursive is set to true
        let subFoldersResults: Promise<FileData<T>[]>[];
        if (recursive) {
            subFoldersResults = filesFullPaths
                .filter((entry) => entry.isDirectory())
                .map((subDirectory) =>
                    this.readFilesInDirectory<T>(Path.join(path + subDirectory.name), fileFormats, true, fileNameFilter),
                );
        }

        // read all files asynchronously
        const filesData = await Promise.all<Buffer | Error>(
            filesMeta
                .map((fileMeta) => {
                    return this._readFileData(fileMeta.path, fileMeta.filename, fileMeta.fileFormat);
                })
                .map((p) => p.catch((e) => e)),
        );

        // safe the read files in result
        const result: FileData<T>[] = [];
        for (let i = 0; i < filesMeta.length; i++) {
            const fileMeta = filesMeta[i];
            const fileData = filesData[i];

            if (fileData instanceof Error) {
                consoleLog(`${fileData}`);
                continue;
            }

            // decode fileData
            let data: T[];
            try {
                data = this._decode<T>(fileData, fileMeta.fileFormat, fileMeta.filename);
            } catch (decodeError) {
                consoleLog(`${decodeError}`);
                continue;
            }
            if (data.length === 1) {
                // the file has only one data structure
                fileMeta.data = data[0];
                result.push(fileMeta);
            } else {
                // the file has a array of data structures
                const siblingsFilesData: FileData<T>[] = [];
                for (let j = 0; j < data.length; j++) {
                    // generate extra FileData for each sub-document
                    siblingsFilesData.push(new FileData(fileMeta.path, fileMeta.filename, fileMeta.fileFormat, data[j]));
                }
                result.push(...siblingsFilesData);
            }
        }

        // resolve the results of the sub-folders (only now for performance reasons)
        if (recursive && subFoldersResults !== undefined) {
            const subFolderResultsWithErrors = await Promise.all<FileData<T>[] | Error>(subFoldersResults.map((p) => p.catch((e) => e)));
            const subFolderResults = subFolderResultsWithErrors.filter((entry) => {
                if (entry instanceof Error) {
                    consoleLog(`${entry}`);
                    return false;
                } else {
                    return true;
                }
            }) as FileData<T>[][];
            subFolderResults.forEach((subFolderResult) => {
                result.push(...subFolderResult);
            });
        }

        return result;
    }

    /**
     * Writes data to the file
     *
     * @param {unknown} data
     * @param {string} path
     * @param {string} filename e.g. "file.yml"
     * @param {FileFormat} fileFormat e.g. ["yml", "yaml"]
     * @param {string[]} identifier is needed in case when the file has multiple data structures/sub-documents
     * @param {boolean} [autoCreateFile=true]
     * @memberof FileAdapter
     */
    public async writeFile(
        data: unknown,
        path: string,
        filename: string,
        fileFormat: FileFormat,
        identifier: string[],
        autoCreateFile: boolean = true,
    ) {
        let fileDoesExist = true;
        // normalize the path
        path = Path.normalize(path + '/');
        const fullPath = Path.join(path, filename + '.' + fileFormat);

        try {
            await Fs.promises.access(path, Fs.constants.F_OK);
        } catch (error) {
            await Fs.promises.mkdir(path, { recursive: true });
        }

        try {
            await Fs.promises.access(fullPath, Fs.constants.F_OK);
        } catch (error) {
            fileDoesExist = false;
            if (!autoCreateFile) {
                throw new Error(`File does not exist: ${fullPath}`);
            }
        }

        if (fileDoesExist) {
            try {
                await Fs.promises.access(fullPath, Fs.constants.W_OK);
            } catch (error) {
                throw new Error(`Permission error: Can not write to ${fullPath}`);
            }
        }

        // check if the file contains an array of data structure
        try {
            const oldFileContents = await this.readFile(path, filename, fileFormat);
            if (oldFileContents.length > 1) {
                const fileContentToChange = oldFileContents.findIndex((oldFileContent) => {
                    return identifier.every((currentIdentifier) => {
                        return oldFileContent.data[currentIdentifier]?.toString() === data[currentIdentifier]?.toString();
                    });
                });
                if (fileContentToChange !== -1) {
                    oldFileContents[fileContentToChange].data = data;
                    data = oldFileContents.map((el) => el?.data);
                } else {
                    const oldFileContentData = oldFileContents.map((el) => el?.data);
                    data = [...oldFileContentData, data];
                }
            }
        } catch (error) {}
        // find the data structure of the changed data
        try {
            await Fs.promises.writeFile(fullPath, this._encode(data, fileFormat));
        } catch (error) {
            throw new Error(`Something gone wrong when writing to ${fullPath}: ${error}`);
        }
    }

    /**
     * Appends data to a file
     *
     * @param {unknown} data
     * @param {string} path
     * @param {string} filename e.g. "file.yml"
     * @param {FileFormat} fileFormat e.g. ["yml", "yaml"]
     * @param {boolean} [autoCreateFile=true]
     * @memberof FileAdapter
     */
    public async appendFile(data: unknown, path: string, filename: string, fileFormat: FileFormat, autoCreateFile: boolean = true) {
        let fileDoesExist = true;
        // normalize the path
        path = Path.normalize(path + '/');
        const fullPath = Path.join(path, filename + '.' + fileFormat);
        try {
            await Fs.promises.access(fullPath, Fs.constants.F_OK);
        } catch (error) {
            fileDoesExist = false;
            if (!autoCreateFile) {
                throw new Error(`File does not exist: ${fullPath}`);
            }
        }

        if (fileDoesExist) {
            try {
                await Fs.promises.access(fullPath, Fs.constants.W_OK);
            } catch (error) {
                throw new Error(`Permission error: Can not append to ${fullPath}`);
            }
        }
        try {
            await Fs.promises.appendFile(fullPath, this._encode(data, fileFormat));
        } catch (error) {
            throw new Error(`Something gone wrong when writing/appending to ${fullPath}: ${error}`);
        }
    }


    /**
     * Searches recursively for a configuration matching all given identifiers.
     * Handles multi-document YAML files (each document is checked independently).
     *
     * @template T
     * @param {string} rootPath directory to search in
     * @param {Record<string, unknown>} identifiers key-value pairs that must all match on the data
     * @param {Array<FileFormat>} [fileFormats=['yml']]
     * @return {Promise<FileData<T> | null>} the matching FileData or null
     */
    public async findFile<T>(
        rootPath: string,
        identifiers: Record<string, unknown>,
        fileFormats: Array<FileFormat> = ['yml'],
    ): Promise<FileData<T> | null> {
        let allFiles: FileData<T>[];
        try {
            allFiles = await this.readFilesInDirectory<T>(rootPath, fileFormats, true);
        } catch {
            return null;
        }

        return allFiles.find((file) => {
            if (!file.data || typeof file.data !== 'object') { return false; }
            return Object.entries(identifiers).every(([key, value]) => {
                return (file.data as Record<string, unknown>)[key] === value;
            });
        }) ?? null;
    }
}

export default FileAdapter;
