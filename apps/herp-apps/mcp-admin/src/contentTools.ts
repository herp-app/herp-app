import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type HerpConnect from "herp-connect";
import { MAX_POPULATE_PATHS, parseContentHid, type RestApiQueryString } from "herp-types";
import { answer, recordOf, rowsOf } from "./introspectionTools.js";

/**
 * @file The content tools of the admin server: they list, read, create and update records, the
 * data of an entity (a PDF template is a record of the entity pdfTemplate in the bundle pdf). There
 * is no delete tool, on purpose. Every call runs on the caller's connector, so the role of the
 * caller's api key decides in herp what may be read and written. The connector sends no tenant, so
 * every call works in the default tenant.
 *
 * Guards before any call: a bundle or entity name and every part of a content hid must be of the
 * characters [a-zA-Z0-9_-], because they go into a URL path. So a hid with "/", "?", "#", "%" or a
 * dot segment never leaves its path segment. Values never hold a reserved key (__proto__,
 * constructor, prototype, any key starting with "__"), at any depth. A system field (_hid, tenant,
 * the audit fields, deleted) is never sent as input. A list filters by exact values only and shows
 * a capped number of rows, with a note that tells the model to filter more exactly instead of
 * paging.
 *
 * A filter or a sort never names herp's own conditions (deleted, tenant, _id): the core puts the
 * caller's filter after its own, so a key there would replace them. herp drops a condition on a path
 * it does not know without a word, so a list with a filter or a sort reads the entity first
 * (GET /entities/<bundle>/<entity>) and refuses a key whose first part is no field of the entity.
 * The record fields herp keeps itself (_hid, createdAt, updatedAt, createdBy, updatedBy) may be
 * named as a whole key.
 *
 * herp answers 200 with an empty body when a record is of another tenant, when a guarded row is
 * not the caller's, or when there is no such record. So a read or a write whose answer is not a
 * record with a _hid (the same _hid on an update) is an error, never a success.
 *
 * How herp merges an update (ContentResolver.updateContent builds the sent values onto the stored
 * record and replaces the record with the result): a top-level key that is left out keeps its value;
 * a key sent as null is emptied (a required field is then refused); below a sent document or map
 * herp merges entry by entry; a sent list is as long as the sent one, and each item is merged with
 * the stored item at the same position (FieldMultiple). With stableItemIds an item is paired by its
 * _hid, and one without a _hid is new; with updateItems "replace" the items are taken as sent. A
 * map (FieldKeyValue) merges an entry with lodash merge, so a list inside a map entry is merged by
 * index at any depth and never gets shorter.
 */

const READ_ONLY = { readOnlyHint: true };
/** Adds a record, changes nothing that exists. */
const ADDS_ONLY = { readOnlyHint: false, destructiveHint: false };
/** A null or a shorter list removes stored values, so an update can destroy data. */
const CHANGES_VALUES = { readOnlyHint: false, destructiveHint: true };

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

/** A bundle or entity name, and a part of a hid: nothing that can change a URL path. */
const NAME = /^[a-zA-Z0-9_-]+$/;
/** A field path for a filter, a sort or a populate: names joined by single dots. */
const FIELD_PATH = /^[a-zA-Z0-9_-]+(\.[a-zA-Z0-9_-]+)*$/;
/** The id part of a content hid. */
const CONTENT_ID = /^[0-9a-f]{24}$/;

/** The fields herp sets itself. A write never sends them. */
const SYSTEM_FIELDS = new Set(["_hid", "_id", "tenant", "createdBy", "createdAt", "updatedBy", "updatedAt", "deleted"]);

/** herp's own conditions of a list. A filter key there would replace them, and _id is no field of the filter. */
const OWN_CONDITIONS = new Set(["deleted", "tenant", "_id"]);

/** The record fields herp keeps on every record. A filter and a sort may name them as a whole key. */
const RECORD_KEYS = ["_hid", "createdAt", "updatedAt", "createdBy", "updatedBy"];

type Values = Record<string, unknown>;

/** Whether a key can never be a key of ours: it would reach an object's prototype, or it is herp's side channel. */
function isReservedKey(key: string): boolean {
    return key === "__proto__" || key === "constructor" || key === "prototype" || key.startsWith("__");
}

/** Whether a path part is a reserved name, for the paths of a filter, a sort or a populate. */
function hasReservedPart(path: string): boolean {
    return path.split(".").some(isReservedKey);
}

/** Refuses a bundle or an entity name that is no plain name. */
function checkName(what: "bundle" | "entity", name: string): void {
    if (!NAME.test(name)) {
        throw new Error(`The ${what} name ${JSON.stringify(name)} is not valid: it may hold letters, digits, "_" and "-" only.`);
    }
}

