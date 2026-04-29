import Mongoose from 'mongoose';
import * as Path from 'path';
import { pathToFileURL } from 'node:url';
import type MigrationAdapter from './MigrationAdapter.js';
import type { IMigrationOperationParams, MigrationAction } from 'herp-types';
import { consoleLog } from '../utils/helper.js';


/**
 * Migration adapter that modifies MongoDB collections and documents.
 * Runs before ContentService loads, so it uses the native MongoDB driver
 * via Mongoose.connection.db instead of Mongoose models.
 */
class MongoMigrationAdapter implements MigrationAdapter {

    public readonly name = 'mongodb';

    private static readonly SUPPORTED_ACTIONS: Set<MigrationAction> = new Set([
        'removeEntity', 'renameEntity',
        'ensureField', 'addField', 'removeField', 'renameField',
        'changeFieldType', 'setDefault',
        'script',
        'databaseScript',
    ]);


    public supports(action: MigrationAction): boolean {
        return MongoMigrationAdapter.SUPPORTED_ACTIONS.has(action);
    }


    // ── Entity Operations ──────────────────────────────────────────────


    public async removeEntity(params: IMigrationOperationParams): Promise<void> {
        const { name, bundle } = params;
        const collectionName = this._getCollectionName(bundle, name);
        const db = this._getDb();

        const exists = await this._collectionExists(db, collectionName);
        if (!exists) {
            consoleLog(`Collection "${collectionName}" does not exist, skipping drop`);
            return;
        }

        await db.dropCollection(collectionName);
        consoleLog(`Dropped collection "${collectionName}"`);
    }


    public async renameEntity(params: IMigrationOperationParams): Promise<void> {
        const { from, to, bundle } = params;
        const entityName = from || params.name;
        const oldCollection = this._getCollectionName(bundle, entityName);
        const newCollection = this._getCollectionName(bundle, to);
        const db = this._getDb();

        await db.collection(oldCollection).rename(newCollection);
        consoleLog(`Renamed collection "${oldCollection}" to "${newCollection}"`);
    }


    // ── Field Operations ───────────────────────────────────────────────


    public async ensureField(params: IMigrationOperationParams): Promise<void> {
        await this._setDefaultOnExistingDocs(params);
    }


    public async addField(params: IMigrationOperationParams): Promise<void> {
        await this._setDefaultOnExistingDocs(params);
    }


    public async removeField(params: IMigrationOperationParams): Promise<void> {
        const { entity, name, bundle } = params;
        const collectionName = this._getCollectionName(bundle, entity);
        const db = this._getDb();

        const exists = await this._collectionExists(db, collectionName);
        if (!exists) return;

        const result = await db.collection(collectionName).updateMany(
            {},
            { $unset: { [name]: '' } },
        );

        consoleLog(`Removed field "${name}" from ${result.modifiedCount} documents in "${collectionName}"`);
    }


    public async renameField(params: IMigrationOperationParams): Promise<void> {
        const { entity, from, to, bundle } = params;
        const collectionName = this._getCollectionName(bundle, entity);
        const db = this._getDb();

        const exists = await this._collectionExists(db, collectionName);
        if (!exists) return;

        const result = await db.collection(collectionName).updateMany(
            {},
            { $rename: { [from]: to } },
        );

        consoleLog(`Renamed field "${from}" to "${to}" in ${result.modifiedCount} documents in "${collectionName}"`);
    }


    public async changeFieldType(params: IMigrationOperationParams): Promise<void> {
        const { entity, name, bundle, transform } = params;

        if (!transform) {
            consoleLog(`No transform specified for field "${name}", skipping MongoDB update`);
            return;
        }

        const collectionName = this._getCollectionName(bundle, entity);
        const db = this._getDb();

        const exists = await this._collectionExists(db, collectionName);
        if (!exists) return;

        const conversionExpr = this._getConversionExpression(transform, name);
        const result = await db.collection(collectionName).updateMany(
            { [name]: { $exists: true, $ne: null } },
            [{ $set: { [name]: conversionExpr } }],
        );

        consoleLog(`Changed field "${name}" type (${transform}) in ${result.modifiedCount} documents in "${collectionName}"`);
    }


