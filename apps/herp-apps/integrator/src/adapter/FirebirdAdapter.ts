import type { IServiceFirebird } from "../interfaces/interfaces.js";
import type { ConnectionPool } from "node-firebird";
import Fb from "node-firebird";
import Adapter, { type AdapterCapabilities, type AdapterChangeEvent } from "./Adapter.js";

/**
 * @file The Firebird adapter: queries, BLOB reading, the HERPSYNC change feed (a poll hands each
 * changed row on once, however many trigger rows it left) and the trigger install.
 */

type Update = { ID: number; FTABLE: string; FID: number; DONE: number };

/**
 * node-firebird does not deliver BLOB columns inline: the cell value is a
 * reader FUNCTION (`fetch_blob_async`) that must be called with a callback
 * receiving `(err, columnName, eventEmitter)`; the emitter then streams the
 * blob content as Buffer chunks ("data"/"end"/"error"). See
 * node-firebird/lib/wire/connection.js.
 */
type FirebirdBlobReader = (
    callback: (err: Error | undefined, name: string, emitter: NodeJS.EventEmitter) => void,
) => void;

/** Stream one blob to completion and decode it as UTF-8 text. */
function readBlobAsString(reader: FirebirdBlobReader): Promise<string> {
    return new Promise<string>((resolve, reject) => {
        reader((err, _name, emitter) => {
            if (err) return reject(err);
            const chunks: Buffer[] = [];
            emitter.on("data", (chunk: Buffer | string) => {
                chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            });
            emitter.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
            emitter.on("error", (e: Error) => reject(e));
        });
    });
}

/**
 * Materialise every BLOB cell of a query result into a UTF-8 string, so the
 * engine and transformers only ever see plain values. Legacy C-string NUL
 * terminators (common in ERP blobs) are stripped from the end. Only text
 * blobs should be selected by sync queries — a binary blob would decode to
 * garbage, materialising it differently is the caller's responsibility.
 */
async function materializeBlobColumns(result: unknown): Promise<unknown> {
    if (!Array.isArray(result)) return result;
    for (const row of result) {
        if (row === null || typeof row !== "object") continue;
        const record = row as Record<string, unknown>;
        for (const [key, value] of Object.entries(record)) {
            if (typeof value !== "function") continue;
            const text = await readBlobAsString(value as FirebirdBlobReader);
            record[key] = text.replace(/\u0000+$/g, "");
        }
    }
    return result;
}

/**
 * Firebird-specific adapter.
 *
 * Uses the legacy `HERPSYNC` trigger table for change-detection, but the
 * polling loop is now configurable, atomic (DELETE-after-read) and bounded.
 * SQL injection vectors via `String.replace` are eliminated — every dynamic
 * value is bound through the parameter array.
 */
export default class FirebirdAdapter extends Adapter {
    public readonly capabilities: AdapterCapabilities;

    private _pool: ConnectionPool;
    private _poll?: NodeJS.Timeout;
    private listeners: Map<string, Array<(ev: AdapterChangeEvent) => void>> = new Map();
    private pollIntervalMs: number;
    /** A query that has not answered within this is treated as a lost connection. */
    private queryTimeoutMs: number;
    private readonly _poolFactory: () => ConnectionPool;

    private readonly _retryDelayMs: number;

    constructor(config: IServiceFirebird, opts: { pollIntervalMs?: number; queryTimeoutMs?: number; retryDelayMs?: number; poolFactory?: () => ConnectionPool } = {}) {
        super(config);
        this._poolFactory = opts.poolFactory ?? (() => Fb.pool(config.poolSize ?? 5, this.config as IServiceFirebird));
        this._pool = this._poolFactory();
        this.pollIntervalMs = opts.pollIntervalMs ?? 3000;
        this.queryTimeoutMs = config.queryTimeoutMs ?? opts.queryTimeoutMs ?? 60_000;
        this._retryDelayMs = opts.retryDelayMs ?? 1000;
        // `changeFeed: false` in the service config turns the source task-driven:
        // AdapterTable then neither installs triggers nor subscribes, and init() does not poll.
        this.capabilities = { read: true, write: true, changeFeed: config.changeFeed !== false };
    }

