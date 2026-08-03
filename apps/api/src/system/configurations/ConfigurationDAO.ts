import * as path from 'path';
import FileAdapter, { FileData } from '../../adapters/FileAdapter.js';
import * as configs from '../../serverconfig/index.js';
import { consoleLog, consoleWarn } from '../utils/helper.js';
import type { IValues } from '../fields/BaseCollection.js';
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);

/**
 * Returns the pluralized type name used as a subfolder within a bundle directory.
 * e.g. "field" → "fields", "entity" → "entities", "display" → "displays"
 */
export function pluralizeType(type: string): string {
    if (type.endsWith('y') && !/[aeiou]y$/i.test(type)) {
        return type.slice(0, -1) + 'ies';
    }
    if (/(?:s|x|z|ch|sh)$/i.test(type)) {
        return type + 'es';
    }
    return type + 's';
}

/**
 * File patterns that are valid non-configuration YAML files.
 * These are silently skipped during loadConfigurations.
 */
const NON_CONFIG_PATTERNS: RegExp[] = [
    /\.migration\.yml$/,
    /\/indexes\.yml$/,
];

class ConfigurationDAO {
    private static _instance: ConfigurationDAO;
    private _configurationDir: string = path.join(__dirname, '/../../../', configs.getConfigurationManagement().path);
    private _fileAdapter: FileAdapter = FileAdapter.getInstance();

    private _configurationFiles: FileData<IValues>[];

    private constructor() {}

    public static getInstance(): ConfigurationDAO {
        if (!ConfigurationDAO._instance) {
            ConfigurationDAO._instance = new ConfigurationDAO();
        }

        return ConfigurationDAO._instance;
    }

    /** The directory the registries are built from. */
    public get configurationDir(): string {
        return this._configurationDir;
    }

    /**
     * (Re-)Loads the configurations in the /configurations directory
     *
     * @memberof ConfigurationDAO
     */
    public async loadConfigurations() {
        consoleLog(`Loading configurations from ${this._configurationDir}`);
        const files = await this._fileAdapter.readFilesInDirectory<IValues>(this._configurationDir, ['yml', 'yaml'], true);
        this._configurationFiles = files.filter((file) => {
            // Skip soft-deleted configurations
            if (file.data?.deleted === true) {
                return false;
            }
            if (file.data?.type !== undefined) {
                return true;
            }
            // Silently skip known non-configuration files
            if (NON_CONFIG_PATTERNS.some(pattern => pattern.test(file.fullPath))) {
                return false;
            }
            consoleWarn('Invalid configuration: ' + file.fullPath);
            return false;
        });
    }

    /**
     * Keep the snapshot in step with a configuration this DAO just wrote.
     *
     * The snapshot used to be filled once, at boot, and never again — so every write widened the gap
     * between it and the disk. The config services hide that for their own data because they keep
     * their own registries, but everything that reads *here* was judging against boot state: the
     * service installation, for one, decides whether a delivered configuration references a bundle
     * it knows, and a bundle created since the process started did not exist as far as it could see.
     *
     * A soft-deleted config is dropped rather than stored, matching what loadConfigurations does
     * with one on disk.
     */
    private _remember(data: IValues, path: string, filename: string, fileFormat: FileData<IValues>['fileFormat']): void {
        const identifiers = data.type === 'bundle' ? ['name', 'type'] : ['bundle', 'name', 'type'];
        const index = this._configurationFiles.findIndex((file) =>
            identifiers.every((identifier) => file.data[identifier]?.toString() === data[identifier]?.toString()));

        if (data.deleted === true) {
            if (index >= 0) {
                this._configurationFiles.splice(index, 1);
            }
            return;
        }

        const entry = { data, path, filename, fileFormat, fullPath: `${path}/${filename}.${fileFormat}` } as FileData<IValues>;
        if (index >= 0) {
            this._configurationFiles[index] = entry;
        } else {
            this._configurationFiles.push(entry);
        }
    }

    /**
     * Returns the configuration
     *
     * @memberof ConfigurationDAO
     */
    public async getAll(type?: string): Promise<Array<IValues>> {
        const fileData = this._configurationFiles.map((file) => file.data);
        if (type !== undefined) {
            return fileData.filter((data) => data.type === type);
        }
        return fileData;
    }

    /**
     * saves configuration
     *
     * @memberof ConfigurationDAO
     */
    public async set(data: IValues) {
        let identifiers: string[] = ['name', 'type'];
        if (data?.type !== 'bundle') {
            identifiers.unshift('bundle');
        }

        identifiers.forEach((identifier) => {
            if (data[identifier] === undefined) {
                throw new Error(
                    'Data which should be saved as a configuration does not have the required identifier. Data: \n' +
                        data +
                        '\nIdentifier:' +
                        identifier,
                );
            }
        });

        // Microservices are a global registry, not bundle content — always stored under the fixed
        // system/microservices folder, independent of the service's declared bundle (which often does
        // not exist yet at registration and would otherwise misfile the entry under `unknown/`).
        if (data.type === 'microservice') {
            const targetDir = path.join(this._configurationDir, 'system', 'microservices');
            const filename = `${data[identifiers[1]]}.${data[identifiers[2]]}`;
            await this._fileAdapter.writeFile(data, targetDir, filename, 'yml', identifiers, true);
            return;
        }

        const fileToUpdate = this._configurationFiles.find((file) => {
            return identifiers.every((identifier) => {
                return file.data[identifier]?.toString() === data[identifier]?.toString();
            });
        });

        if (fileToUpdate !== undefined) {
            await this._fileAdapter.writeFile(
                data,
                fileToUpdate.path,
                fileToUpdate.filename,
                fileToUpdate.fileFormat,
                identifiers,
                false,
            );
            this._remember(data, fileToUpdate.path, fileToUpdate.filename, fileToUpdate.fileFormat);
        } else {
            if (data?.bundle === undefined) {
                // data is a bundle
                const path = this._configurationDir + '/' + data.name;
                const filename = data[identifiers[0]] as string + '.' + data[identifiers[1]] as string;
                await this._fileAdapter.writeFile(data, path, filename, 'yml', identifiers, true);
                this._remember(data, path, filename, 'yml');
            } else {
                const BundleService = await import( '../bundles/BundleService.js');
                const resolvedBundle = BundleService.default.getInstance().getBundleById(data.bundle.toString());
                const bundleName = resolvedBundle ? resolvedBundle.name : "unknown";
                const configType = data[identifiers[2]] as string;
                const typeDir = pluralizeType(configType);
                const path = this._configurationDir + '/' + bundleName + '/' + typeDir;
                const filename = data[identifiers[1]] as string + '.' + configType;
                await this._fileAdapter.writeFile(data, path, filename, 'yml', identifiers, true);
                this._remember(data, path, filename, 'yml');
            }
        }
    }
}

export default ConfigurationDAO;