/** The path of the records of an entity. */
function listPathOf(bundle: string, entity: string): string {
    checkName("bundle", bundle);
    checkName("entity", entity);
    return `/content/${bundle}/${entity}`;
}

/**
 * The path of one record. The hid must be a content hid (Content__<bundle>__<entity>.<24 hex>) whose
 * parts are plain names, so it stays inside its URL path segment.
 */
function recordPathOf(hid: string): string {
    const [type, id, ...rest] = hid.split(".");
    const ref = type === undefined ? undefined : parseContentHid(type);
    const parts = type?.split("__") ?? [];
    if (!ref || rest.length > 0 || id === undefined || !CONTENT_ID.test(id) || parts.length !== 3 || !NAME.test(ref.bundle) || !NAME.test(ref.entity)) {
        throw new Error(`${JSON.stringify(hid)} is no content hid. A content hid looks like "Content__<bundle>__<entity>.<24 hex digits>".`);
    }
    return `/content/${ref.bundle}/${ref.entity}/${hid}`;
}

/** Refuses a reserved key anywhere in the values, in nested documents and in lists too. */
function checkReservedKeys(value: unknown): void {
    if (Array.isArray(value)) {
        value.forEach(checkReservedKeys);
        return;
    }
    const record = recordOf(value);
    if (!record) return;
    for (const key of Object.keys(record)) {
        if (isReservedKey(key)) {
            throw new Error(`The key ${JSON.stringify(key)} is a reserved name and cannot be sent, at any depth of the values.`);
        }
        checkReservedKeys(record[key]);
    }
}

/** Refuses what must never go to herp as a record's values: a system field or a reserved key. */
function checkValues(values: Values): void {
    for (const key of Object.keys(values)) {
        if (SYSTEM_FIELDS.has(key)) {
            throw new Error(`"${key}" is a system field: herp sets it itself, so it cannot be sent. Leave it out.`);
        }
    }
    checkReservedKeys(values);
}

/** Refuses one of herp's own conditions as the first part of a filter key or a sort field. */
function checkNotOwnCondition(path: string): void {
    const first = path.split(".")[0];
    if (OWN_CONDITIONS.has(first)) {
        throw new Error(`"${first}" cannot be filtered or sorted by. herp leaves out deleted records and other tenants itself. To find a record by its id, filter by _hid.`);
    }
}

/** The exact filter as the core reads it: each field must equal the value. The core converts the text to the field's type. */
function filterOf(filter: Values): Values {
    const fields: Values = {};
    for (const [path, value] of Object.entries(filter)) {
        if (!FIELD_PATH.test(path) || hasReservedPart(path)) {
            throw new Error(`The filter key ${JSON.stringify(path)} is not valid: use a field name, or a path like "address.city".`);
        }
        checkNotOwnCondition(path);
        if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
            throw new Error(`The filter of ${JSON.stringify(path)} must be an exact value (text, number or boolean), not ${JSON.stringify(value)}.`);
        }
        fields[path] = { $eq: String(value) };
    }
    return fields;
}

interface ISort {
    field: string;
    direction?: "asc" | "desc" | null;
}

/** The core's sort for one field, descending unless asked otherwise. */
function sortOf(sort: ISort): string {
    if (!FIELD_PATH.test(sort.field) || hasReservedPart(sort.field)) {
        throw new Error(`The sort field ${JSON.stringify(sort.field)} is not valid: use a field name.`);
    }
    checkNotOwnCondition(sort.field);
    return JSON.stringify({ [sort.field]: sort.direction === "asc" ? 1 : -1 });
}

/**
 * The keys a filter or a sort may start with: the field keys of the entity, then the record fields
 * herp keeps. Read as the caller, from the entity document get_config shows.
 */
async function queryKeysOf(connector: HerpConnect, bundle: string, entity: string): Promise<string[]> {
    const fields = recordOf(recordOf((await connector.rest.get<unknown>(`/entities/${bundle}/${entity}`)).data)?.fields);
    if (!fields) {
        throw new Error(`herp gave no entity ${bundle}/${entity} with fields that you may read. Check the names with list_config (type entity).`);
    }
    const own = Object.keys(fields).filter((key) => !OWN_CONDITIONS.has(key));
    return [...own, ...RECORD_KEYS.filter((key) => !own.includes(key))];
}