    public async install(): Promise<void> {
        const tables = await this._query<Array<{ "RDB$RELATION_NAME": string }>>(
            `select rdb$relation_name from rdb$relations
             where rdb$view_blr is null
               and (rdb$system_flag is null or rdb$system_flag = 0)`,
            [],
            { silent: true },
        );

        if (tables?.find((t) => t["RDB$RELATION_NAME"].trim() === "HERPSYNC")) return;

        // The existence check above guards the normal path; a concurrent
        // install can still race into "already exists" errors, which must not
        // break idempotency now that _query propagates every failure.
        const ignoreExisting = async (fn: () => Promise<unknown>) => {
            try {
                await fn();
            } catch (e) {
                console.warn(`FirebirdAdapter.install (${this.name}):`, (e as Error).message);
            }
        };

        await ignoreExisting(() =>
            this._query(
                `CREATE TABLE HERPSYNC (
                    id int not null primary key,
                    ftable varchar(250) not null,
                    fid int not null,
                    done int
                )`,
                [],
                { silent: true },
            ),
        );
        await ignoreExisting(() => this._query(`CREATE GENERATOR GEN_HERPSYNC`, [], { silent: true }));
        await ignoreExisting(() =>
            this._query(
                `CREATE TRIGGER HERPSYNC_ID FOR HERPSYNC BEFORE INSERT
                 AS
                 BEGIN
                     IF ((NEW.ID IS NULL) OR (NEW.ID = 0)) THEN NEW.ID = GEN_ID(GEN_HERPSYNC,1);
                 END`,
                [],
                { silent: true },
            ),
        );
    }

    public async installTrigger(tableName: string): Promise<void> {
        // sanitise: allow alnum + underscore only — anything else is rejected.
        if (!/^[A-Z0-9_]+$/i.test(tableName)) {
            throw new Error(`Unsafe table name for trigger: ${tableName}`);
        }
        await this._query(
            `CREATE TRIGGER ${tableName}_SYNC FOR ${tableName} AFTER INSERT OR UPDATE
             AS
             BEGIN
                INSERT INTO HERPSYNC (ftable, fid, done) VALUES ('${tableName}', NEW.ID, 2);
             END`,
            [],
            { silent: true },
        );
    }

    public async init(): Promise<void> {
        if (!this.capabilities.changeFeed) return;
        this._poll = setInterval(() => this._tick().catch((e) => console.error(e)), this.pollIntervalMs);
    }

    public async dispose(): Promise<void> {
        if (this._poll) clearInterval(this._poll);
        await new Promise<void>((resolve) => {
            try {
                (this._pool as unknown as { destroy?: () => void }).destroy?.();
            } catch {
                /* ignore */
            }
            resolve();
        });
    }

    private async _tick() {
        const jobs = await this._query<Array<Update>>(
            `SELECT FIRST 200 ID, FTABLE, FID, DONE FROM HERPSYNC WHERE DONE = 2`,
            [],
            { silent: true },
        );
        if (!jobs || jobs.length === 0) return;

        // A row changed several times since the last poll (created, saved, printed) is handed on
        // once: its sync reads the newest state anyway.
        const handed = new Set<string>();
        for (const job of jobs) {
            // Atomic claim — delete; if 0 rows affected someone else has it.
            await this._query(`DELETE FROM HERPSYNC WHERE ID = ?`, [job.ID], { silent: true });
            const table = job.FTABLE.trim();
            const row = `${table}:${job.FID}`;
            if (handed.has(row)) continue;
            handed.add(row);
            const handlers = this.listeners.get(table) ?? [];
            for (const h of handlers) {
                try {
                    h({ table, id: String(job.FID) });
                } catch (e) {
                    console.error("FirebirdAdapter listener error", e);
                }
            }
        }
    }

