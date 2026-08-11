import type { IServiceCsv } from "../interfaces/interfaces.js";
import Fs from "node:fs/promises";
import Path from "node:path";
import Adapter, { type AdapterCapabilities, type AdapterChangeEvent } from "./Adapter.js";

type Row = Record<string, unknown>;

/**
 * Bidirectional CSV adapter (local) / read-only CSV adapter (remote).
 *
 * Sources: local file (`./data/foo.csv`) or http(s) URL. The adapter is
 * file-per-table: the actual file path used is
 *
 *  - `${location}` if it ends in `.csv`
 *  - `${location}/${table}.csv` otherwise (directory or URL prefix)
 *
 * Capabilities are derived from the location:
 *  - **local** path → `write: true`. The adapter can be used as a herp data
 *    export target — `syncItemToTable` rewrites the file on disk.
 *  - **http(s)** URL → `write: false`. No write semantics exist for plain
 *    HTTP fetch; configuring `fromHerp` against a remote source is rejected
 *    at SyncTable construction time.
 *
 * `lookup` interprets the query as a simple `field=value` predicate
 * (`WHERE COL = %value%` → match on `COL`). This keeps the YAML format
 * consistent with the SQL adapters without us having to parse real SQL.
 *
 * Optional polling (`pollIntervalMs`) re-fetches remote files and emits
 * `onChange` events for every changed row, so CSV exports from a remote
 * server behave like a one-way push feed.
 */
export default class CsvAdapter extends Adapter {
    public readonly capabilities: AdapterCapabilities;

    public idColumn = "ID";
    private tables: Map<string, Row[]> = new Map();
    /** Column order of the source file, retained so writes preserve layout. */
    private headers: Map<string, string[]> = new Map();
    /** Resolved on-disk path per table, only set for local sources. */
    private localPaths: Map<string, string> = new Map();
    private signatures: Map<string, string> = new Map();
    private listeners: Map<string, Array<(ev: AdapterChangeEvent) => void>> = new Map();
    private poll?: NodeJS.Timeout;
    private writeQueue: Promise<void> = Promise.resolve();

    private cfg: IServiceCsv;
    /** Override for tests: provide a fetcher instead of using global fetch / fs. */
    public fetcher?: (location: string) => Promise<string>;
    /** Override for tests: receive serialised CSV text instead of writing to disk. */
    public writer?: (location: string, csv: string) => Promise<void>;

    constructor(config: IServiceCsv) {
        super(config);
        this.cfg = config;
        const remote = isRemote(config.location);
        this.capabilities = {
            read: true,
            write: !remote,
            changeFeed: (config.pollIntervalMs ?? 0) > 0,
        };
    }

    public async init(): Promise<void> {
        if (this.cfg.pollIntervalMs && this.cfg.pollIntervalMs > 0) {
            this.poll = setInterval(() => {
                void this._refreshAll();
            }, this.cfg.pollIntervalMs);
        }
    }

    public async dispose(): Promise<void> {
        if (this.poll) clearInterval(this.poll);
        // Wait for any pending write to settle so we don't leave half-written files.
        await this.writeQueue.catch(() => undefined);
    }

    /** Ensures the table is loaded once. Returns true if rows changed since last load. */
    private async ensureLoaded(table: string): Promise<boolean> {
        if (this.tables.has(table)) return false;
        await this._load(table);
        return true;
    }

    private async _refreshAll(): Promise<void> {
        for (const table of this.tables.keys()) {
            const before = this.signatures.get(table);
            await this._load(table);
            const after = this.signatures.get(table);
            if (before !== after) {
                const rows = this.tables.get(table) ?? [];
                const handlers = this.listeners.get(table) ?? [];
                for (const r of rows) {
                    const id = String(r[this.idColumn]);
                    for (const h of handlers) h({ table, id });
                }
            }
        }
    }

    private resolveLocation(table: string): string {
        const loc = this.cfg.location;
        if (loc.endsWith(".csv")) return loc;
        if (isRemote(loc)) return loc.replace(/\/?$/, "/") + `${table}.csv`;
        return Path.join(loc, `${table}.csv`);
    }

    private async _fetch(location: string): Promise<string> {
        if (this.fetcher) return this.fetcher(location);
        if (isRemote(location)) {
            const res = await fetch(location);
            if (!res.ok) throw new Error(`CSV fetch failed: ${location} → ${res.status}`);
            return res.text();
        }
        return Fs.readFile(location, "utf8");
    }

