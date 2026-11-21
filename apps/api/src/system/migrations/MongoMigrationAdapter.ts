import Mongoose from 'mongoose';
import * as Path from 'path';
import type MigrationAdapter from './MigrationAdapter.js';
import type { ConfigChangeKind, IMigrationOperationParams, MigrationAction } from 'herp-types';
import { consoleLog } from '../utils/helper.js';
import { runDatabaseScript } from './runDatabaseScript.js';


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


    /**
     * What this adapter's share of an operation would do to the data.
     *
     * The claim matters because the config adapter often answers `unchanged` for the same
     * operation — the yml already matches — while documents still lack a backfill. Without a claim
     * here, that silence used to be read as "nothing to do" and the data work was skipped.
     *
     * Each answer mirrors the corresponding executor: the same collection, the same filter, asked
     * with `limit: 1` — this is a would-it-touch-anything question, not a count. `script` and
     * `databaseScript` stay `unknown`: an arbitrary pipeline or module cannot be predicted, and
     * `unknown` means "assume work".
     */
    public async changeKind(action: MigrationAction, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
        switch (action) {
            case 'ensureField':
            case 'addField': {
                if (params.default === undefined) { return 'unchanged'; }
                return await this._touchesDocuments(params.bundle, params.entity, { [params.name]: { $exists: false } });
            }
            case 'setDefault': {
                const target = { $or: [{ [params.name]: { $exists: false } }, { [params.name]: null }] };
                return await this._touchesDocuments(params.bundle, params.entity, target);
            }
            case 'removeField': {
                if (params.strategy === 'keep') { return 'unchanged'; }
                return await this._touchesDocuments(params.bundle, params.entity, { [params.name]: { $exists: true } });
            }
            case 'renameField': {
                return await this._touchesDocuments(params.bundle, params.entity, { [params.from]: { $exists: true } });
            }
            case 'changeFieldType': {
                if (!params.transform) { return 'unchanged'; }
                const filter = params.transform === 'drop'
                    ? { [params.name]: { $exists: true } }
                    : { [params.name]: { $exists: true, $ne: null } };
                return await this._touchesDocuments(params.bundle, params.entity, filter);
            }
            case 'removeEntity': {
                const collection = this._getCollectionName(params.bundle, params.name);
                return await this._collectionExists(this._getDb(), collection) ? 'update' : 'unchanged';
            }
            case 'renameEntity': {
                const collection = this._getCollectionName(params.bundle, params.from || params.name);
                return await this._collectionExists(this._getDb(), collection) ? 'update' : 'unchanged';
            }
            default:
                return 'unknown';
        }
    }


    /** `update` when at least one document matches, `unchanged` when none can (or the collection is absent). */
    private async _touchesDocuments(bundle: string, entity: string, filter: Record<string, unknown>): Promise<ConfigChangeKind> {
        const collectionName = this._getCollectionName(bundle, entity);
        const db = this._getDb();

        if (!await this._collectionExists(db, collectionName)) {
            return 'unchanged';
        }

        const matching = await db.collection(collectionName).countDocuments(filter, { limit: 1 });
        return matching > 0 ? 'update' : 'unchanged';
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

        // A collection only exists once a document was inserted, so an entity that never held data
        // has nothing to rename — Mongo's rename would throw NamespaceNotFound and take the whole
        // migration (and with it an update) down over a no-op. Same guard as every sibling here.
        const exists = await this._collectionExists(db, oldCollection);
        if (!exists) {
            consoleLog(`Collection "${oldCollection}" does not exist, skipping rename`);
            return;
        }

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

        if (params.strategy === 'keep') {
            consoleLog(`Field "${name}" removed from config; existing values kept (strategy: keep)`);
            return;
        }

        const collectionName = this._getCollectionName(bundle, entity);
        const db = this._getDb();

        const exists = await this._collectionExists(db, collectionName);
        if (!exists) { return; }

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
        if (!exists) { return; }

        const update = params.strategy === 'drop'
            ? { $unset: { [from]: '' } }
            : { $rename: { [from]: to } };
        const result = await db.collection(collectionName).updateMany({}, update);

        consoleLog(`Renamed field "${from}" to "${to}" (${params.strategy ?? 'move'}) in ${result.modifiedCount} documents in "${collectionName}"`);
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
        if (!exists) { return; }

        if (transform === 'drop') {
            const dropResult = await db.collection(collectionName).updateMany(
                {},
                { $unset: { [name]: '' } },
            );
            consoleLog(`Changed field "${name}" type (drop) — cleared ${dropResult.modifiedCount} documents in "${collectionName}"`);
            return;
        }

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
        if (!exists) { return; }

        const collection = db.collection(collectionName);
        const target = { $or: [{ [name]: { $exists: false } }, { [name]: null }] };

        // Switch cascade: each branch fills the still-empty records that match its filter (which then
        // no longer match `target`), so the first matching branch wins; the default fills the rest.
        let filled = 0;
        for (const branch of params.branches ?? []) {
            const branchResult = await collection.updateMany(
                { $and: [target, this._toMongoQuery(branch.filter)] },
                { $set: { [name]: branch.value } },
            );
            filled += branchResult.modifiedCount;
        }

        const result = await collection.updateMany(target, { $set: { [name]: defaultValue } });

        consoleLog(`Set default for field "${name}" on ${filled + result.modifiedCount} documents in "${collectionName}" (${(params.branches ?? []).length} branch(es))`);
    }


    /** Extract a MongoDB match from an IFilter — its `fields` map is already operator-shaped. */
    private _toMongoQuery(filter: unknown): Record<string, unknown> {
        if (filter && typeof filter === 'object') {
            const fields = (filter as { fields?: unknown }).fields;
            if (fields && typeof fields === 'object') {
                return fields as Record<string, unknown>;
            }
            return filter as Record<string, unknown>;
        }
        return {};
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
     * The script's default export is awaited and called with the live `Db`
     * and the native handles of the other stores:
     *
     *   export default async function (db, stores) { ... }
     *
     * `stores.versions` is the versions store (version snapshots), undefined
     * when it is not connected. Scripts that only touch the main database
     * ignore the second argument. What the script returns is ignored here.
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

        await runDatabaseScript(resolved, this._getDb());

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
        if (!exists) { return; }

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
