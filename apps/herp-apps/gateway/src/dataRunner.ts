import { contentTypeOf, hidHex, isHidOfType } from "herp-types";
import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { IDataEndpointMode } from "./endpointRegistry.js";
import { GatewayError } from "./gatewayError.js";

/**
 * @file The data endpoints: list, get, create and update on the records of one entity, through the
 * connector of the calling user, so the instance decides with that user's rights. A list filters
 * exactly on the endpoint's filter fields (one query parameter each), pages with `limit` (at most
 * the endpoint's result limit) and `offset`, and keeps the endpoint's order. A body sets the
 * endpoint's input fields only. Every answer is flat: `_hid` and the output fields as stored, a
 * reference as its hid; without output fields the whole record. A fixed filter is added to a list's
 * filters, keeps a get or an update to the records that match it, and sets its `$eq` values on a
 * create and an update, so no write leaves the endpoint's range.
 */

/** The slice of herp-connect's content api the data endpoints need (mockable in specs). */
export interface IDataSource {
    listRaw<T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString): Promise<IListResponse<T>>;
    listHidsRaw(bundle: string, entity: string, params?: RestApiQueryString): Promise<IListResponse<string>>;
    getRaw<T extends IValues>(id: string, params?: RestApiQueryString): Promise<T>;
    createRaw<T extends IValues>(bundle: string, entity: string, content: Omit<T, "_hid">): Promise<T>;
    updateRaw<T extends IValues>(id: string, content: Partial<T>): Promise<T>;
}

/** A query string as Fastify parses it: a repeated key is an array. */
export type QueryValues = Record<string, string | string[] | undefined>;

const PAGING = ["limit", "offset"];

/** `_hid` and the output fields of `values`; the whole record without output fields. */
function flat(values: IValues, outputFields: string[]): IValues {
    if (outputFields.length === 0) return values;
    const result: IValues = { _hid: values._hid };
    for (const field of outputFields) {
        if (values[field] !== undefined) result[field] = values[field];
    }
    return result;
}

/** A non-negative whole number out of a query value, or a 400. */
function wholeNumber(value: string | string[] | undefined, name: string, min: number): number | undefined {
    if (value === undefined) return undefined;
    const number = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : Number.NaN;
    if (!Number.isSafeInteger(number) || number < min) {
        throw new GatewayError(400, `${name} must be a whole number of at least ${min}.`);
    }
    return number;
}

export async function listRecords(content: IDataSource, mode: IDataEndpointMode, query: QueryValues): Promise<IListResponse<IValues>> {
    const fields: Record<string, unknown> = { deleted: { $ne: true } };
    for (const [key, value] of Object.entries(query)) {
        if (PAGING.includes(key) || value === undefined) continue;
        if (!mode.filterFields.includes(key)) {
            throw new GatewayError(400, `Unknown query parameter "${key}". Filters: ${mode.filterFields.join(", ") || "none"}; paging: limit, offset.`);
        }
        if (typeof value !== "string") {
            throw new GatewayError(400, `The filter "${key}" takes one value.`);
        }
        // The core converts a filter value to its field's type, so the text form fits every typed field.
        fields[key] = { $eq: value };
    }
    if (mode.filter) {
        fields.$and = [mode.filter];
    }
    const limit = Math.min(wholeNumber(query.limit, "limit", 1) ?? mode.resultLimit, mode.resultLimit);
    const skip = wholeNumber(query.offset, "offset", 0);
    const result = await content.listRaw<IValues>(mode.bundle, mode.entity, {
        filter: JSON.stringify({ _hid: "", fields }),
        limit,
        ...(skip ? { skip } : {}),
        ...(mode.sort ? { sort: JSON.stringify({ [mode.sort.field]: mode.sort.direction === "asc" ? 1 : -1 }) } : {}),
    });
    return { data: result.data.map((values) => flat(values, mode.outputFields)), length: result.length };
}

/**
 * A 404 unless `hid` names a record of the endpoint's entity. The hid goes into a URL path as it is,
 * so a suffix like "x/schema/f" or "x?populateLevel=5" would leave the record.
 */
function assertOwnRecord(mode: IDataEndpointMode, hid: string): void {
    if (!isHidOfType(hid, contentTypeOf(mode.bundle, mode.entity)) || !/^[\w-]+$/.test(hidHex(hid))) {
        throw new GatewayError(404, "No such record.");
    }
}

/** A 404 unless the record matches the endpoint's fixed filter; nothing to check without one. */
async function assertInRange(content: IDataSource, mode: IDataEndpointMode, hid: string): Promise<void> {
    if (!mode.filter) return;
    const match = await content.listHidsRaw(mode.bundle, mode.entity, {
        filter: JSON.stringify({ _hid: "", fields: { $and: [mode.filter, { _hid: { $eq: hid } }] } }),
        limit: 1,
    });
    if (match.data.length === 0) {
        throw new GatewayError(404, "No such record.");
    }
}

/** The `$eq` values of the fixed filter's top-level conditions, which a write sets. */
function fixedValuesOf(mode: IDataEndpointMode): IValues {
    const values: Record<string, unknown> = {};
    for (const [field, condition] of Object.entries(mode.filter ?? {})) {
        if (field.startsWith("$") || !condition || typeof condition !== "object" || !("$eq" in condition)) continue;
        values[field] = (condition as { $eq: unknown }).$eq;
    }
    return values as IValues;
}

/** The body's fields when it sets input fields only, at least one; otherwise a 400. */
function inputOf(mode: IDataEndpointMode, body: unknown): IValues {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new GatewayError(400, "The body must be a JSON object.");
    }
    const keys = Object.keys(body);
    const unknown = keys.filter((key) => !mode.inputFields.includes(key));
    if (unknown.length > 0) {
        throw new GatewayError(400, `Fields that cannot be set here: ${unknown.join(", ")}. Input fields: ${mode.inputFields.join(", ") || "none"}.`);
    }
    if (keys.length === 0) {
        throw new GatewayError(400, `The body sets no field. Input fields: ${mode.inputFields.join(", ") || "none"}.`);
    }
    return body as IValues;
}

export async function getRecord(content: IDataSource, mode: IDataEndpointMode, hid: string): Promise<IValues> {
    assertOwnRecord(mode, hid);
    await assertInRange(content, mode, hid);
    const values = await content.getRaw<IValues>(hid);
    if (values.deleted === true) {
        throw new GatewayError(404, "No such record.");
    }
    return flat(values, mode.outputFields);
}

export async function createRecord(content: IDataSource, mode: IDataEndpointMode, body: unknown): Promise<IValues> {
    const input = { ...inputOf(mode, body), ...fixedValuesOf(mode) };
    return flat(await content.createRaw<IValues>(mode.bundle, mode.entity, input), mode.outputFields);
}

export async function updateRecord(content: IDataSource, mode: IDataEndpointMode, hid: string, body: unknown): Promise<IValues> {
    assertOwnRecord(mode, hid);
    const input = { ...inputOf(mode, body), ...fixedValuesOf(mode) };
    await assertInRange(content, mode, hid);
    return flat(await content.updateRaw<IValues>(hid, input), mode.outputFields);
}