    public async setDefault(params: IMigrationOperationParams): Promise<void> {
        const { entity, name, bundle } = params;
        const defaultValue = params.default;
        const collectionName = this._getCollectionName(bundle, entity);
        const db = this._getDb();

        const exists = await this._collectionExists(db, collectionName);
        if (!exists) return;

        const result = await db.collection(collectionName).updateMany(
            { $or: [{ [name]: { $exists: false } }, { [name]: null }] },
            { $set: { [name]: defaultValue } },
        );

        consoleLog(`Set default for field "${name}" on ${result.modifiedCount} documents in "${collectionName}"`);
    }


    // ── Script ─────────────────────────────────────────────────────────


    public async script(params: IMigrationOperationParams): Promise<void> {
        const { collection, pipeline } = params;

        if (!collection) {
            throw new Error('Script operation requires a "collection" parameter');
        }
        if (!pipeline || !Array.isArray(pipeline)) {
            throw new Error('Script operation requires a "pipeline" parameter (array)');
        }

        const db = this._getDb();
        const result = await db.collection(collection).updateMany({}, pipeline);

        consoleLog(`Script executed on "${collection}": ${result.modifiedCount} documents modified`);
    }


    // ── Database Script (file-based) ───────────────────────────────────


    /**
     * Runs an external .ts/.js module against the live database.
     *
     * The yml entry must declare:
     *   action: databaseScript
     *   params:
     *     scriptPath: ./<relative path to the .ts/.js file>
     *
     * The script's default export is awaited and called with the live `Db`:
     *
     *   export default async function (db) { ... }
     */
    public async databaseScript(params: IMigrationOperationParams): Promise<void> {
        const scriptPath = params.scriptPath;
        const sourcePath = params._sourcePath;

        if (!scriptPath) {
            throw new Error('databaseScript operation requires a "scriptPath" parameter');
        }
        if (!sourcePath) {
            throw new Error('databaseScript operation: migration _sourcePath is missing — the loader must populate it');
        }

        const resolved = Path.isAbsolute(scriptPath)
            ? scriptPath
            : Path.resolve(Path.dirname(sourcePath), scriptPath);

        const moduleUrl = pathToFileURL(resolved).href;
        const mod = await import(moduleUrl);
        const fn = mod?.default;
        if (typeof fn !== 'function') {
            throw new Error(`databaseScript ${resolved} has no default export function`);
        }

        const db = this._getDb();
        await fn(db);

        consoleLog(`databaseScript executed: ${resolved}`);
    }


    // ── Private Helpers ────────────────────────────────────────────────


    private _getCollectionName(bundle: string, entity: string): string {
        return `${bundle}__${entity}`;
    }


    private _getDb(): Mongoose.mongo.Db {
        const db = Mongoose.connection.db;
        if (!db) {
            throw new Error('MongoDB not connected. MongoMigrationAdapter requires an active connection.');
        }
        return db;
    }


    private async _collectionExists(db: Mongoose.mongo.Db, collectionName: string): Promise<boolean> {
        const collections = await db.listCollections({ name: collectionName }).toArray();
        return collections.length > 0;
    }


    private async _setDefaultOnExistingDocs(params: IMigrationOperationParams): Promise<void> {
        const { entity, name, bundle } = params;
        const defaultValue = params.default;

        if (defaultValue === undefined) {
            consoleLog(`No default value for field "${name}", skipping MongoDB update`);
            return;
        }

        const collectionName = this._getCollectionName(bundle, entity);
        const db = this._getDb();

        const exists = await this._collectionExists(db, collectionName);
        if (!exists) return;

        const result = await db.collection(collectionName).updateMany(
            { [name]: { $exists: false } },
            { $set: { [name]: defaultValue } },
        );

        consoleLog(`Set default for field "${name}" on ${result.modifiedCount} documents in "${collectionName}"`);
    }


    private _getConversionExpression(transform: string, fieldName: string): Record<string, unknown> {
        const fieldRef = `$${fieldName}`;

        switch (transform) {
            case 'toString':
                return { $toString: fieldRef };
            case 'toNumber':
                return { $toDouble: fieldRef };
            case 'toBoolean':
                return { $toBool: fieldRef };
            case 'toDate':
                return { $toDate: fieldRef };
            default:
                throw new Error(`Unsupported transform: "${transform}". Use toString, toNumber, toBoolean, or toDate.`);
        }
    }
}

export default MongoMigrationAdapter;