/** Refuses a filter key or a sort field whose first part is no field of the entity. A record field must be the whole key. */
function checkKnownPath(what: "filter key" | "sort field", path: string, keys: string[], bundle: string, entity: string): void {
    const first = path.split(".")[0];
    const known = RECORD_KEYS.includes(path) || (!RECORD_KEYS.includes(first) && keys.includes(first));
    if (!known) {
        throw new Error(`The ${what} ${JSON.stringify(path)} is no field of ${bundle}/${entity}, herp would ignore it. `
            + `Valid keys: ${keys.join(", ")}. A path starts with a field key, like "address.city".`);
    }
}

/** Refuses populate paths herp would not take or that hold a reserved name. */
function checkPopulate(paths: string[]): void {
    if (paths.length > MAX_POPULATE_PATHS) {
        throw new Error(`At most ${MAX_POPULATE_PATHS} populate paths can be read at once.`);
    }
    for (const path of paths) {
        if (!FIELD_PATH.test(path) || hasReservedPart(path)) {
            throw new Error(`The populate path ${JSON.stringify(path)} is not valid: use field names joined by dots, like "positions.article".`);
        }
    }
}

async function listContent(connector: HerpConnect, bundle: string, entity: string, filter?: Values | null, limit?: number | null, sort?: ISort | null) {
    const path = listPathOf(bundle, entity);
    const params: RestApiQueryString = { limit: limit ?? DEFAULT_LIMIT };
    const fields = filter ? filterOf(filter) : {};
    const sortText = sort ? sortOf(sort) : undefined;
    const filterPaths = Object.keys(fields);
    if (filterPaths.length > 0 || sort) {
        const keys = await queryKeysOf(connector, bundle, entity);
        for (const filterPath of filterPaths) checkKnownPath("filter key", filterPath, keys, bundle, entity);
        if (sort) checkKnownPath("sort field", sort.field, keys, bundle, entity);
    }
    if (filterPaths.length > 0) params.filter = JSON.stringify({ _hid: "", fields });
    if (sortText !== undefined) params.sort = sortText;

    const answerOfHerp = (await connector.rest.get<unknown>(path, params)).data;
    const results = rowsOf(answerOfHerp);
    if (!results) throw new Error(`herp answered no list for ${bundle}/${entity}.`);
    const length = recordOf(answerOfHerp)?.length;
    const total = typeof length === "number" ? length : results.length;
    return {
        count: results.length,
        total,
        results,
        ...(total > results.length
            ? { note: `Showing ${results.length} of ${total} matches. Do not page through all of them: filter more exactly to find the record you need.` }
            : {}),
    };
}

/**
 * The record of an answer, or nothing when the answer is no record with a _hid. herp answers 200
 * with an empty body for a record of another tenant, a guarded row of another user, or no record.
 */
function recordOfAnswer(answerOfHerp: unknown): Values | undefined {
    const record = recordOf(answerOfHerp);
    return record && typeof record._hid === "string" && record._hid !== "" ? record : undefined;
}

async function getContent(connector: HerpConnect, hid: string, populate?: string[] | null) {
    const path = recordPathOf(hid);
    if (populate && populate.length > 0) checkPopulate(populate);
    const answerOfHerp = populate && populate.length > 0
        ? (await connector.rest.get<unknown>(path, { populate })).data
        : (await connector.rest.get<unknown>(path)).data;
    const record = recordOfAnswer(answerOfHerp);
    if (!record) throw new Error(`herp gave no record ${hid}: it does not exist, it is not in the default tenant, or you may not see it.`);
    return record;
}

/** What a write answers: the hid and the label of the saved record, not the record. */
function savedRow(record: Values) {
    return {
        _hid: record._hid,
        ...(record._label !== undefined ? { _label: record._label } : {}),
    };
}

async function createContent(connector: HerpConnect, bundle: string, entity: string, values: Values) {
    const path = listPathOf(bundle, entity);
    checkValues(values);
    const record = recordOfAnswer((await connector.rest.post<unknown>(path, values)).data);
    if (!record) throw new Error(`herp saved nothing: its answer holds no record of ${bundle}/${entity}.`);
    return savedRow(record);
}

async function updateContent(connector: HerpConnect, hid: string, values: Values) {
    const path = recordPathOf(hid);
    checkValues(values);
    if (Object.keys(values).length === 0) throw new Error("This update sets nothing. Send at least one key in values.");
    const record = recordOfAnswer((await connector.rest.put<unknown>(path, values)).data);
    if (!record || record._hid !== hid) throw new Error(`herp saved nothing: ${hid} is not in the default tenant, or you may not see it.`);
    return savedRow(record);
}

