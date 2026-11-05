import type HerpConnect from "herp-connect";
import { contentTypeOf, MAX_POPULATE_PATHS, REFERENCE_FIELD_TYPES, type IValues } from "herp-types";
import type { IAiTask, IAiTaskList, IAiTaskSearch, IAiTaskSort } from "./taskRegistry.js";

/**
 * @file Runs the search, list and get AI tasks behind the MCP tools. Each task reads one entity
 * through the connector it is given, with the settings of the kind of the task. It gives back the
 * fields the task names and the `_hid`, or the whole document when it names none.
 * An output path walks into documents and blocks, into a list item by item, and into a reference.
 * The runner populates the prefix of such a path itself, filtered by the field types of the target
 * entity (the key of a keyValue is left out by its position, also one that looks like a number).
 * A task that needs more populate paths than the content api takes in one read (MAX_POPULATE_PATHS)
 * is refused when it runs. The cap and the reference field types come from herp-types, as the core
 * reads them. The model chooses the arguments, so they stay inside the scope of the task, and the
 * order of a list is the order of the task.
 */

const DEFAULT_RESULT_LIMIT = 3;
/** Long rich-text values are cut so a single document cannot flood the model context. */
const MAX_TEXT_LENGTH = 4000;

interface ISearchResponse {
    hits: Array<{ _hid: string }>;
    total: number;
}

export async function runSearchTask(connector: HerpConnect, task: IAiTask, settings: IAiTaskSearch, query: string) {
    const populate = populateOf(task);
    const limit = settings.resultLimit ?? DEFAULT_RESULT_LIMIT;
    const search = await connector.rest.post<ISearchResponse>("/content/search", {
        q: query,
        types: [`${task.targetBundle}/${task.targetEntity}`],
        limit,
    });

    const results = await Promise.all(search.data.hits.map((hit) => fetchProjected(connector, task, hit._hid, populate)));
    return { total: search.data.total, results };
}

/**
 * Exact queries via the content api's Mongo-style filters — works on any field,
 * no search index configuration involved. Only whitelisted filter fields are
 * accepted; all provided values are combined with AND. The rows come in the
 * list's sort order; `total` counts every match, not only the rows returned.
 */
export async function runListTask(connector: HerpConnect, task: IAiTask, settings: IAiTaskList, filters: Record<string, unknown>) {
    const populate = populateOf(task);
    const allowed = settings.filterFields ?? [];
    const active = Object.entries(filters).filter(
        ([key, value]) => allowed.includes(key) && value !== undefined && value !== null && value !== "",
    );
    if (active.length === 0) {
        throw new Error(`Provide at least one filter: ${allowed.join(", ")}`);
    }

    const fields: Record<string, unknown> = { deleted: { $ne: true } };
    for (const [key, value] of active) {
        fields[key] = exactMatch(value);
    }

    const sort = sortOf(settings.sort);
    const result = await connector.content.listRaw<IValues>(task.targetBundle, task.targetEntity, {
        filter: JSON.stringify({ _hid: "", fields }),
        limit: settings.resultLimit ?? DEFAULT_RESULT_LIMIT,
        ...(populate ? { populate } : {}),
        ...(sort ? { sort } : {}),
    });

    const results = result.data.map((values) => project(values, task.outputFields));
    return { count: results.length, total: result.length, results };
}

/** The content api's sort for one field, descending unless the task says "asc"; none without a field. */
function sortOf(sort: IAiTaskSort | undefined): string | undefined {
    const field = sort?.field?.trim();
    if (!field) return undefined;
    return JSON.stringify({ [field]: sort?.direction === "asc" ? 1 : -1 });
}

/** The core converts a filter value to its field's type, so the text form fits every typed field. */
function exactMatch(value: unknown) {
    return { $eq: String(value) };
}

export async function runGetTask(connector: HerpConnect, task: IAiTask, hid: string) {
    // A task is scoped to one entity; refuse hids pointing anywhere else. The hid goes into a URL
    // path as it is, so a suffix like "x/schema/f" or "x?populateByLevel=5" would escape that scope.
    const expectedPrefix = `${contentTypeOf(task.targetBundle, task.targetEntity)}.`;
    if (!hid.startsWith(expectedPrefix) || !/^[\w-]+$/.test(hid.slice(expectedPrefix.length))) {
        throw new Error(`This tool only reads ${task.targetBundle}/${task.targetEntity} documents (hid must start with "${expectedPrefix}").`);
    }
    return fetchProjected(connector, task, hid, populateOf(task));
}