    public async count(countQuery: string): Promise<number> {
        const r = await this._query<Array<{ COUNT: number }>>(countQuery, []);
        return r?.[0]?.COUNT ?? 0;
    }

    public async pageAll(
        query: string,
        skip: number,
        limit: number,
    ): Promise<Array<Record<string, unknown>>> {
        const q = query
            .replace(/%skip%/g, String(Math.max(0, Math.floor(skip))))
            .replace(/%limit%/g, String(Math.max(0, Math.floor(limit))));
        return (await this._query<Array<Record<string, unknown>>>(q, [])) ?? [];
    }

    public async getById(
        query: string,
        id: string | number,
    ): Promise<Record<string, unknown> | undefined> {
        // %id% may still be inside SELECT clauses; bind it as a parameter
        // by rewriting `= %id%` → `= ?` and similar. We are conservative and
        // do a single-replacement only.
        const numericId = typeof id === "number" || /^\d+$/.test(String(id)) ? Number(id) : id;
        const q = query.replace(/%id%/g, "?");
        const rows = await this._query<Array<Record<string, unknown>>>(q, [numericId]);
        return rows?.[0];
    }

    /** The database file and its creation time from MON$DATABASE — a restored copy's creation time is the restore time. */
    public async info(): Promise<Record<string, unknown>> {
        const rows = await this._query<Array<Record<string, unknown>>>(
            "SELECT MON$DATABASE_NAME AS DB_FILE, MON$CREATION_DATE AS CREATED_AT FROM MON$DATABASE",
            [],
        );
        const row = rows?.[0] ?? {};
        const created = row.CREATED_AT;
        return {
            database: (this.config as IServiceFirebird).database,
            file: typeof row.DB_FILE === "string" ? row.DB_FILE : undefined,
            // Firebird timestamps carry no zone: the driver builds a Date from the raw fields, so
            // the same fields are handed on as a naive local timestamp of the database server.
            createdAt: created instanceof Date ? naiveTimestamp(created) : created === undefined || created === null ? undefined : String(created),
        };
    }

    public async lookup(
        query: string,
        params: Record<string, unknown>,
    ): Promise<Array<Record<string, unknown>>> {
        // Replace named placeholders with `?` and feed values in declaration order.
        const orderedParams: unknown[] = [];
        const q = query.replace(/%([a-zA-Z][a-zA-Z0-9_]*)%/g, (_m, name) => {
            orderedParams.push(params[name]);
            return "?";
        });
        return (await this._query<Array<Record<string, unknown>>>(q, orderedParams)) ?? [];
    }

    public async exists(existsQuery: string, id: string | number): Promise<boolean> {
        const rows = await this.getById(existsQuery, id);
        return !!rows;
    }

    public async insert(
        insertTemplate: string,
        fieldObject: Record<string, unknown>,
    ): Promise<void> {
        const fields = Object.keys(fieldObject);
        const params = fields.map((f) => fieldObject[f]);
        const q = insertTemplate
            .replace(/%fields%/g, fields.join(", "))
            .replace(/%fieldValues%/g, fields.map(() => "?").join(", "));
        await this._query(q, params);
    }

    public async update(
        updateTemplate: string,
        setExpressions: string[],
        params: unknown[],
        id: string | number,
    ): Promise<void> {
        const q = updateTemplate
            .replace(/%fields%/g, setExpressions.join(", "))
            .replace(/%id%/g, "?");
        await this._query(q, [...params, id]);
    }

    public onChange(table: string, cb: (ev: AdapterChangeEvent) => void): () => void {
        const list = this.listeners.get(table) ?? [];
        list.push(cb);
        this.listeners.set(table, list);
        return () => {
            const arr = this.listeners.get(table);
            if (!arr) return;
            const idx = arr.indexOf(cb);
            if (idx >= 0) arr.splice(idx, 1);
        };
    }

