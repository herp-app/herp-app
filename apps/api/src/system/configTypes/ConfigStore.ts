import * as Fs from 'fs';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import type { FileData } from '../../adapters/FileAdapter.js';
import type { IValues } from '../fields/BaseCollection.js';
import type { ConfigOperationContext } from '../migrations/configOperations/types.js';

/**
 * @file Where configuration documents are read and written: the configuration tree on disk for the
 * migration types (what the generic operations write through), the ConfigurationDAO for the types
 * their owning service persists itself (app, appInstance, appSettings). Each method makes exactly
 * the calls the old per-type writers made, so a generic write produces the same bytes they did. The
 * writer goldens in `characterization` lock these bytes for the migration types.
 * Import-light (fs, js-yaml, type imports; the DAO is loaded on use): the registry, and through it the
 * capture, imports it.
 */

/** A configuration document as read from or written to a yml. */
export type ConfigDocument = Record<string, unknown>;

/** The configuration tree of a migration run (ConfigMigrationAdapter's context). */
export class FileConfigStore {

    constructor(private readonly _ctx: ConfigOperationContext) {}

    /**
     * The first document matching every identity key, found by a recursive scan of the tree —
     * soft-deleted documents included, so an ensure updates one in place.
     */
    public async find(identity: Record<string, unknown>): Promise<FileData<ConfigDocument> | null> {
        return this._ctx.fileAdapter.findFile<ConfigDocument>(this._ctx.configurationsPath, identity);
    }

    /**
     * A new file at `relativePath` below the tree, holding only `data`: a raw overwrite (`mkdir -p`
     * of `directory` and a js-yaml dump), so a same-named file holding other documents is replaced
     * (a known quirk, kept so the bytes match the old per-type writers). Only `directory` is made,
     * so a file below it finds no folder and fails.
     * The caller names the folder (configTypeOperations.ensureConfig). It is the row folder of the
     * type. For a document that names a feature, the row folder lies below the folder of that
     * feature. For a descriptor with a file name of its own it is the folder of that file, which
     * may lie one folder deeper (a yml of config type `feature`, which has a folder of its own).
     * No name leads below the row folder: ConfigMigrationAdapter refuses a name that is no config
     * name (configNames) before it creates.
     */
    public async create(directory: string, relativePath: string, data: ConfigDocument): Promise<void> {
        await Fs.promises.mkdir(Path.join(this._ctx.configurationsPath, directory), { recursive: true });
        await Fs.promises.writeFile(Path.join(this._ctx.configurationsPath, relativePath), yaml.dump(data));
    }

    /**
     * The document of `file` written back in place: FileAdapter.writeFile keeps the other documents
     * of a multi-document file and replaces the first one matching `identifiers`.
     */
    public async update(file: FileData<ConfigDocument>, identifiers: ReadonlyArray<string>): Promise<void> {
        await this._ctx.fileAdapter.writeFile(file.data, file.path, file.filename, file.fileFormat, [...identifiers]);
    }

    /** The whole file of `file` removed — every document it holds. */
    public async unlink(file: FileData<ConfigDocument>): Promise<void> {
        await Fs.promises.unlink(file.fullPath);
    }
}


/** The documents of a type its owning service persists through ConfigurationDAO. */
export class DaoConfigStore {

    /**
     * @param directory the folder below the configuration directory new documents are filed in
     * @param read `'raw'` reads ConfigurationDAO's snapshot as stored; `'substituted'` reads through
     *             ConfigurationService, which replaces `{{config()}}` tags
     */
    constructor(
        public readonly directory: string,
        public readonly read: 'raw' | 'substituted',
    ) {}

    public async readAll(type: string): Promise<Array<IValues>> {
        if (this.read === 'raw') {
            const { default: ConfigurationDAO } = await import('../configurations/ConfigurationDAO.js');
            return ConfigurationDAO.getInstance().getAll(type);
        }
        const { default: ConfigurationService } = await import('../configurations/ConfigurationService.js');
        return ConfigurationService.getInstance().getConfigurationsByType(type);
    }

    public async write(document: IValues): Promise<void> {
        const { default: ConfigurationDAO } = await import('../configurations/ConfigurationDAO.js');
        await ConfigurationDAO.getInstance().set(document, { directory: this.directory });
    }
}
