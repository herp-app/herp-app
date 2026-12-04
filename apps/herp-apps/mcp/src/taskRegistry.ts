import { currentTenant } from "herp-connect";
import { FIELD_TYPE_ROOT, hidHex, hidType, isHidOfType, typeFamilyOf, typeMemberOf } from "herp-types";
import type { IListResponse, IValues, RestApiQueryString } from "herp-types";

/**
 * @file The task definitions the MCP routes turn into tools: `aiTask` records, read with the app's
 * key in the request's tenant and then in the default tenant (a workflow's stored hid may come from
 * there while its job runs elsewhere), cached briefly per tenant. Both tenants' tasks stay in the
 * list, own first; what happens on a shared name is `buildUserServer`'s rule. A record's kind is a
 * block: its one choice names the kind and carries only that kind's settings (`taskMode`). A record
 * stores its target bundle and entity as hids; the registry reads their names once per target pair
 * through one populated read of a record holding it, since a list read drops a populated reference
 * to configuration, and leaves out with a warning a task whose target it cannot name. The same read
 * gives the field types of the target entity (from the hids of its fields), which the runner uses
 * to populate only what can be a reference, and the server to type the parameters of a create.
 * A workflow task has no target: the registry lets it through without that read and checks instead
 * its workflow hid, which goes into a URL path, and its input keys, which become tool parameters.
 * `isWriteTask` names the kinds that change data.
 */

/** The order a list returns its rows in; without a field the content api's own order applies. */
export interface IAiTaskSort {
    _hid?: string;
    field?: string;
    direction?: "asc" | "desc";
}

/** The search alternative: how many hits the tool returns, and the note when it shows fewer than it found. */
export interface IAiTaskSearch {
    _hid?: string;
    resultLimit?: number;
    resultNote?: string;
}

/** The list alternative: the exact filters a model may set, how many rows, in which order, and the note on a cut result. */
export interface IAiTaskList {
    _hid?: string;
    filterFields?: string[];
    resultLimit?: number;
    resultNote?: string;
    sort?: IAiTaskSort;
}

/** The create alternative: the fields of the target entity a model may set on the new record. */
export interface IAiTaskCreate {
    _hid?: string;
    inputFields?: string[];
}

/**
 * The workflow alternative as stored: the workflow to start, the key of its manual trigger and the
 * keys of the trigger data a model may set. Nothing here is checked yet (see `IWorkflowStart`).
 */
export interface IAiTaskWorkflow {
    _hid?: string;
    workflow?: unknown;
    trigger?: unknown;
    inputFields?: unknown;
}

/** What a workflow tool starts, checked by the registry: the hid fits a path, the keys are parameter names. */
export interface IWorkflowStart {
    workflow: string;
    trigger?: string;
    inputFields: string[];
}

/**
 * The stored `kind` block: the key that does not start with "_" is the choice. A get needs no
 * setting, but a block alternative needs a value to be stored, so it keeps its one lookup, "hid".
 */
export interface IAiTaskKindBlock {
    _hid?: string;
    search?: IAiTaskSearch;
    list?: IAiTaskList;
    get?: string;
    create?: IAiTaskCreate;
    workflow?: IAiTaskWorkflow;
}

/** What an aiTask record and the tool definition made of it share. */
interface IAiTaskBase extends IValues {
    _hid: string;
    name: string;
    label?: string;
    description?: string;
    kind?: IAiTaskKindBlock;
    outputFields?: string[];
    populate?: string[];
    enabled?: boolean;
}

/** An aiTask record as an admin authored it: the targets are the hids of a Bundle and an Entity. */
export interface IAiTaskRecord extends IAiTaskBase {
    targetBundle?: unknown;
    targetEntity?: unknown;
}

/** A task that works on one entity: an aiTask record whose targets the registry mapped to their names. */
export interface IAiContentTask extends IAiTaskBase {
    targetBundle: string;
    targetEntity: string;
    /**
     * The type of each field of the target entity by its name (`reference`, `document`, ...), as the
     * registry read it; undefined when the entity it read holds no fields.
     */
    targetFields?: Readonly<Record<string, string>>;
}

/** A task that starts a workflow. It has no target; `start` is its checked workflow alternative. */
export interface IAiWorkflowTask extends IAiTaskBase {
    start: IWorkflowStart;
}

/** One MCP tool definition. */
export type IAiTask = IAiContentTask | IAiWorkflowTask;

/** Whether the task starts a workflow: the registry gave it a `start` and no target. */
export function isWorkflowTask(task: IAiTask): task is IAiWorkflowTask {
    return typeof task.start === "object" && task.start !== null;
}

/** A task's kind with that kind's settings: the kinds that make a tool, one alternative each of the `kind` block. */
export type AiTaskMode =
    | { kind: "search"; search: IAiTaskSearch }
    | { kind: "list"; list: IAiTaskList }
    | { kind: "get" }
    | { kind: "create"; create: IAiTaskCreate }
    | { kind: "workflow"; start: IWorkflowStart };

