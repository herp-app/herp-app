import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { IMailContentClient, IMailRestClient } from "../mails/herpSource.js";
import { contentTypeOf, hidType, toHid } from "herp-types";
import { currentTenant } from "herp-connect";

/**
 * @file An in-memory herp for the specs: content records per tenant with the
 * `fields` filters this app sends ($eq, $ne, $in, $exists), writes that record
 * their author, the unique `mailImapKey` (a second record with the same key is
 * refused with a 409, as the core's unique index does), and asset bytes. Calls
 * resolve their tenant the way herp-connect does — the one named, `null` for
 * the default, else the tenant of the work in progress. The password fields
 * are secrets as in the core: their values go to a secret store, a read shows
 * only `{ $secretStatus: "set" }`, and revealSecret gives the value back.
 */

type Options = { tenant?: string | null };

const DEFAULT = "default";

/** The secret fields of this app. */
const SECRET_FIELDS = ["mailboxPassword", "sendAccountPassword"];

/** Entities that belong to no tenant (`disableTenantScope`): read from any tenant's work. */
const UNSCOPED = [contentTypeOf("email", "sendAccount"), contentTypeOf("system", "tenants")];

function unscoped(hid: string): boolean {
    return UNSCOPED.includes(hidType(hid));
}

function tenantOf(options?: Options): string {
    if (options?.tenant === null) return DEFAULT;
    return options?.tenant || currentTenant() || DEFAULT;
}

function matches(record: IValues, filter: string | undefined): boolean {
    if (!filter) return true;
    const { fields } = JSON.parse(filter) as { fields?: Record<string, { $eq?: unknown; $ne?: unknown; $in?: unknown[]; $exists?: boolean }> };
    return Object.entries(fields ?? {}).every(([key, condition]) => {
        if ("$eq" in condition) return record[key] === condition.$eq;
        if ("$ne" in condition) return record[key] !== condition.$ne;
        // On a list field `$in` matches when any entry is among the values, as in Mongo.
        if ("$in" in condition) {
            const value = record[key];
            return Array.isArray(value) ? value.some((entry) => (condition.$in ?? []).includes(entry)) : (condition.$in ?? []).includes(value);
        }
        if ("$exists" in condition) return (record[key] !== undefined && record[key] !== null) === condition.$exists;
        return true;
    });
}

/** A missing record as herp-connect reports it: an axios error with the core's 404. */
function notFound(id: string): Error {
    return Object.assign(new Error(`404 ${id}`), { response: { status: 404, data: { message: `${id} not found` } } });
}

/** A refusal shaped like herp-connect's: an axios error with the core's 409. */
function conflict(message: string): Error {
    return Object.assign(new Error(message), { response: { status: 409, data: { message } } });
}

export class FakeHerp {

    /** Records by hid, each with its tenant. */
    public readonly records = new Map<string, { tenant: string; values: IValues }>();

    /** Asset bytes by id; one with a `tenant` is readable only there, like the core's tenant-scoped assets. */
    public readonly assets = new Map<string, { filename: string; mimeType: string; data: Buffer; tenant?: string; preview?: { mimeType: string; data: Buffer } }>();

    /** Secret values by `<hid>/<field>`, as the core's secret store keeps them. */
    public readonly secrets = new Map<string, string>();

    /** Every reveal of a secret, as `<hid>/<field>`, in order. */
    public readonly reveals: string[] = [];

    /** Every write, in order. */
    public readonly writes: Array<{ op: "create" | "update" | "delete"; hid: string; tenant: string; values: Record<string, unknown> }> = [];

    private _counter = 0;

    public add(entity: string, values: Record<string, unknown>, tenant = DEFAULT, bundle = "email"): string {
        const hid = toHid(contentTypeOf(bundle, entity), String(++this._counter).padStart(24, "0"));
        this.records.set(hid, { tenant, values: { ...this._keepSecrets(hid, values), _hid: hid } });
        return hid;
    }

    /** The values with every secret moved into the secret store; the record keeps only its status. */
    private _keepSecrets(hid: string, values: Record<string, unknown>): Record<string, unknown> {
        const kept = { ...values };
        for (const field of SECRET_FIELDS) {
            const value = kept[field];
            if (typeof value !== "string") continue;
            this.secrets.set(`${hid}/${field}`, value);
            kept[field] = { $secretStatus: "set" };
        }
        return kept;
    }

    /** The records of an entity in a tenant. */
    public all(entity: string, tenant = DEFAULT, bundle = "email"): IValues[] {
        return [...this.records.entries()]
            .filter(([hid, record]) => hidType(hid) === contentTypeOf(bundle, entity) && record.tenant === tenant)
            .map(([, record]) => record.values);
    }

    private _checkUnique(hid: string | undefined, values: Record<string, unknown>): void {
        const key = values.mailImapKey;
        if (key === undefined) return;
        for (const [other, record] of this.records) {
            if (other !== hid && record.values.mailImapKey === key) throw conflict(`Another record of "email__mail" already has this value for "mailImapKey", which must be unique.`);
        }
    }

    public get(hid: string): IValues | undefined {
        return this.records.get(hid)?.values;
    }

    public readonly content: IMailContentClient = {
        getRaw: async <T extends IValues>(id: string, _query?: RestApiQueryString, options?: Options): Promise<T> => {
            const found = this.records.get(id);
            if (!found || (!unscoped(id) && found.tenant !== tenantOf(options))) throw notFound(id);
            return found.values as T;
        },
        listRaw: async <T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString, options?: Options): Promise<IListResponse<T>> => {
            const type = contentTypeOf(bundle, entity);
            const tenant = UNSCOPED.includes(type) ? undefined : tenantOf(options);
            const data = [...this.records.entries()]
                .filter(([hid, record]) => hidType(hid) === type && (tenant === undefined || record.tenant === tenant) && matches(record.values, params?.filter))
                .map(([, record]) => record.values as T)
                .slice(0, params?.limit ?? 100);
            return { data, length: data.length };
        },
        createRaw: async <T extends IValues>(bundle: string, entity: string, content: Omit<T, "_hid">, options?: Options): Promise<T> => {
            const tenant = tenantOf(options);
            this._checkUnique(undefined, content as Record<string, unknown>);
            const hid = this.add(entity, content as Record<string, unknown>, tenant, bundle);
            this.writes.push({ op: "create", hid, tenant, values: content as Record<string, unknown> });
            return this.get(hid) as T;
        },
        updateRaw: async <T extends IValues>(id: string, content: Partial<T>, options?: Options): Promise<T> => {
            const tenant = tenantOf(options);
            const found = this.records.get(id);
            if (!found || found.tenant !== tenant) throw new Error(`404 ${id}`);
            this._checkUnique(id, content as Record<string, unknown>);
            found.values = { ...found.values, ...this._keepSecrets(id, content as Record<string, unknown>) };
            this.writes.push({ op: "update", hid: id, tenant, values: content as Record<string, unknown> });
            return found.values as T;
        },
        deleteRaw: async <T extends IValues>(id: string, options?: Options): Promise<T> => {
            const tenant = tenantOf(options);
            const found = this.records.get(id);
            if (!found || found.tenant !== tenant) throw new Error(`404 ${id}`);
            this.records.delete(id);
            this.writes.push({ op: "delete", hid: id, tenant, values: {} });
            return found.values as T;
        },
        revealSecret: async (hid: string, path: Array<string>): Promise<string | undefined> => {
            const key = `${hid}/${path.join("/")}`;
            this.reveals.push(key);
            return this.secrets.get(key);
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
