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

export interface IHerpClient {
    list(
        bundle: string,
        entity: string,
        opts: { filter?: string },
    ): Promise<{ data: HerpContent[] }>;
    listRaw(
        bundle: string,
        entity: string,
        opts: { filter?: string },
    ): Promise<{ data: HerpContent[] }>;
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
            opts: { filter?: string },
        ): Promise<{ data: IConnectorDocument[] }>;
        listRaw(
            bundle: string,
            entity: string,
            opts: { filter?: string },
        ): Promise<{ data: HerpContent[] }>;
        get(hid: string): Promise<IConnectorDocument>;
        create(bundle: string, entity: string, values: HerpValues): Promise<IConnectorDocument>;
        delete(hid: string): Promise<unknown>;
    };
    rest: IHerpRest;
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
            return c.listRaw(bundle, entity, opts);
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
            // herp-app connector exposes a `.save()` on a fetched content.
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
