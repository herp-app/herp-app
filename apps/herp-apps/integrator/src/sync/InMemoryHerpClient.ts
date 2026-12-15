import { contentTypeOf, toHid } from "herp-types";
import type { HerpContent, HerpValues, IHerpClient, IHerpListOptions, IHerpRest, IHerpWriteOptions } from "./HerpClient.js";

/**
 * @file A herp client that keeps its documents in memory. Specs use it in place of a real herp
 * instance. It takes the write options (start no workflow) and ignores them, so specs can spy on them.
 */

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
        const hid = toHid(contentTypeOf(bundle, entity), (this._nextId++).toString(16).padStart(24, "0"));
        const doc: HerpContent & StoredEntity = { _hid: hid, values: { ...values }, bundle, entity };
        collection.set(hid, doc);
        return doc;
    }

    async list(bundle: string, entity: string, opts: IHerpListOptions): Promise<{ data: HerpContent[] }> {
        return this._query(bundle, entity, opts);
    }

    /**
     * Raw list. Deliberately NOT routed through `this.list`: tests simulate the
     * real connector by overriding `list` with POPULATED documents, and the raw
     * list must stay raw in that case (the engine's key lookups, bulk prefetch
     * and hash baselines all read the raw representation).
     */
    async listRaw(
        bundle: string,
        entity: string,
        opts: IHerpListOptions,
    ): Promise<{ data: HerpContent[] }> {
        return this._query(bundle, entity, opts);
    }

    private async _query(bundle: string, entity: string, opts: IHerpListOptions): Promise<{ data: HerpContent[] }> {
        const key = entityKey(bundle, entity);
        const filter: Filter | undefined = opts.filter ? JSON.parse(opts.filter) : undefined;
        // Mirror the api's list default: soft-deleted documents are hidden
        // unless the caller's filter names `deleted` itself (then the caller's
        // condition wins). Engine code that must find soft-deleted records
        // (key lookups) relies on exactly this contract.
        const callerMentionsDeleted = filter?.fields !== undefined && "deleted" in filter.fields;
        let docs = Array.from(this.store.get(key)?.values() ?? []).filter(
            (d) => matchesFilter(d.values, filter) && (callerMentionsDeleted || d.values.deleted !== true),
        );
        // sort/skip/limit mirror the api's paging contract so hooks that walk
        // collections page by page are testable against this client.
        if (opts.sort) {
            const parsed = JSON.parse(opts.sort) as Record<string, 1 | -1>;
            const [field, direction] = Object.entries(parsed)[0] ?? [];
            if (field) {
                docs = [...docs].sort((a, b) => {
                    const av = a.values[field];
                    const bv = b.values[field];
                    const cmp =
                        typeof av === "number" && typeof bv === "number"
                            ? av - bv
                            : String(av ?? "").localeCompare(String(bv ?? ""));
                    return direction === -1 ? -cmp : cmp;
                });
            }
        }
        const skip = opts.skip ?? 0;
        const end = opts.limit !== undefined ? skip + opts.limit : undefined;
        docs = docs.slice(skip, end);
        return { data: docs.map((d) => ({ _hid: d._hid, values: d.values })) };
    }

    async get(hid: string): Promise<HerpContent | undefined> {
        for (const collection of this.store.values()) {
            const found = collection.get(hid);
            if (found) return { _hid: found._hid, values: found.values };
        }
        return undefined;
    }

    // The write options (start no workflow) change nothing in memory; specs spy on them.
    async create(bundle: string, entity: string, values: HerpValues, _options?: IHerpWriteOptions): Promise<HerpContent> {
        const doc = this._insert(bundle, entity, values);
        return { _hid: doc._hid, values: doc.values };
    }

    async update(hid: string, values: HerpValues, _options?: IHerpWriteOptions): Promise<HerpContent> {
        for (const collection of this.store.values()) {
            const found = collection.get(hid);
            if (found) {
                found.values = { ...found.values, ...values };
                return { _hid: found._hid, values: found.values };
            }
        }
        throw new Error(`update: ${hid} not found`);
    }

    async delete(hid: string, _options?: IHerpWriteOptions): Promise<void> {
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