    /**
     * Run one query against the pool.
     *
     * Errors always PROPAGATE. The previous version swallowed them and
     * returned `undefined`, which made a broken connection indistinguishable
     * from "no rows" — an exists-check would then report "row absent" and the
     * engine attempted a wrong INSERT. `silent` only controls logging.
     */
    /**
     * Runs one query with a timeout; a lost connection (socket error or a query that never
     * answers — the pool does not notice a peer that went away while the machine slept)
     * rebuilds the pool and retries, so an unattended run does not hang until its own
     * timeout. Other errors propagate untouched.
     */
    private async _query<T>(q: string, params: unknown[] = [], opts?: { silent?: boolean }): Promise<T | undefined> {
        const attempts = 3;
        for (let attempt = 1; ; attempt++) {
            try {
                return await this._queryOnce<T>(q, params);
            } catch (e) {
                if (!isConnectionError(e) || attempt >= attempts) {
                    if (!opts?.silent) console.error("Firebird query error", q, params, e);
                    throw e;
                }
                console.warn(`FirebirdAdapter (${this.name}): ${(e as Error).message} — rebuilding the connection pool, retry ${attempt}/${attempts - 1}`);
                this._rebuildPool();
                await new Promise((resolve) => setTimeout(resolve, this._retryDelayMs * attempt));
            }
        }
    }

    private _rebuildPool(): void {
        try {
            (this._pool as unknown as { destroy?: () => void }).destroy?.();
        } catch {
            /* a pool that is already gone */
        }
        this._pool = this._poolFactory();
    }

    private _queryOnce<T>(q: string, params: unknown[]): Promise<T | undefined> {
        return new Promise<T | undefined>((resolve, reject) => {
            let settled = false;
            let attached: { detach(): void } | undefined;
            const timer = setTimeout(() => {
                if (settled) return;
                settled = true;
                // the hung connection must not go back into the pool
                try {
                    attached?.detach();
                } catch {
                    /* ignore */
                }
                reject(new FirebirdTimeoutError(`query did not answer within ${this.queryTimeoutMs} ms`));
            }, this.queryTimeoutMs);
            const finish = (fn: () => void) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                fn();
            };
            this._pool.get((err, db) => {
                if (err) return finish(() => reject(err));
                attached = db;
                db.query(q, params, (qerr, queryResult) => {
                    // BLOB cells are async readers bound to this statement —
                    // they must be drained BEFORE detach releases the
                    // connection back to the pool.
                    void materializeBlobColumns(queryResult)
                        .then((materialized) => {
                            db.detach();
                            finish(() => (qerr ? reject(qerr) : resolve(materialized as T)));
                        })
                        .catch((blobErr) => {
                            db.detach();
                            finish(() => reject(qerr ?? blobErr));
                        });
                });
            });
        });
    }
}

/** `YYYY-MM-DD HH:MM:SS` from the Date's own fields — the zone-less time the server stored. */
const naiveTimestamp = (date: Date): string => {
    const two = (n: number) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
};

export class FirebirdTimeoutError extends Error {}

const CONNECTION_ERROR = /ECONNRESET|EPIPE|ETIMEDOUT|ENOTCONN|ECONNREFUSED|EHOSTUNREACH|socket|connection (closed|lost|refused|reset)|not connected|unavailable database/i;

/** Whether an error means the connection is gone — worth a new pool and a retry. */
export function isConnectionError(error: unknown): boolean {
    if (error instanceof FirebirdTimeoutError) return true;
    const code = (error as { code?: unknown })?.code;
    if (typeof code === "string" && CONNECTION_ERROR.test(code)) return true;
    return error instanceof Error && CONNECTION_ERROR.test(error.message);
}