    /** Public for tests: explicitly preload a table from raw CSV text. */
    public loadFromString(table: string, csv: string): void {
        const { header, rows } = parseCsv(csv, this.cfg.delimiter ?? ",", this.cfg.header !== false);
        this.tables.set(table, rows);
        this.headers.set(table, header);
        this.signatures.set(table, hashSig(csv));
    }

    private async _load(table: string): Promise<void> {
        const location = this.resolveLocation(table);
        let csv: string;
        try {
            csv = await this._fetch(location);
        } catch (e) {
            if (!isRemote(location) && (e as NodeJS.ErrnoException).code === "ENOENT") {
                // Fresh export target: start with an empty table; the columns
                // will be populated on the first insert.
                this.tables.set(table, []);
                this.headers.set(table, []);
                this.localPaths.set(table, location);
                this.signatures.set(table, "");
                return;
            }
            throw e;
        }
        this.loadFromString(table, csv);
        if (!isRemote(location)) this.localPaths.set(table, location);
    }

    public async count(countQuery: string): Promise<number> {
        const table = pickTable(countQuery);
        if (!table) return 0;
        await this.ensureLoaded(table);
        return this.tables.get(table)?.length ?? 0;
    }

    public async pageAll(query: string, skip: number, limit: number): Promise<Row[]> {
        const table = pickTable(query);
        if (!table) return [];
        await this.ensureLoaded(table);
        const all = this.tables.get(table) ?? [];
        return all.slice(skip, skip + limit);
    }

    public async getById(query: string, id: string | number): Promise<Row | undefined> {
        const table = pickTable(query);
        if (!table) return undefined;
        await this.ensureLoaded(table);
        return (this.tables.get(table) ?? []).find(
            (r) => String(r[this.idColumn]) === String(id),
        );
    }

    public async lookup(query: string, params: Record<string, unknown>): Promise<Row[]> {
        const table = pickTable(query);
        if (!table) return [];
        await this.ensureLoaded(table);
        const where = /WHERE\s+(.*)$/i.exec(query)?.[1] ?? "";
        const predicates: Array<{ col: string; value: unknown }> = [];
        for (const clause of where.split(/\s+AND\s+/i)) {
            const m = /([A-Z0-9_]+)\s*=\s*%([a-zA-Z][a-zA-Z0-9_]*)%/.exec(clause);
            if (m) predicates.push({ col: m[1], value: params[m[2]] });
        }
        return (this.tables.get(table) ?? []).filter((r) =>
            predicates.every((p) => String(r[p.col]) === String(p.value)),
        );
    }

    public async exists(existsQuery: string, id: string | number): Promise<boolean> {
        if (!this.capabilities.write) {
            throw new Error(`CsvAdapter "${this.name}" is read-only (remote source)`);
        }
        return !!(await this.getById(existsQuery, id));
    }

    public async insert(insertTemplate: string, fieldObject: Row): Promise<void> {
        if (!this.capabilities.write) {
            throw new Error(`CsvAdapter "${this.name}" is read-only (remote source)`);
        }
        const table = pickTable(insertTemplate, /INTO\s+([A-Z0-9_]+)/i);
        if (!table) throw new Error("CsvAdapter.insert: cannot derive target table");
        await this.ensureLoaded(table);

        const header = this.headers.get(table) ?? [];
        // grow the header with any new columns (preserves order: existing first, then new ones).
        for (const k of Object.keys(fieldObject)) {
            if (!header.includes(k)) header.push(k);
        }
        this.headers.set(table, header);

        const rows = this.tables.get(table) ?? [];
        rows.push({ ...fieldObject });
        this.tables.set(table, rows);
        await this._persist(table);
    }

