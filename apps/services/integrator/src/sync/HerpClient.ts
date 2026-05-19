export type HerpValues = Record<string, unknown>;

export interface HerpContent {
    _hid: string;
    values: HerpValues;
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
}

/**
 * Wraps the herp-service connector behind a stable, mock-able interface.
 * The real `service.connector.content.*` calls are kept in one place so tests
 * never need to know about them.
 */
export function createHerpClientFromService(service: any): IHerpClient {
    const c = service?.connector?.content;
    if (!c) {
        throw new Error("HerpClient: service.connector.content is not available");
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
            // herp-service connector exposes a `.save()` on a fetched content.
            const existing = await c.get(hid);
            if (!existing) throw new Error(`update: ${hid} not found`);
            existing.values = { ...existing.values, ...values };
            await existing.save();
            return existing;
        },
    };
}
