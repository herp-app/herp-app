import type { RestApiQueryString } from "herp-types";

export type HerpValues = Record<string, unknown>;

export interface HerpContent {
    _hid: string;
    values: HerpValues;
}

/** Response envelope of the underlying axios-based rest api. */
export interface IHerpRestResponse<T> {
    data: T;
}

/**
 * Generic signed REST access, mirroring the public surface of
 * `packages/herp-connect` HerpRestApi. Lets callers hit endpoints the content
 * wrapper doesn't cover (e.g. `POST /api/vocabularies/:v/terms`) while every
 * request stays signed by the app's api key.
 */
export interface IHerpRest {
    get<T>(path: string, params?: RestApiQueryString): Promise<IHerpRestResponse<T>>;
    post<T>(path: string, content: unknown): Promise<IHerpRestResponse<T>>;
    put<T>(path: string, content: unknown): Promise<IHerpRestResponse<T>>;
    delete<T>(path: string): Promise<IHerpRestResponse<T>>;
}

/**
 * List options: the generic herp filter plus the REST paging/sorting
 * parameters (`sort` is the JSON string the api expects, e.g.
 * `{"averpId":1}`). Paging enables run-start hooks to walk large
 * collections page by page instead of relying on one unbounded list call.
 */
export interface IHerpListOptions {
    filter?: string;
    limit?: number;
    skip?: number;
    sort?: string;
}

export interface IHerpClient {
    list(bundle: string, entity: string, opts: IHerpListOptions): Promise<{ data: HerpContent[] }>;
    listRaw(bundle: string, entity: string, opts: IHerpListOptions): Promise<{ data: HerpContent[] }>;
    get(hid: string): Promise<HerpContent | undefined>;
    create(bundle: string, entity: string, values: HerpValues): Promise<HerpContent>;
    update(hid: string, values: HerpValues): Promise<HerpContent>;
    delete(hid: string): Promise<void>;
    /** Signed generic REST access for anything outside the content endpoints. */
    readonly rest: IHerpRest;
}

/** A fetched content document as the herp-app connector hands it out. */
interface IConnectorDocument extends HerpContent {
    save(): Promise<void>;
}

/** The slice of the herp-app connector this client actually uses. */
export interface IHerpConnectorLike {
    content: {
        list(
            bundle: string,
            entity: string,
            opts: IHerpListOptions,
        ): Promise<{ data: IConnectorDocument[] }>;
        /**
         * IMPORTANT: the connector's raw list returns FLAT documents —
         * `{_hid, field1, field2, ...}` straight from the api — NOT the
         * `{_hid, values}` envelope this module's {@link HerpContent} uses.
         * {@link createHerpClientFromApp} re-shapes them.
         */
        listRaw(
            bundle: string,
            entity: string,
            opts: IHerpListOptions,
        ): Promise<{ data: Array<Record<string, unknown>> }>;
        get(hid: string): Promise<IConnectorDocument>;
        create(bundle: string, entity: string, values: HerpValues): Promise<IConnectorDocument>;
        /**
         * One PUT that answers with the STORED document (flat, like listRaw) —
         * the write path the engine prefers: no read before, no re-fetch after.
         * Optional for older connectors; the client falls back to get + save.
         */
        updateRaw?(hid: string, values: HerpValues): Promise<Record<string, unknown>>;
        delete(hid: string): Promise<unknown>;
    };
    rest: IHerpRest;
}

/**
 * Re-shape one FLAT raw api document (`{_hid, ...fields}`) into the
 * `{_hid, values}` envelope the sync engine works with. Without this, every
 * `.values` read against the live api silently yielded `undefined` (the
 * in-memory test client always used the envelope shape): existing-document
 * merges degraded to blind overwrites, hooks saw no existing values and hash
 * baselines were recorded from the local merge instead of the raw re-fetch.
 */
export function toHerpContent(raw: Record<string, unknown>): HerpContent {
    const { _hid, ...values } = raw;
    return { _hid: String(_hid), values };
}

/**
 * Wraps the herp-app connector behind a stable, mock-able interface.
 * The real `app.connector.*` calls are kept in one place so tests
 * never need to know about them.
 */
export function createHerpClientFromApp(app: { connector?: unknown }): IHerpClient {
    const connector = app?.connector as IHerpConnectorLike | undefined;
    const c = connector?.content;
    if (!connector || !c) {
        throw new Error("HerpClient: app.connector.content is not available");
    }

    return {
        async list(bundle, entity, opts) {
            return c.list(bundle, entity, opts);
        },
        async listRaw(bundle, entity, opts) {
            const result = await c.listRaw(bundle, entity, opts);
            return { data: result.data.map(toHerpContent) };
        },
        async get(hid) {
            try {
                return await c.get(hid);
            } catch {
                return undefined;
            }
        },
        async create(bundle, entity, values) {
            return c.create(bundle, entity, values);
        },
        async update(hid, values) {
            // Preferred: a single PUT whose response is the stored document
            // (server-computed fields included) — the caller uses it as the
            // hash baseline, so no read before and no re-fetch after.
            if (typeof c.updateRaw === "function") {
                const raw = await c.updateRaw(hid, values);
                return raw && typeof raw === "object" && "_hid" in raw ? toHerpContent(raw) : { _hid: hid, values };
            }
            // Older connector: `.save()` on a fetched content (get + put).
            const existing = await c.get(hid);
            if (!existing) throw new Error(`update: ${hid} not found`);
            existing.values = { ...existing.values, ...values };
            await existing.save();
            return existing;
        },
        async delete(hid) {
            await c.delete(hid);
        },
        rest: connector.rest,
    };
}
