import { currentTenant } from "herp-connect";
import { FIELD_TYPE_ROOT, hidType, isHidOfType, typeFamilyOf, typeMemberOf } from "herp-types";
import type { IListResponse, IValues, RestApiQueryString } from "herp-types";

/**
 * @file The endpoints the gateway serves: `endpoint` records, read with the app's key in the
 * request's tenant and then in the default tenant, cached briefly per tenant. A record's kind is a
 * block whose one choice names the kind (data or action) and carries only that kind's settings. A
 * data endpoint stores its target bundle and entity as hids; the registry reads their names once
 * per target pair through one populated read of a record, which also gives the field types of the
 * target entity for the api docs. A record the gateway cannot serve (a bad or taken path, no single
 * kind, a data endpoint without a readable target or operation, an action without a workflow) is
 * left out with a warning, and so is a data endpoint whose fixed filter cannot be read.
 */

/** What a data endpoint lets a caller do with the records of its entity. */
export type DataOperation = "list" | "get" | "create" | "update";

const DATA_OPERATIONS: ReadonlyArray<DataOperation> = ["list", "get", "create", "update"];

export interface IEndpointSort {
    field: string;
    direction: "asc" | "desc";
}

export interface IDataEndpointMode {
    kind: "data";
    bundle: string;
    entity: string;
    /** The type of each field of the target entity by its name (`string`, `reference`, ...). */
    fieldTypes?: Readonly<Record<string, string>>;
    operations: DataOperation[];
    /** The fields an answer holds besides `_hid`; empty means every field. */
    outputFields: string[];
    /** The fields a body may set. */
    inputFields: string[];
    filterFields: string[];
    /**
     * The fixed filter's conditions (the `fields` of a herp filter): a list adds them to the
     * caller's, a get or update reaches only a matching record, a create sets their `$eq` values.
     */
    filter?: Record<string, unknown>;
    resultLimit: number;
    sort?: IEndpointSort;
}

export interface IActionEndpointMode {
    kind: "action";
    workflow: string;
    trigger?: string;
    /** The body keys passed to the workflow; empty passes the whole body. */
    inputFields: string[];
}

/** One route of the api, as the gateway serves it. */
export interface IEndpoint {
    _hid: string;
    path: string;
    label: string;
    description?: string;
    allowedRoles: string[];
    allowedUsers: string[];
    mode: IDataEndpointMode | IActionEndpointMode;
}

/** An `endpoint` record as an administrator authored it. */
export interface IEndpointRecord extends IValues {
    _hid: string;
    path?: unknown;
    label?: unknown;
    description?: unknown;
    kind?: { _hid?: string; data?: Record<string, unknown>; action?: Record<string, unknown> } & Record<string, unknown>;
    targetBundle?: unknown;
    targetEntity?: unknown;
    allowedRoles?: unknown;
    allowedUsers?: unknown;
    enabled?: unknown;
}

/** The names of a data endpoint's target and the field types of its entity. */
export interface ITargetNames {
    bundle: string;
    entity: string;
    fields?: Record<string, string>;
}

/** The slice of herp-connect's content api the registry needs (mockable in specs). */
export interface IEndpointSource {
    listRaw<T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString, options?: { tenant?: string | null }): Promise<IListResponse<T>>;
    getRaw<T extends IValues>(id: string, params?: RestApiQueryString, options?: { tenant?: string | null }): Promise<T>;
}

export interface IEndpointRegistry {
    /** The enabled endpoints of the current tenant, then those of the default tenant whose path is still free. */
    loadEnabled(): Promise<IEndpoint[]>;
}

const DEFAULT_RESULT_LIMIT = 50;
/** The most records one list answer holds, whatever an endpoint says. */
export const MAX_RESULT_LIMIT = 500;

/** Paths the gateway answers itself; no endpoint may take them. */
const RESERVED_PATHS: ReadonlyArray<string> = ["openapi", "docs"];
const ENDPOINT_PATH = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

/** Whether `value` can be an endpoint's path: one lowercase segment, not one the gateway keeps. */
export function isEndpointPath(value: unknown): value is string {
    return typeof value === "string" && ENDPOINT_PATH.test(value) && !RESERVED_PATHS.includes(value);
}

/** Bundle and entity names as the core makes them; another value cannot name a content path. */
const MACHINE_NAME = /^[\w-]+$/;

export function isMachineName(value: unknown): value is string {
    return typeof value === "string" && MACHINE_NAME.test(value);
}

/** The non-empty strings of a list value; anything else is dropped. */
function stringsOf(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "").map((entry) => entry.trim()) : [];
}

function sortOf(value: unknown): IEndpointSort | undefined {
    const sort = value as { field?: unknown; direction?: unknown } | undefined;
    const field = typeof sort?.field === "string" ? sort.field.trim() : "";
    return field ? { field, direction: sort?.direction === "asc" ? "asc" : "desc" } : undefined;
}

