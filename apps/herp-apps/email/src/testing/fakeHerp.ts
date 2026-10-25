import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { IMailContentClient, IMailRestClient } from "../mails/herpSource.js";
import { currentTenant } from "herp-connect";

/**
 * @file An in-memory herp for the specs: content records per tenant with the
 * `fields` filters this app sends ($eq, $ne), writes that record their author,
 * and asset bytes. Calls resolve their tenant the way herp-connect does — the
 * one named, `null` for the default, else the tenant of the work in progress.
 */

type Options = { tenant?: string | null };

const DEFAULT = "default";

function tenantOf(options?: Options): string {
    if (options?.tenant === null) return DEFAULT;
    return options?.tenant || currentTenant() || DEFAULT;
}

function matches(record: IValues, filter: string | undefined): boolean {
    if (!filter) return true;
    const { fields } = JSON.parse(filter) as { fields?: Record<string, { $eq?: unknown; $ne?: unknown }> };
    return Object.entries(fields ?? {}).every(([key, condition]) => {
        if ("$eq" in condition) return record[key] === condition.$eq;
        if ("$ne" in condition) return record[key] !== condition.$ne;
        return true;
    });
}

export class FakeHerp {

    /** Records by hid, each with its tenant. */
    public readonly records = new Map<string, { tenant: string; values: IValues }>();

    /** Asset bytes by id; one with a `tenant` is readable only there, like the core's tenant-scoped assets. */
    public readonly assets = new Map<string, { filename: string; mimeType: string; data: Buffer; tenant?: string; preview?: { mimeType: string; data: Buffer } }>();

    /** Every write, in order. */
    public readonly writes: Array<{ op: "create" | "update"; hid: string; tenant: string; values: Record<string, unknown> }> = [];

    private _counter = 0;

    public add(entity: string, values: Record<string, unknown>, tenant = DEFAULT): string {
        const hid = `Content__email__${entity}.${String(++this._counter).padStart(24, "0")}`;
        this.records.set(hid, { tenant, values: { ...values, _hid: hid } });
        return hid;
    }

    public get(hid: string): IValues | undefined {
        return this.records.get(hid)?.values;
    }

    public readonly content: IMailContentClient = {
        getRaw: async <T extends IValues>(id: string, _query?: RestApiQueryString, options?: Options): Promise<T> => {
            const found = this.records.get(id);
            if (!found || found.tenant !== tenantOf(options)) throw new Error(`404 ${id}`);
            return found.values as T;
        },
        listRaw: async <T extends IValues>(_bundle: string, entity: string, params?: RestApiQueryString, options?: Options): Promise<IListResponse<T>> => {
            const tenant = tenantOf(options);
            const data = [...this.records.entries()]
                .filter(([hid, record]) => hid.startsWith(`Content__email__${entity}.`) && record.tenant === tenant && matches(record.values, params?.filter))
                .map(([, record]) => record.values as T)
                .slice(0, params?.limit ?? 100);
            return { data, length: data.length };
        },
        createRaw: async <T extends IValues>(_bundle: string, entity: string, content: Omit<T, "_hid">, options?: Options): Promise<T> => {
            const tenant = tenantOf(options);
            const hid = this.add(entity, content as Record<string, unknown>, tenant);
            this.writes.push({ op: "create", hid, tenant, values: content as Record<string, unknown> });
            return this.get(hid) as T;
        },
        updateRaw: async <T extends IValues>(id: string, content: Partial<T>, options?: Options): Promise<T> => {
            const tenant = tenantOf(options);
            const found = this.records.get(id);
            if (!found || found.tenant !== tenant) throw new Error(`404 ${id}`);
            found.values = { ...found.values, ...(content as Record<string, unknown>) };
            this.writes.push({ op: "update", hid: id, tenant, values: content as Record<string, unknown> });
            return found.values as T;
        },
    };

    public readonly rest: IMailRestClient = {
        get: async <T>(path: string): Promise<{ data: T }> => {
            const asset = this.assets.get(path.replace(/^\/assets\//, ""));
            if (!asset) throw new Error(`404 ${path}`);
            return { data: { _hid: path, filename: asset.filename, blob: { mimeType: asset.mimeType } } as T };
        },
        getBinary: async (path: string, options?: Options): Promise<{ data: Buffer; contentType?: string }> => {
            const [, id, variant] = /^\/assets\/([^/]+)\/(blob|preview)$/.exec(path) ?? [];
            const asset = id ? this.assets.get(id) : undefined;
            if (!asset || (asset.tenant !== undefined && asset.tenant !== tenantOf(options))) throw new Error(`500 ${path}`);
            const bytes = variant === "preview" ? asset.preview ?? { mimeType: asset.mimeType, data: asset.data } : { mimeType: asset.mimeType, data: asset.data };
            return { data: bytes.data, contentType: bytes.mimeType };
        },
    };
}