/** The one choice of a stored kind block: its one key that does not start with "_". None for no or several. */
function choiceOf(block: unknown): string | undefined {
    if (!block || typeof block !== "object") return undefined;
    const choices = Object.keys(block).filter((key) => !key.startsWith("_"));
    return choices.length === 1 ? choices[0] : undefined;
}

/**
 * The block's one choice with its settings, or undefined when the record holds no single known kind.
 * A workflow comes with the checked start of a workflow task, never with the stored block.
 */
export function taskMode(task: IAiTask): AiTaskMode | undefined {
    const block = task.kind;
    const choice = choiceOf(block);
    if (!block || choice === undefined) return undefined;
    switch (choice) {
        case "search":
            return { kind: "search", search: block.search ?? {} };
        case "list":
            return { kind: "list", list: block.list ?? {} };
        case "get":
            return { kind: "get" };
        case "create":
            return { kind: "create", create: block.create ?? {} };
        case "workflow":
            return isWorkflowTask(task) ? { kind: "workflow", start: task.start } : undefined;
        default:
            return undefined;
    }
}

/** Whether the task's tool changes data. A route that offers read tools only leaves such a task out. */
export function isWriteTask(task: IAiTask): boolean {
    const kind = taskMode(task)?.kind;
    return kind === "create" || kind === "workflow";
}

/** The slice of herp-connect's content api the registry needs (mockable in specs). */
export interface ITaskSource {
    listRaw<T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString, options?: { tenant?: string | null }): Promise<IListResponse<T>>;
    getRaw<T extends IValues>(id: string, params?: RestApiQueryString, options?: { tenant?: string | null }): Promise<T>;
}

/** Bundle and entity names as the core makes them; another value cannot name a content path. */
const MACHINE_NAME = /^[\w-]+$/;

/** Whether `value` is a bundle or entity name: a string the content api takes in a path. */
export function isMachineName(value: unknown): value is string {
    return typeof value === "string" && MACHINE_NAME.test(value);
}

/**
 * Whether `value` is the hid of a workflow that can go into a URL path as it is. An id part with a
 * slash or a question mark would leave the path of the workflow.
 */
export function isWorkflowHid(value: unknown): value is string {
    return isHidOfType(value, "Workflow") && MACHINE_NAME.test(hidHex(value));
}

/** A key of the trigger data that can be a tool parameter; a reserved name is refused on top. */
const INPUT_KEY = /^[A-Za-z_][\w-]*$/;

/**
 * The checked start of a stored workflow alternative, or why the task cannot be a tool. Each input
 * key is kept once. A key that is no parameter name, or a member of `Object.prototype`, refuses the
 * whole task, the same rule as for tool names.
 */
function workflowStartOf(settings: IAiTaskWorkflow | undefined): IWorkflowStart | { refused: string } {
    if (!isWorkflowHid(settings?.workflow)) {
        return { refused: "its workflow is no Workflow hid" };
    }
    const keys = settings.inputFields ?? [];
    if (!Array.isArray(keys) || !keys.every((key): key is string => typeof key === "string")) {
        return { refused: "its input keys are no list of texts" };
    }
    const bad = keys.find((key) => !INPUT_KEY.test(key) || key in Object.prototype);
    if (bad !== undefined) {
        return { refused: `its input key "${bad}" cannot be a tool parameter` };
    }
    const trigger = typeof settings.trigger === "string" && settings.trigger.trim() ? settings.trigger.trim() : undefined;
    return { workflow: settings.workflow, ...(trigger ? { trigger } : {}), inputFields: [...new Set(keys)] };
}

export interface ITaskRegistry {
    /** All enabled task definitions of the current tenant, then of the default tenant. */
    loadEnabled(): Promise<IAiTask[]>;
}

const BUNDLE = "mcp";
const ENTITY = "aiTask";

const ENABLED_TASKS: RestApiQueryString = {
    filter: JSON.stringify({ _hid: "", fields: { enabled: { $eq: true }, deleted: { $ne: true } } }),
    limit: 200,
};

/** The read that turns a record's target hids into the Bundle and Entity records they name. */
const POPULATED_TARGETS: RestApiQueryString = { populate: ["targetBundle", "targetEntity"] };

/** The names of a task's target and the field types of its entity, or why the registry could not read them. */
type TargetNames = { bundle: string; entity: string; fields?: Record<string, string> } | { refused: string };

/** A field's hid names its type: `Field__reference.<hex>` is a reference. None for another hid. */
function fieldTypeOfHid(hid: string): string | undefined {
    const type = hidType(hid);
    return typeFamilyOf(type) === FIELD_TYPE_ROOT ? typeMemberOf(type) : undefined;
}