/** The conditions of a stored filter field (a JSON string), none for an empty one, or `invalid`. */
function fixedFilterOf(value: unknown): Record<string, unknown> | undefined | "invalid" {
    if (value === undefined || value === null || value === "") return undefined;
    let parsed: unknown;
    try {
        parsed = typeof value === "string" ? JSON.parse(value) : value;
    } catch {
        return "invalid";
    }
    const fields = (parsed as { fields?: unknown } | null)?.fields;
    if (fields === undefined) return undefined;
    if (!fields || typeof fields !== "object" || Array.isArray(fields)) return "invalid";
    return Object.keys(fields).length > 0 ? fields as Record<string, unknown> : undefined;
}

function limitOf(value: unknown): number {
    return typeof value === "number" && Number.isInteger(value) && value > 0 ? Math.min(value, MAX_RESULT_LIMIT) : DEFAULT_RESULT_LIMIT;
}

/** The block's one choice, or undefined when the record holds no single known kind. */
function kindOf(record: IEndpointRecord): "data" | "action" | undefined {
    const block = record.kind;
    if (!block || typeof block !== "object") return undefined;
    const choices = Object.keys(block).filter((key) => !key.startsWith("_"));
    return choices.length === 1 && (choices[0] === "data" || choices[0] === "action") ? choices[0] : undefined;
}

/**
 * The endpoint a record describes, or why the gateway cannot serve it. `names` are the target names
 * of a data endpoint, undefined when the registry could not read them.
 */
export function toEndpoint(record: IEndpointRecord, names: ITargetNames | undefined): IEndpoint | { refused: string } {
    if (!isEndpointPath(record.path)) {
        return { refused: `its path "${String(record.path)}" is not one lowercase segment of letters, digits and hyphens (or it is openapi or docs)` };
    }
    const kind = kindOf(record);
    if (kind === undefined) {
        return { refused: "it has no single kind (data or action)" };
    }
    const base = {
        _hid: record._hid,
        path: record.path,
        label: typeof record.label === "string" && record.label.trim() ? record.label.trim() : record.path,
        ...(typeof record.description === "string" && record.description.trim() ? { description: record.description.trim() } : {}),
        allowedRoles: stringsOf(record.allowedRoles),
        allowedUsers: stringsOf(record.allowedUsers),
    };
    if (kind === "action") {
        const settings = record.kind?.action ?? {};
        if (!isHidOfType(settings.workflow, "Workflow")) {
            return { refused: "its action names no workflow" };
        }
        const trigger = typeof settings.trigger === "string" && settings.trigger.trim() ? settings.trigger.trim() : undefined;
        return { ...base, mode: { kind: "action", workflow: settings.workflow, ...(trigger ? { trigger } : {}), inputFields: stringsOf(settings.inputFields) } };
    }
    if (names === undefined) {
        return { refused: "its target bundle or entity cannot be read (missing, deleted, or the app lacks Bundle and Entity read)" };
    }
    const settings = record.kind?.data ?? {};
    const operations = DATA_OPERATIONS.filter((operation) => stringsOf(settings.operations).includes(operation));
    if (operations.length === 0) {
        return { refused: "its data endpoint allows no operation" };
    }
    const filter = fixedFilterOf(settings.filter);
    if (filter === "invalid") {
        return { refused: "its fixed filter is no valid filter" };
    }
    const sort = sortOf(settings.sort);
    return {
        ...base,
        mode: {
            kind: "data",
            bundle: names.bundle,
            entity: names.entity,
            ...(names.fields ? { fieldTypes: names.fields } : {}),
            operations,
            outputFields: stringsOf(settings.outputFields),
            inputFields: stringsOf(settings.inputFields),
            filterFields: stringsOf(settings.filterFields),
            ...(filter ? { filter } : {}),
            resultLimit: limitOf(settings.resultLimit),
            ...(sort ? { sort } : {}),
        },
    };
}

/** A field's hid names its type: `Field__reference.<hex>` is a reference. None for another hid. */
function fieldTypeOfHid(hid: string): string | undefined {
    const type = hidType(hid);
    return typeFamilyOf(type) === FIELD_TYPE_ROOT ? typeMemberOf(type) : undefined;
}

/** The type of each field of a populated Entity record by the field's name. */
function fieldTypesOf(entity: Record<string, unknown>): Record<string, string> | undefined {
    const fields = entity.fields;
    if (!fields || typeof fields !== "object" || Array.isArray(fields)) return undefined;
    const types: Record<string, string> = {};
    for (const [name, field] of Object.entries(fields as Record<string, unknown>)) {
        const definition = field && typeof field === "object" ? (field as Record<string, unknown>).fieldType : undefined;
        const type = typeof field === "string" ? fieldTypeOfHid(field) : typeof definition === "string" ? definition : undefined;
        if (type) types[name] = type;
    }
    return types;
}

