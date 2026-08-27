import type { HerpContent, HerpValues, IHerpClient, IHerpRest } from "./HerpClient.js";

interface StoredEntity {
    bundle: string;
    entity: string;
}

type Filter = { fields?: Record<string, unknown> };

function entityKey(bundle: string, entity: string): string {
    return `${bundle}__${entity}`;
}

function matchesFilter(values: HerpValues, filter: Filter | undefined): boolean {
    if (!filter || !filter.fields) return true;
    for (const [k, v] of Object.entries(filter.fields)) {
        const actual = (values as Record<string, unknown>)[k];
        if (v && typeof v === "object" && !Array.isArray(v)) {
            const op = v as Record<string, unknown>;
            if ("$eq" in op && actual !== op.$eq) return false;
            if ("$in" in op) {
                const arr = op.$in as unknown[];
                if (!arr.includes(actual)) return false;
            }
        } else if (actual !== v) {
            return false;
        }
    }
    return true;
}

/**
 * Pure in-memory implementation of {@link IHerpClient}.
 *
 * Used by tests instead of a real herp instance. Stores documents per
 * `${bundle}__${entity}` and supports `$eq` / `$in` filter operators which are
 * the only ones the integrator currently uses.
 */
export class InMemoryHerpClient implements IHerpClient {
    public readonly store: Map<string, Map<string, HerpContent & StoredEntity>> = new Map();
    private _nextId = 1;

    constructor(seed?: { bundle: string; entity: string; values: HerpValues }[]) {
        if (seed) {
            for (const s of seed) {
                this._insert(s.bundle, s.entity, s.values);
            }
        }
    }

    private _insert(bundle: string, entity: string, values: HerpValues): HerpContent {
        const key = entityKey(bundle, entity);
        if (!this.store.has(key)) this.store.set(key, new Map());
        const collection = this.store.get(key)!;
        const hid = `Content__${bundle}__${entity}.${(this._nextId++).toString(16).padStart(24, "0")}`;
        const doc: HerpContent & StoredEntity = { _hid: hid, values: { ...values }, bundle, entity };
        collection.set(hid, doc);
        return doc;
    }

    async list(bundle: string, entity: string, opts: { filter?: string }): Promise<{ data: HerpContent[] }> {
        const key = entityKey(bundle, entity);
        const filter: Filter | undefined = opts.filter ? JSON.parse(opts.filter) : undefined;
        const docs = Array.from(this.store.get(key)?.values() ?? []).filter((d) =>
            matchesFilter(d.values, filter),
        );
        return { data: docs.map((d) => ({ _hid: d._hid, values: d.values })) };
    }

    async listRaw(
        bundle: string,
        entity: string,
        opts: { filter?: string },
    ): Promise<{ data: HerpContent[] }> {
        return this.list(bundle, entity, opts);
    }

    async get(hid: string): Promise<HerpContent | undefined> {
        for (const collection of this.store.values()) {
            const found = collection.get(hid);
            if (found) return { _hid: found._hid, values: found.values };
        }
        return undefined;
    }

    async create(bundle: string, entity: string, values: HerpValues): Promise<HerpContent> {
        const doc = this._insert(bundle, entity, values);
        return { _hid: doc._hid, values: doc.values };
    }

    async update(hid: string, values: HerpValues): Promise<HerpContent> {
        for (const collection of this.store.values()) {
            const found = collection.get(hid);
            if (found) {
                found.values = { ...found.values, ...values };
                return { _hid: found._hid, values: found.values };
            }
        }
        throw new Error(`update: ${hid} not found`);
    }

    async delete(hid: string): Promise<void> {
        for (const collection of this.store.values()) {
            if (collection.delete(hid)) return;
        }
        throw new Error(`delete: ${hid} not found`);
    }

    /** Every generic REST call made through {@link rest}, for assertions. */
    public readonly restCalls: Array<{
        method: "get" | "post" | "put" | "delete";
        path: string;
        body?: unknown;
    }> = [];

    /** Pluggable response producer for generic REST calls. Default: empty object. */
    public restHandler: (method: string, path: string, body?: unknown) => unknown = () => ({});

    public readonly rest: IHerpRest = {
        get: async <T>(path: string) => {
            this.restCalls.push({ method: "get", path });
            return { data: this.restHandler("get", path) as T };
        },
        post: async <T>(path: string, content: unknown) => {
            this.restCalls.push({ method: "post", path, body: content });
            return { data: this.restHandler("post", path, content) as T };
        },
        put: async <T>(path: string, content: unknown) => {
            this.restCalls.push({ method: "put", path, body: content });
            return { data: this.restHandler("put", path, content) as T };
        },
        delete: async <T>(path: string) => {
            this.restCalls.push({ method: "delete", path });
            return { data: this.restHandler("delete", path) as T };
        },
    };

    /** Test helper: count documents in a collection. */
    size(bundle: string, entity: string): number {
        return this.store.get(entityKey(bundle, entity))?.size ?? 0;
    }

    /** Test helper: pull all docs in a collection. */
    all(bundle: string, entity: string): HerpContent[] {
        return Array.from(this.store.get(entityKey(bundle, entity))?.values() ?? []).map((d) => ({
            _hid: d._hid,
            values: d.values,
        }));
    }
}
