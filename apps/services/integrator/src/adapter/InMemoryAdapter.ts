import type { IService, IServiceInMemory } from "../interfaces/interfaces.js";
import Adapter, { type AdapterCapabilities, type AdapterChangeEvent } from "./Adapter.js";

type Row = Record<string, unknown>;

/**
 * Lightweight, dependency-free adapter for tests.
 *
 * Holds rows per table in a `Map`. Supports the full Adapter surface
 * (read + write + change feed) so the sync engine can be exercised end
 * to end without spinning up a database.
 *
 * Query strings are largely ignored — the adapter doesn't parse SQL.
 * Callers either:
 *  - operate on the whole table (count / pageAll), or
 *  - pass `%id%` / `%value%` / etc. as params (lookup / getById / exists),
 *  - or use the test helpers `seed()` / `rows()` directly.
 */
export default class InMemoryAdapter extends Adapter {
    public readonly capabilities: AdapterCapabilities = {
        read: true,
        write: true,
        changeFeed: true,
    };

    private tables: Map<string, Row[]> = new Map();
    /** column name to use as `id` for `getById` / `exists` / `update` lookups. Defaults to `ID`. */
    public idColumn = "ID";

    private listeners: Map<string, Array<(ev: AdapterChangeEvent) => void>> = new Map();

    /** Optional: pluggable lookup handler for query-string-driven lookups. */
    public lookupImpl: (query: string, params: Record<string, unknown>) => Row[] = () => [];

    constructor(config: IService = { name: "memory", adapter: "inMemory" } as IServiceInMemory) {
        super(config);
    }

    // ── test helpers ─────────────────────────────────────────────────────
    seed(table: string, rows: Row[]): void {
        this.tables.set(table, rows.map((r) => ({ ...r })));
    }

    rows(table: string): Row[] {
        return this.tables.get(table) ?? [];
    }

    emit(table: string, id: string): void {
        const handlers = this.listeners.get(table) ?? [];
        for (const h of handlers) h({ table, id });
    }

    // ── Adapter surface ──────────────────────────────────────────────────
    async count(_countQuery: string): Promise<number> {
        // Best-effort: derive table name from `FROM <name>` if we can.
        const match = /FROM\s+([A-Z0-9_]+)/i.exec(_countQuery);
        const table = match?.[1];
        if (table && this.tables.has(table)) return this.rows(table).length;
        // Fallback: sum of all known tables → only useful when caller seeded one.
        return Array.from(this.tables.values()).reduce((acc, t) => acc + t.length, 0);
    }

    async pageAll(query: string, skip: number, limit: number): Promise<Row[]> {
        const match = /FROM\s+([A-Z0-9_]+)/i.exec(query);
        const table = match?.[1];
        const all = table && this.tables.has(table) ? this.rows(table) : Array.from(this.tables.values())[0] ?? [];
        return all.slice(skip, skip + limit);
    }

    async getById(query: string, id: string | number): Promise<Row | undefined> {
        const match = /FROM\s+([A-Z0-9_]+)/i.exec(query);
        const table = match?.[1];
        const all = table && this.tables.has(table) ? this.rows(table) : Array.from(this.tables.values())[0] ?? [];
        return all.find((r) => String(r[this.idColumn]) === String(id));
    }

    async lookup(query: string, params: Record<string, unknown>): Promise<Row[]> {
        return this.lookupImpl(query, params);
    }

    async exists(existsQuery: string, id: string | number): Promise<boolean> {
        return !!(await this.getById(existsQuery, id));
    }

    async insert(_insertTemplate: string, fieldObject: Row): Promise<void> {
        const match = /INTO\s+([A-Z0-9_]+)/i.exec(_insertTemplate);
        const table = match?.[1] ?? Array.from(this.tables.keys())[0];
        if (!table) throw new Error("InMemoryAdapter.insert: cannot derive target table");
        if (!this.tables.has(table)) this.tables.set(table, []);
        this.tables.get(table)!.push({ ...fieldObject });
    }

    async update(
        updateTemplate: string,
        setExpressions: string[],
        params: unknown[],
        id: string | number,
    ): Promise<void> {
        const match = /UPDATE\s+([A-Z0-9_]+)/i.exec(updateTemplate);
        const table = match?.[1];
        if (!table || !this.tables.has(table)) return;
        const target = this.rows(table).find((r) => String(r[this.idColumn]) === String(id));
        if (!target) return;
        let paramIdx = 0;
        for (const expr of setExpressions) {
            const [col, rhs] = expr.split("=").map((s) => s.trim());
            if (rhs === "?") {
                target[col] = params[paramIdx++];
            } else {
                // SQL fragment — store verbatim, mainly for assertions.
                target[col] = rhs;
            }
        }
    }

    onChange(table: string, cb: (ev: AdapterChangeEvent) => void): () => void {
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
}