/** The name of a populated Bundle or Entity record; none for a bare hid, another type or a deleted record. */
function nameOf(target: unknown, type: "Bundle" | "Entity"): string | undefined {
    if (!target || typeof target !== "object") return undefined;
    const record = target as Record<string, unknown>;
    if (!isHidOfType(record._hid, type) || record.deleted === true) return undefined;
    return isMachineName(record.name) ? record.name : undefined;
}

const POPULATED_TARGETS: RestApiQueryString = { populate: ["targetBundle", "targetEntity"] };

/** The target names of the record `hid`, read with both targets populated; its entity must be one of its bundle's. */
async function readTargetNames(source: IEndpointSource, hid: string, options?: { tenant: null }): Promise<ITargetNames | undefined> {
    const record = await source.getRaw<IEndpointRecord>(hid, POPULATED_TARGETS, options);
    const bundle = nameOf(record.targetBundle, "Bundle");
    const entity = nameOf(record.targetEntity, "Entity");
    if (!bundle || !entity) return undefined;
    if ((record.targetEntity as Record<string, unknown>).bundle !== (record.targetBundle as Record<string, unknown>)._hid) return undefined;
    const fields = fieldTypesOf(record.targetEntity as Record<string, unknown>);
    return { bundle, entity, ...(fields ? { fields } : {}) };
}

const BUNDLE = "gateway";
const ENTITY = "endpoint";

const ENABLED_ENDPOINTS: RestApiQueryString = {
    filter: JSON.stringify({ _hid: "", fields: { enabled: { $eq: true }, deleted: { $ne: true } } }),
    limit: 500,
};

/** The records as endpoints, reading each target pair once; unusable ones are left out with a warning. */
async function toEndpoints(source: IEndpointSource, records: IEndpointRecord[], options?: { tenant: null }): Promise<IEndpoint[]> {
    const reads = new Map<string, Promise<ITargetNames | undefined>>();
    const endpoints = await Promise.all(records.map(async (record) => {
        let names: ITargetNames | undefined;
        if (record.kind?.data !== undefined && typeof record.targetBundle === "string" && typeof record.targetEntity === "string") {
            const pair = `${record.targetBundle} ${record.targetEntity}`;
            const read = reads.get(pair) ?? readTargetNames(source, record._hid, options).catch(() => undefined);
            reads.set(pair, read);
            names = await read;
        }
        const endpoint = toEndpoint(record, names);
        if ("refused" in endpoint) {
            console.warn(`endpoint "${String(record.path)}" (${record._hid}): ${endpoint.refused} — skipped`);
            return undefined;
        }
        return endpoint;
    }));
    return endpoints.filter((endpoint): endpoint is IEndpoint => endpoint !== undefined);
}

/** The endpoints in order, each path once: a later endpoint on a taken path is left out with a warning. */
function withUniquePaths(endpoints: IEndpoint[]): IEndpoint[] {
    const taken = new Set<string>();
    return endpoints.filter((endpoint) => {
        if (taken.has(endpoint.path)) {
            console.warn(`endpoint "${endpoint.path}" (${endpoint._hid}): another endpoint already has this path — skipped`);
            return false;
        }
        taken.add(endpoint.path);
        return true;
    });
}

// Endpoint definitions change rarely but are read on every request; a short cache keeps the
// per-request overhead at one content call every few seconds.
const CACHE_TTL_MS = 15_000;
// The tenant is the client's to name, so the number of cache keys is too.
const MAX_CACHED_TENANTS = 64;

/** A registry reading through `source`, the app's own connector. */
export function createEndpointRegistry(source: IEndpointSource, now: () => number = Date.now): IEndpointRegistry {
    const cache = new Map<string, { endpoints: IEndpoint[]; loadedAt: number }>();

    const read = async (options?: { tenant: null }) =>
        toEndpoints(source, (await source.listRaw<IEndpointRecord>(BUNDLE, ENTITY, ENABLED_ENDPOINTS, options)).data, options);

    const remember = (key: string, endpoints: IEndpoint[]) => {
        const loadedAt = now();
        for (const [cachedKey, entry] of cache) {
            if (loadedAt - entry.loadedAt >= CACHE_TTL_MS) cache.delete(cachedKey);
        }
        if (cache.size >= MAX_CACHED_TENANTS) cache.clear();
        cache.set(key, { endpoints, loadedAt });
    };

    return {
        async loadEnabled() {
            const tenant = currentTenant();
            const key = tenant ?? "";
            const cached = cache.get(key);
            if (cached && now() - cached.loadedAt < CACHE_TTL_MS) {
                return cached.endpoints;
            }
            const endpoints = withUniquePaths((await Promise.all(tenant ? [read(), read({ tenant: null })] : [read()])).flat());
            remember(key, endpoints);
            return endpoints;
        },
    };
}
