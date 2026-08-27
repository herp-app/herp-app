import type { ModelStatic, Options } from "sequelize";
import { DataTypes, Model, Sequelize } from "sequelize";
import type { HerpValues } from "./HerpClient.js";
import { stableHash } from "./stableHash.js";

export interface IHashRow {
    id: number;
    syncId: string;
    /** hash of the herp-side document, last seen */
    herp?: string | null;
    /** hash of the source-side row, last seen */
    table?: string | null;
    /** hash of the herp-side document, last seen at sync time (conflict baseline) */
    herpBase?: string | null;
    /** hash of the source-side row, last seen at sync time (conflict baseline) */
    tableBase?: string | null;
    updatedAt?: Date;
}

export type HashModel = Model<IHashRow, Omit<IHashRow, "id" | "updatedAt">>;

export interface ChangeCheck {
    /** True when the source-side hash differs from the last stored hash. */
    sourceChanged: boolean;
    /** True when the herp-side hash differs from the last stored hash. */
    herpChanged: boolean;
    /**
     * True when both sides drifted independently from the last successful sync
     * baseline → caller must decide how to resolve.
     */
    conflict: boolean;
    /** Pre-computed new hashes so the caller can persist them after the write. */
    newSourceHash?: string;
    newHerpHash?: string;
    /** The previously stored row, if any. */
    previous?: IHashRow;
}

export interface HashTableOptions {
    /**
     * Keys ignored when hashing herp values (e.g. updatedAt / updatedBy that
     * change without semantic difference).
     */
    herpIgnoreKeys?: string[];
}

/**
 * Persistent per-table digest store.
 *
 * Every row maps a sync-id to two hashes (`table`, `herp`) plus their
 * baselines from the last completed bi-directional sync. The baselines let us
 * detect concurrent edits on both sides instead of last-write-wins.
 */
export default class HashTable {
    private _connection: Sequelize;
    private _models: Map<string, ModelStatic<HashModel>> = new Map();
    private _options: HashTableOptions;

    get models() {
        return this._models;
    }
    get connection() {
        return this._connection;
    }

    constructor(connectionOptions: Options, options: HashTableOptions = {}) {
        // sequelize logs every statement to console by default — far too noisy.
        // Callers can re-enable it by passing `logging: console.log`.
        const opts: Options = { logging: false, ...connectionOptions };
        this._connection = new Sequelize(opts);
        this._options = options;
    }

    public async init() {
        await this._connection.authenticate();
    }

    public async close() {
        await this._connection.close();
    }

    public async createHashtable(name: string): Promise<ModelStatic<HashModel>> {
        if (this._models.has(name)) return this._models.get(name)!;

        const model = this._connection.define<HashModel>(name, {
            id: {
                type: DataTypes.INTEGER,
                allowNull: false,
                primaryKey: true,
                autoIncrement: true,
            },
            syncId: { type: DataTypes.STRING, allowNull: false, unique: true },
            herp: { type: DataTypes.STRING },
            table: { type: DataTypes.STRING },
            herpBase: { type: DataTypes.STRING },
            tableBase: { type: DataTypes.STRING },
        });

        await model.sync();
        await this._addMissingColumns(model);
        this._models.set(name, model);
        return model;
    }

    /**
     * Lightweight forward-only migration: any attribute that exists on the
     * model definition but is missing in the on-disk table is added.
     * Catches the common case where a hash database was created by an older
     * version of this service (e.g. without `herpBase` / `tableBase`).
     *
     * We never drop or retype columns — that is left to the operator.
     */
    private async _addMissingColumns(model: ModelStatic<HashModel>): Promise<void> {
        const qi = this._connection.getQueryInterface();
        const tableName = model.getTableName() as string;
        let existing: Record<string, unknown>;
        try {
            existing = (await qi.describeTable(tableName)) as Record<string, unknown>;
        } catch {
            return; // table didn't exist; sync() above will have just created it
        }
        const attrs = (model as any).rawAttributes as Record<string, any>;
        for (const [attrName, attrDef] of Object.entries(attrs)) {
            const columnName = attrDef.field ?? attrName;
            if (existing[columnName] === undefined) {
                await qi.addColumn(tableName, columnName, attrDef);
            }
        }
    }

    private _hashSource(data: unknown): string {
        return stableHash(data);
    }

    private _hashHerp(data: unknown): string {
        return stableHash(data, this._options.herpIgnoreKeys ?? ["updatedAt", "updatedBy"]);
    }

    /**
     * Examine a row from either side and report what changed compared to the
     * persisted state. Does not write — call {@link recordSourceSync} or
     * {@link recordHerpSync} afterwards.
     */
    public async inspect(
        db: ModelStatic<HashModel>,
        syncId: string,
        opts: { source?: unknown; herp?: HerpValues; previous?: IHashRow | null },
    ): Promise<ChangeCheck> {
        // `previous` short-circuits the row fetch when the caller already
        // loaded the baseline (`null` = known absent, `undefined` = unknown →
        // fetch). Callers evaluating a row twice (change check first, conflict
        // check once the herp doc is loaded) reuse the first fetch this way.
        const previous =
            opts.previous !== undefined
                ? (opts.previous ?? undefined)
                : (await db.findOne({ where: { syncId } }))?.dataValues;

        const newSourceHash = opts.source !== undefined ? this._hashSource(opts.source) : undefined;
        const newHerpHash = opts.herp !== undefined ? this._hashHerp(opts.herp) : undefined;

        const sourceChanged =
            newSourceHash !== undefined && (previous?.table ?? null) !== newSourceHash;
        const herpChanged =
            newHerpHash !== undefined && (previous?.herp ?? null) !== newHerpHash;

        // Conflict = both sides drifted away from the agreed baseline.
        const conflict =
            !!previous &&
            !!previous.tableBase &&
            !!previous.herpBase &&
            newSourceHash !== undefined &&
            newHerpHash !== undefined &&
            newSourceHash !== previous.tableBase &&
            newHerpHash !== previous.herpBase;

        return { sourceChanged, herpChanged, conflict, newSourceHash, newHerpHash, previous };
    }

    /** Record that source-side data was synced into herp. */
    public async recordSourceSync(
        db: ModelStatic<HashModel>,
        syncId: string,
        sourceData: unknown,
        herpData: HerpValues,
    ): Promise<void> {
        const sourceHash = this._hashSource(sourceData);
        const herpHash = this._hashHerp(herpData);
        await this._upsert(db, syncId, {
            table: sourceHash,
            herp: herpHash,
            tableBase: sourceHash,
            herpBase: herpHash,
        });
    }

    /** Record that herp-side data was synced into the source. */
    public async recordHerpSync(
        db: ModelStatic<HashModel>,
        syncId: string,
        herpData: HerpValues,
        sourceData: unknown,
    ): Promise<void> {
        const sourceHash = this._hashSource(sourceData);
        const herpHash = this._hashHerp(herpData);
        await this._upsert(db, syncId, {
            table: sourceHash,
            herp: herpHash,
            tableBase: sourceHash,
            herpBase: herpHash,
        });
    }

    private async _upsert(
        db: ModelStatic<HashModel>,
        syncId: string,
        values: Partial<IHashRow>,
    ): Promise<void> {
        const existing = await db.findOne({ where: { syncId } });
        if (existing) {
            await existing.update(values);
        } else {
            await db.create({ syncId, ...values });
        }
    }

    public async clear(): Promise<void> {
        await Promise.all(
            Array.from(this._models.values()).map((m) =>
                m.update({ herp: null, table: null, herpBase: null, tableBase: null }, { where: {} }),
            ),
        );
    }
}