/**
 * The type of each field of a populated Entity record, by the field's name: from the field's hid,
 * or from its definition when the entity holds one. A value that is neither is left out.
 */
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

/**
 * The name of a populated Bundle or Entity record. None for a bare hid (the record is gone, or the
 * app lacks the read right on its type), another type, a deleted record or a name no path takes.
 */
function nameOf(target: unknown, type: "Bundle" | "Entity"): string | undefined {
    if (!target || typeof target !== "object") return undefined;
    const record = target as Record<string, unknown>;
    if (!isHidOfType(record._hid, type) || record.deleted === true) return undefined;
    return isMachineName(record.name) ? record.name : undefined;
}

/** The target names of the record `hid`, read with both targets populated; its entity must be one of its bundle's. */
async function readTargetNames(source: ITaskSource, hid: string, options?: { tenant: null }): Promise<TargetNames> {
    const record = await source.getRaw<IAiTaskRecord>(hid, POPULATED_TARGETS, options);
    const bundle = nameOf(record.targetBundle, "Bundle");
    const entity = nameOf(record.targetEntity, "Entity");
    if (!bundle || !entity) {
        return { refused: "its target bundle or entity cannot be read (deleted, or the app lacks Bundle and Entity read)" };
    }
    if ((record.targetEntity as Record<string, unknown>).bundle !== (record.targetBundle as Record<string, unknown>)._hid) {
        return { refused: `its target entity ${entity} is not in its target bundle ${bundle}` };
    }
    return { bundle, entity, fields: fieldTypesOf(record.targetEntity as Record<string, unknown>) };
}

/**
 * The records as tool definitions with their target names, read once per target pair; a record
 * whose target cannot be named is left out with a warning. A record whose one kind is `workflow`
 * needs no target and no read: it is kept with its checked start, or left out with a warning.
 */
async function withTargetNames(source: ITaskSource, records: IAiTaskRecord[], options?: { tenant: null }): Promise<IAiTask[]> {
    const reads = new Map<string, Promise<TargetNames>>();
    const tasks = await Promise.all(records.map(async (record): Promise<IAiTask | undefined> => {
        const { targetBundle, targetEntity, ...rest } = record;
        if (choiceOf(record.kind) === "workflow") {
            const start = workflowStartOf(record.kind?.workflow);
            if ("refused" in start) {
                console.warn(`aiTask "${record.name}": ${start.refused} — skipped`);
                return undefined;
            }
            return { ...rest, start };
        }
        let names: TargetNames = { refused: "it has no target bundle and entity" };
        if (typeof targetBundle === "string" && typeof targetEntity === "string") {
            const pair = `${targetBundle} ${targetEntity}`;
            const read = reads.get(pair) ?? readTargetNames(source, record._hid, options);
            reads.set(pair, read);
            names = await read;
        }
        if ("refused" in names) {
            console.warn(`aiTask "${record.name}": ${names.refused} — skipped`);
            return undefined;
        }
        return { ...rest, targetBundle: names.bundle, targetEntity: names.entity, ...(names.fields ? { targetFields: names.fields } : {}) };
    }));
    return tasks.filter((task): task is IAiTask => task !== undefined);
}

// Task definitions change rarely but are read on every MCP request; a short
// cache keeps the per-request overhead at one content call every few seconds.
const CACHE_TTL_MS = 15_000;
// The tenant is the client's to name, so the number of cache keys is too.
const MAX_CACHED_TENANTS = 64;

/**
 * A registry reading through `source`, the app's own connector (the only content
 * the app touches under its own identity).
 */
export function createTaskRegistry(source: ITaskSource, now: () => number = Date.now): ITaskRegistry {
    const cache = new Map<string, { tasks: IAiTask[]; loadedAt: number }>();

    const read = async (options?: { tenant: null }) =>
        withTargetNames(source, (await source.listRaw<IAiTaskRecord>(BUNDLE, ENTITY, ENABLED_TASKS, options)).data, options);

    const remember = (key: string, tasks: IAiTask[]) => {
        const loadedAt = now();
        for (const [cachedKey, entry] of cache) {
            if (loadedAt - entry.loadedAt >= CACHE_TTL_MS) cache.delete(cachedKey);
        }
        if (cache.size >= MAX_CACHED_TENANTS) cache.clear();
        cache.set(key, { tasks, loadedAt });
    };

    return {
        async loadEnabled() {
            const tenant = currentTenant();
            const key = tenant ?? "";
            const cached = cache.get(key);
            if (cached && now() - cached.loadedAt < CACHE_TTL_MS) {
                return cached.tasks;
            }

            const tasks = (await Promise.all(tenant ? [read(), read({ tenant: null })] : [read()])).flat();
            remember(key, tasks);
            return tasks;
        },
    };
}