const bundleParameter = z.string().describe("The name of the bundle, e.g. pdf (not its hid)");
const entityParameter = z.string().describe("The name of the entity, e.g. pdfTemplate");
const hidParameter = z.string().describe("The _hid of the record, e.g. Content__pdf__pdfTemplate.<24 hex digits>");
const valuesParameter = (what: string) => z.record(z.unknown()).describe(what);

/** The merge rule of an update, as the tool and the guidance tell it. */
export const CONTENT_UPDATE_RULE = "A top-level key that is left out keeps its value. A key sent as null is emptied; a required field cannot be emptied. "
    + "Below a sent document or map herp merges with the stored value: an entry that is left out stays, an entry sent as null is removed. "
    + "A sent list sets the length ([] empties it), and each sent item is merged with the stored item at the same position, "
    + "so keys left out of an item come from the stored item there. To reorder or remove items, send every item whole. "
    + "Where the list field has the option stableItemIds, an item is paired by its _hid instead, and an item sent without a _hid is a new item. "
    + "Where it has updateItems: \"replace\", the items are taken as sent, with no merge. "
    + "A list inside a map entry is merged by position at any depth and never gets shorter, not even with []: "
    + "to shorten it, send the map entry as null first, then send it again.";

/** The tenant the content tools work in, as their descriptions say it. */
const DEFAULT_TENANT = "Works in the default tenant: a record of another tenant cannot be read or written here.";

/** Puts the content tools on the server. They run on the given connector, as its caller. */
export function registerContentTools(server: McpServer, connector: HerpConnect): void {
    server.registerTool(
        "list_content",
        {
            title: "List records",
            description: "Lists the records of one entity. Filter by exact field values; a list shows at most a few rows. "
                + "A filter key or a sort field must be a field key of the entity (a path starts with one, like address.city), "
                + "or one of _hid, createdAt, updatedAt, createdBy, updatedBy. "
                + `Answers { count, total, results }, and a note when not all matches are shown: then filter more exactly instead of paging. ${DEFAULT_TENANT}`,
            annotations: READ_ONLY,
            inputSchema: {
                bundle: bundleParameter,
                entity: entityParameter,
                filter: z.record(z.unknown()).nullish().describe("Exact matches, field name (or path like address.city) to a text, number or boolean value. All must match."),
                limit: z.number().int().min(1).max(MAX_LIMIT).nullish().describe(`How many rows to return, ${DEFAULT_LIMIT} by default, at most ${MAX_LIMIT}`),
                sort: z.object({
                    field: z.string().describe("The field to sort by"),
                    direction: z.enum(["asc", "desc"]).nullish().describe("desc by default"),
                }).nullish().describe("The order of the rows"),
            },
        },
        ({ bundle, entity, filter, limit, sort }) => answer(() => listContent(connector, bundle, entity, filter, limit, sort)),
    );

    server.registerTool(
        "get_content",
        {
            title: "Get a record",
            description: `Reads one record whole, by its _hid. populate expands references below the given field paths. ${DEFAULT_TENANT}`,
            annotations: READ_ONLY,
            inputSchema: {
                hid: hidParameter,
                populate: z.array(z.string()).nullish().describe(`Field paths of references to expand, like "customer" or "positions.article", at most ${MAX_POPULATE_PATHS}`),
            },
        },
        ({ hid, populate }) => answer(() => getContent(connector, hid, populate)),
    );

    server.registerTool(
        "create_content",
        {
            title: "Create a record",
            description: "Creates one record of an entity. Read the entity first (get_config, type entity) to know its fields and which are required. "
                + "Never send a system field (_hid, tenant, createdBy, createdAt, updatedBy, updatedAt, deleted), herp sets them. Answers the _hid and _label of the new record. "
                + DEFAULT_TENANT,
            annotations: ADDS_ONLY,
            inputSchema: {
                bundle: bundleParameter,
                entity: entityParameter,
                values: valuesParameter("The record to create, with the field keys of the entity"),
            },
        },
        ({ bundle, entity, values }) => answer(() => createContent(connector, bundle, entity, values)),
    );

    server.registerTool(
        "update_content",
        {
            title: "Update a record",
            description: `Changes one record. Send only what changes. ${CONTENT_UPDATE_RULE} `
                + `Read the record first (get_content) and read it back after the update. There is no tool to delete a record. ${DEFAULT_TENANT}`,
            annotations: CHANGES_VALUES,
            inputSchema: {
                hid: hidParameter,
                values: valuesParameter("The keys to change. A key that is left out keeps its value"),
            },
        },
        ({ hid, values }) => answer(() => updateContent(connector, hid, values)),
    );
}