async function fetchProjected(connector: HerpConnect, task: IAiTask, hid: string, populate: string[] | undefined) {
    const values = await connector.content.getRaw<IValues>(hid, populate ? { populate } : undefined);
    return project(values, task.outputFields);
}

/**
 * The references to populate: the task's own, then the prefixes of the output paths that can end at
 * a reference, so a path such as `customer.name` reads the populated customer (see prefixesOf). Each
 * path is sent once.
 *
 * @throws Error when the task needs more paths than one read takes (MAX_POPULATE_PATHS).
 */
function populateOf(task: IAiTask): string[] | undefined {
    const paths = new Set(task.populate ?? []);
    for (const path of task.outputFields ?? []) {
        for (const prefix of prefixesOf(path, task.targetFields)) {
            paths.add(prefix);
        }
    }
    if (paths.size > MAX_POPULATE_PATHS) {
        throw new Error(`This task needs ${paths.size} populate paths, but herp reads at most ${MAX_POPULATE_PATHS} in one request. Remove output fields that cross references, or populate paths.`);
    }
    return paths.size > 0 ? [...paths] : undefined;
}

/**
 * The proper prefixes of an output path that can end at a reference. The first part names a field
 * of the target entity, whose type the registry read. A keyValue's key (the second part) is left out
 * first, by its position, whatever it looks like (`map.7.owner` asks `map` and `map.owner`): the core
 * asks a keyValue's entries by the field's name. Then the item numbers are dropped, as the core
 * matches populate paths without them. A reference is populated, a list or a keyValue too (its
 * entries can be references), a document or a block is no reference, and below any other field
 * nothing is. The parts below lie in a document or a referenced record whose fields the registry
 * does not read, so their prefixes are kept: the core follows a prefix only where it ends at a
 * reference. Without the field types (or for a field the entity does not list) every prefix is kept.
 */
function prefixesOf(path: string, targetFields: Readonly<Record<string, string>> | undefined): string[] {
    let segments = path.split(".");
    const type = targetFields?.[segments[0]];
    if (type === "keyValue") {
        segments = [segments[0], ...segments.slice(2)];
    }
    segments = segments.filter((segment) => !/^\d+$/.test(segment));
    if (segments.length < 2) return [];
    const prefixes: string[] = [];
    for (let end = 1; end < segments.length; end++) {
        prefixes.push(segments.slice(0, end).join("."));
    }
    if (type === undefined || REFERENCE_FIELD_TYPES.includes(type) || type === "multiple" || type === "keyValue") {
        return prefixes;
    }
    if (type === "document" || type === "block") {
        return prefixes.slice(1);
    }
    return [];
}

/** Reduce a document to the configured output fields; without any, pass the whole document. */
function project(values: IValues, outputFields: string[] | undefined): Record<string, unknown> {
    if (!outputFields?.length) {
        return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, displayValue(value)]));
    }

    const projected: Record<string, unknown> = { _hid: values._hid };
    for (const path of outputFields) {
        projected[path] = displayValue(valueAtPath(values, path.split(".")));
    }
    return projected;
}

/**
 * The value at a path. A list on the way is read item by item: one entry per item, null where an
 * item has no value, so two paths into the same list stay aligned. A number segment picks one item.
 */
function valueAtPath(value: unknown, segments: ReadonlyArray<string>): unknown {
    if (segments.length === 0) {
        return value;
    }
    if (value === null || value === undefined || typeof value !== "object") {
        return undefined;
    }
    const [segment, ...rest] = segments;
    if (Array.isArray(value) && !/^\d+$/.test(segment)) {
        return value.map((item) => valueAtPath(item, segments) ?? null);
    }
    return valueAtPath((value as Record<string, unknown>)[segment], rest);
}

/**
 * Make a value readable for the model: cut long text, and reduce populated
 * reference documents to their display name instead of the full record.
 */
function displayValue(value: unknown): unknown {
    if (typeof value === "string") {
        return value.length > MAX_TEXT_LENGTH ? value.slice(0, MAX_TEXT_LENGTH) + " …[truncated]" : value;
    }
    if (Array.isArray(value)) {
        return value.map(displayValue);
    }
    if (value !== null && typeof value === "object") {
        const record = value as Record<string, unknown>;
        for (const key of ["realName", "name", "label", "title", "email"]) {
            if (typeof record[key] === "string") {
                return record[key];
            }
        }
        return value;
    }
    return value;
}