    public async update(
        updateTemplate: string,
        setExpressions: string[],
        params: unknown[],
        id: string | number,
    ): Promise<void> {
        if (!this.capabilities.write) {
            throw new Error(`CsvAdapter "${this.name}" is read-only (remote source)`);
        }
        const table = pickTable(updateTemplate, /UPDATE\s+([A-Z0-9_]+)/i);
        if (!table) throw new Error("CsvAdapter.update: cannot derive target table");
        await this.ensureLoaded(table);

        const rows = this.tables.get(table) ?? [];
        const target = rows.find((r) => String(r[this.idColumn]) === String(id));
        if (!target) return;

        let paramIdx = 0;
        for (const expr of setExpressions) {
            const eq = expr.indexOf("=");
            if (eq < 0) continue;
            const col = expr.slice(0, eq).trim();
            const rhs = expr.slice(eq + 1).trim();
            if (rhs === "?") {
                target[col] = params[paramIdx++];
            } else {
                // SQL fragments make no sense for CSV — store the literal so the
                // user sees the broken value rather than silently losing it.
                target[col] = rhs;
            }
            const header = this.headers.get(table) ?? [];
            if (!header.includes(col)) {
                header.push(col);
                this.headers.set(table, header);
            }
        }
        await this._persist(table);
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
     * Public for tests: trigger a write of the current in-memory state.
     */
    public async flush(table: string): Promise<void> {
        await this._persist(table);
    }

    private _persist(table: string): Promise<void> {
        // Serialise writes per adapter so concurrent mutations don't race.
        const next = this.writeQueue.then(() => this._persistNow(table));
        this.writeQueue = next.catch(() => undefined);
        return next;
    }

    private async _persistNow(table: string): Promise<void> {
        const location = this.localPaths.get(table) ?? this.resolveLocation(table);
        if (isRemote(location)) return;

        const header = this.headers.get(table) ?? [];
        const rows = this.tables.get(table) ?? [];
        const csv = serializeCsv(header, rows, this.cfg.delimiter ?? ",", this.cfg.header !== false);
        this.signatures.set(table, hashSig(csv));

        if (this.writer) {
            await this.writer(location, csv);
            return;
        }
        const tmp = `${location}.tmp-${process.pid}-${Date.now()}`;
        await Fs.mkdir(Path.dirname(location), { recursive: true }).catch(() => undefined);
        await Fs.writeFile(tmp, csv, "utf8");
        await Fs.rename(tmp, location);
    }
}

function isRemote(loc: string): boolean {
    return loc.startsWith("http://") || loc.startsWith("https://");
}

function pickTable(query: string, re: RegExp = /FROM\s+([A-Z0-9_]+)/i): string | undefined {
    return re.exec(query)?.[1];
}

function hashSig(s: string): string {
    let h = 0;
    for (let i = 0; i < s.length; i++) {
        h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    }
    return String(h);
}

export interface ParsedCsv {
    header: string[];
    rows: Row[];
}

export function parseCsv(input: string, delimiter = ",", hasHeader = true): ParsedCsv {
    const rows: string[][] = [];
    let cur: string[] = [];
    let field = "";
    let inQuotes = false;
    for (let i = 0; i < input.length; i++) {
        const c = input[i];
        if (inQuotes) {
            if (c === '"' && input[i + 1] === '"') {
                field += '"';
                i++;
            } else if (c === '"') {
                inQuotes = false;
            } else {
                field += c;
            }
        } else {
            if (c === '"') inQuotes = true;
            else if (c === delimiter) {
                cur.push(field);
                field = "";
            } else if (c === "\n" || c === "\r") {
                if (c === "\r" && input[i + 1] === "\n") i++;
                cur.push(field);
                field = "";
                if (cur.length > 1 || cur[0] !== "") rows.push(cur);
                cur = [];
            } else field += c;
        }
    }
    if (field.length > 0 || cur.length > 0) {
        cur.push(field);
        rows.push(cur);
    }
    if (rows.length === 0) return { header: [], rows: [] };

    const header = hasHeader ? rows.shift()! : rows[0].map((_v, i) => `col${i}`);
    return {
        header,
        rows: rows.map((cols) => {
            const obj: Row = {};
            header.forEach((h, i) => {
                const raw = cols[i] ?? "";
                obj[h] = coerce(raw);
            });
            return obj;
        }),
    };
}

export function serializeCsv(
    header: string[],
    rows: Row[],
    delimiter = ",",
    includeHeader = true,
): string {
    const cols = header.length > 0 ? header : Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
    const out: string[] = [];
    if (includeHeader) out.push(cols.map((c) => escapeField(c, delimiter)).join(delimiter));
    for (const row of rows) {
        out.push(cols.map((c) => escapeField(formatValue(row[c]), delimiter)).join(delimiter));
    }
    return out.join("\n") + (out.length > 0 ? "\n" : "");
}

function escapeField(value: string, delimiter: string): string {
    if (value.includes(delimiter) || value.includes('"') || value.includes("\n") || value.includes("\r")) {
        return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
}

function formatValue(v: unknown): string {
    if (v === undefined || v === null) return "";
    if (v instanceof Date) return v.toISOString();
    return String(v);
}

function coerce(raw: string): unknown {
    if (raw === "") return "";
    if (raw === "null") return null;
    if (raw === "true") return true;
    if (raw === "false") return false;
    if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
    return raw;
}
