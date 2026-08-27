import type { ModelStatic, Sequelize } from "sequelize";
import { DataTypes, Model } from "sequelize";

export type DeadLetterDirection = "toTable" | "toHerp";

/**
 * A dead-letter entry with the payload parsed back into an object.
 * Canonical shape — the persisted row and the add() input are DERIVED from
 * it (Omit / payload swap) so the three can never drift apart.
 */
export interface IDeadLetter {
    id: number;
    syncName: string;
    direction: DeadLetterDirection;
    /** The sync key of the failed item (herp key for toTable pushes). */
    key: string;
    payload: Record<string, unknown>;
    /**
     * Set when the stored payload could not be parsed back into an object —
     * `payload` is then `{}` and MUST NOT be replayed (a requeue would
     * silently no-op); the raw payload stays readable in the DB row.
     */
    payloadError?: string;
    error: string;
    failedAt: Date;
    /** How many attempts were made before the item was dead-lettered. */
    attempts: number;
}

/** The persisted row: the payload is stored JSON-serialised. */
type IDeadLetterRow = Omit<IDeadLetter, "payload" | "payloadError"> & {
    /** JSON-serialised payload of the failed push. */
    payload: string;
};

export type DeadLetterModel = Model<IDeadLetterRow, Omit<IDeadLetterRow, "id">>;

/** What callers hand to {@link DeadLetterStore.add} — the store assigns the rest. */
export type DeadLetterInput = Omit<IDeadLetter, "id" | "failedAt" | "payloadError">;

/**
 * Persistent parking lot for pushes that kept failing after every retry.
 *
 * Rides on the same Sequelize connection as the hash table so no additional
 * database configuration is needed. Entries stay until an operator (or a
 * later automated pass) requeues them via {@link Sync.requeueDeadLetter}.
 */
export default class DeadLetterStore {
    private _connection: Sequelize;
    private _model?: ModelStatic<DeadLetterModel>;

    constructor(connection: Sequelize) {
        this._connection = connection;
    }

    public async init(): Promise<void> {
        this._model = this._connection.define<DeadLetterModel>("deadLetters", {
            id: {
                type: DataTypes.INTEGER,
                allowNull: false,
                primaryKey: true,
                autoIncrement: true,
            },
            syncName: { type: DataTypes.STRING, allowNull: false },
            direction: { type: DataTypes.STRING, allowNull: false },
            key: { type: DataTypes.STRING, allowNull: false },
            payload: { type: DataTypes.TEXT, allowNull: false },
            error: { type: DataTypes.TEXT, allowNull: false },
            failedAt: { type: DataTypes.DATE, allowNull: false },
            attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        });
        await this._model.sync();
    }

    private get model(): ModelStatic<DeadLetterModel> {
        if (!this._model) throw new Error("DeadLetterStore not initialised — call init() first");
        return this._model;
    }

    public async add(entry: DeadLetterInput): Promise<void> {
        await this.model.create({
            syncName: entry.syncName,
            direction: entry.direction,
            key: entry.key,
            payload: JSON.stringify(entry.payload),
            error: entry.error,
            failedAt: new Date(),
            attempts: entry.attempts,
        });
    }

    public async list(): Promise<IDeadLetter[]> {
        const rows = await this.model.findAll({ order: [["id", "ASC"]] });
        return rows.map((r) => toDeadLetter(r.dataValues));
    }

    public async get(id: number): Promise<IDeadLetter | undefined> {
        const row = await this.model.findByPk(id);
        return row ? toDeadLetter(row.dataValues) : undefined;
    }

    public async remove(id: number): Promise<void> {
        await this.model.destroy({ where: { id } });
    }
}

function toDeadLetter(row: IDeadLetterRow): IDeadLetter {
    // Spread everything but the serialised payload — no hand-copied field
    // list that could drift when IDeadLetter grows.
    const { payload: rawPayload, ...rest } = row;
    let payload: Record<string, unknown> = {};
    let payloadError: string | undefined;
    try {
        const parsed: unknown = JSON.parse(rawPayload);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            payload = parsed as Record<string, unknown>;
        } else {
            payloadError = "payload is not a JSON object";
        }
    } catch (e) {
        // keep {} — but surface the failure so a requeue errors loudly
        // instead of replaying an empty payload as a silent no-op.
        payloadError = (e as Error).message;
    }
    return { ...rest, payload, payloadError };
}
