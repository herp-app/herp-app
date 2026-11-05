import type HerpConnect from "herp-connect";
import { contentTypeOf, type IValues } from "herp-types";
import type { IAiTask } from "./taskRegistry.js";

/**
 * @file Runs the search, list and get AI tasks behind the MCP tools. Each task reads one entity.
 * It gives back the fields the task names and the `_hid`, or the whole document when it names none.
 */

const DEFAULT_RESULT_LIMIT = 3;
/** Long rich-text values are cut so a single document cannot flood the model context. */
const MAX_TEXT_LENGTH = 4000;

interface ISearchResponse {
    hits: Array<{ _hid: string }>;
    total: number;
}

export async function runSearchTask(connector: HerpConnect, task: IAiTask, query: string) {
    const limit = task.resultLimit ?? DEFAULT_RESULT_LIMIT;
    const search = await connector.rest.post<ISearchResponse>("/content/search", {
        q: query,
        types: [`${task.targetBundle}/${task.targetEntity}`],
        limit,
    });

    const results = await Promise.all(search.data.hits.map((hit) => fetchProjected(connector, task, hit._hid)));
    return { total: search.data.total, results };
}

/**
 * Exact queries via the content api's Mongo-style filters — works on any field,
 * no search index configuration involved. Only whitelisted filter fields are
 * accepted; all provided values are combined with AND.
 */
export async function runListTask(connector: HerpConnect, task: IAiTask, filters: Record<string, unknown>) {
    const allowed = task.filterFields ?? [];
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

    const populate = task.populate?.length ? task.populate : undefined;
    const result = await connector.content.listRaw<IValues>(task.targetBundle, task.targetEntity, {
        filter: JSON.stringify({ _hid: "", fields }),
        limit: task.resultLimit ?? DEFAULT_RESULT_LIMIT,
        ...(populate ? { populate } : {}),
    });

    const results = result.data.map((values) => project(values, task.outputFields));
    return { count: results.length, results };
}

/** A numeric string matches both its string and number form — the model cannot know the stored type. */
function exactMatch(value: unknown) {
    if (typeof value === "string" && value.trim() !== "" && !Number.isNaN(Number(value))) {
        return { $in: [value, Number(value)] };
    }
    return { $eq: value };
}

export async function runGetTask(connector: HerpConnect, task: IAiTask, hid: string) {
    // A task is scoped to one entity; refuse hids pointing anywhere else.
    const expectedPrefix = `${contentTypeOf(task.targetBundle, task.targetEntity)}.`;
    if (!hid.startsWith(expectedPrefix)) {
        throw new Error(`This tool only reads ${task.targetBundle}/${task.targetEntity} documents (hid must start with "${expectedPrefix}").`);
    }
    return fetchProjected(connector, task, hid);
}

async function fetchProjected(connector: HerpConnect, task: IAiTask, hid: string) {
    const populate = task.populate?.length ? task.populate : undefined;
    const values = await connector.content.getRaw<IValues>(hid, populate ? { populate } : undefined);
    return project(values, task.outputFields);
}

/** Reduce a document to the configured output fields; without any, pass the whole document. */
function project(values: IValues, outputFields: string[] | undefined): Record<string, unknown> {
    if (!outputFields?.length) {
        return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, displayValue(value)]));
    }

    const projected: Record<string, unknown> = { _hid: values._hid };
    for (const path of outputFields) {
        projected[path] = displayValue(valueAtPath(values, path));
    }
    return projected;
}

function valueAtPath(values: IValues, path: string): unknown {
    let current: unknown = values;
    for (const segment of path.split(".")) {
        if (current === null || current === undefined || typeof current !== "object") {
            return undefined;
        }
        current = (current as Record<string, unknown>)[segment];
    }
    return current;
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
