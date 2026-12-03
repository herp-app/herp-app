import { McpServer, type RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type HerpConnect from "herp-connect";
import { errorResult, textResult } from "herp-mcp";
import { RECORD_META_FIELDS } from "herp-types";
import { isWorkflowTask, taskMode, type IAiContentTask, type IAiTask, type IAiWorkflowTask } from "./taskRegistry.js";
import { runCreateTask, runGetTask, runListTask, runSearchTask } from "./taskRunner.js";
import { runWorkflowTask } from "./workflowRunner.js";

/**
 * @file Builds the MCP server of the app. It gets one tool per enabled aiTask. A tool
 * runs with the connector it is given, so with the identity of the caller, and its inputs follow the
 * kind the block of the task chose. `visible` hides tools from a tool list. A task whose name cannot
 * be a tool name, or that holds no kind, is skipped. A create tool takes one parameter per input
 * field it can type from the target entity, and none for a system field herp sets itself. A workflow tool takes one parameter per input key of the
 * task and answers the id of the job it started. A create and a workflow tool refuse a key they do
 * not take (a strict input schema), so a call never writes with a value silently left out. Search,
 * list and get carry the read-only hint. A
 * failed call to herp comes back as a tool error with the core's own reason; the tool results come
 * from herp-mcp. A tool passes the signal of its call to the core calls it makes: the signal aborts
 * when the caller cancels the call or the server closes because the caller went away.
 */

/** A search, a list and a get change nothing. */
const READ_ONLY = { readOnlyHint: true };
/** A create adds a record and changes no other one. */
const ADDS_ONLY = { readOnlyHint: false, destructiveHint: false };
/** A workflow changes data, and what it changes or removes is the workflow's own matter. */
const STARTS_WORKFLOW = { readOnlyHint: false };

/**
 * The field types a create tool can take as a parameter: one case each in createParameterOf. The
 * task form offers only fields of these types as input fields (the option `fieldTypes` of the
 * field selector in config/fieldWidgets), and a spec keeps both lists the same.
 */
export const CREATE_PARAMETER_TYPES = ["string", "number", "boolean", "date", "dateOnly", "reference", "enumeration"] as const;

/**
 * The system fields every entity has and herp sets itself: who created and updated a record and
 * when, and the deleted mark. A create tool never takes them. herp would drop a sent author or
 * time without a word, and a sent deleted mark would make a record that is deleted from the start.
 */
const SYSTEM_FIELDS: ReadonlySet<string> = new Set([...Object.keys(RECORD_META_FIELDS), "deleted"]);

/**
 * The parameter of a create tool for a field of this type: text, number and yes/no as they are, a
 * date as ISO text, a day (dateOnly) as YYYY-MM-DD, a single reference as the hid of the record, an
 * enumeration as its key. Nothing
 * for a type the tool cannot take as one plain value (a list, a document, an asset, ...).
 */
function createParameterOf(field: string, type: string | undefined) {
    switch (type) {
        case "string":
            return z.string().describe(`Text for "${field}"`);
        case "number":
            return z.number().describe(`Number for "${field}"`);
        case "boolean":
            return z.boolean().describe(`true or false for "${field}"`);
        case "date":
            return z.string().describe(`Date for "${field}" as ISO 8601 text, e.g. 2026-01-31 or 2026-01-31T09:30:00Z`);
        case "dateOnly":
            return z.string().describe(`Day for "${field}" as YYYY-MM-DD, e.g. 2026-01-31`);
        case "reference":
            return z.string().describe(`The _hid of the record "${field}" points to`);
        case "enumeration":
            return z.string().describe(`The key of one allowed value of "${field}"`);
        default:
            return undefined;
    }
}

/**
 * The parameters of a create tool: one per input field the target entity has with a type the tool
 * can take. Models that fill every parameter send null for the unused ones, which counts as left
 * out. Another field is left out with a warning, a reserved name and a system field too.
 */
function createParametersOf(task: IAiContentTask, inputFields: string[]) {
    const parameters = new Map<string, z.ZodType<unknown>>();
    for (const field of inputFields) {
        if (parameters.has(field)) continue;
        if (field in Object.prototype) {
            console.warn(`aiTask "${task.name}": input field "${field}" is a reserved name — left out`);
            continue;
        }
        if (SYSTEM_FIELDS.has(field)) {
            console.warn(`aiTask "${task.name}": input field "${field}" is set by herp itself — left out`);
            continue;
        }
        const type = task.targetFields && Object.hasOwn(task.targetFields, field) ? task.targetFields[field] : undefined;
        const parameter = createParameterOf(field, type);
        if (!parameter) {
            console.warn(`aiTask "${task.name}": input field "${field}" ${type ? `of type ${type} cannot be a tool parameter` : `is no field of ${task.targetBundle}/${task.targetEntity}`} — left out`);
            continue;
        }
        parameters.set(field, parameter.nullish());
    }
    return parameters;
}

/** The user-facing server: one tool per enabled task, run with the caller's identity. */
export function buildUserServer(tasks: IAiTask[], connector: HerpConnect, visible?: ReadonlySet<string>): McpServer {
    const server = new McpServer({ name: "herp", version: "1.0.0" });
    const names = new Set<string>();

    for (const task of tasks) {
        // First of a name wins, the own tenant's come first; a second registerTool would throw.
        if (names.has(task.name)) continue;
        // The server keeps its tools in a plain object, so an inherited key reads as taken there too.
        if (task.name in Object.prototype) {
            console.warn(`aiTask "${task.name}": that name cannot be a tool name, skipped`);
            continue;
        }
        const tool = registerTask(server, task, connector);
        if (!tool) continue;
        names.add(task.name);
        // Hidden, not absent: a server whose tools are all hidden still answers tools/list.
        if (visible && !visible.has(task._hid)) tool.disable();
    }

    return server;
}

const NO_KIND = "no kind chosen (search, list, get, create or workflow) — skipped";

function registerTask(server: McpServer, task: IAiTask, connector: HerpConnect): RegisteredTool | undefined {
    return isWorkflowTask(task) ? registerWorkflowTask(server, task, connector) : registerContentTask(server, task, connector);
}

/**
 * The tool of a workflow task: one optional parameter per input key, as text, a number or yes/no
 * (the key has no type the tool could read). Any other key is refused before the start. Without
 * keys the tool takes no parameters: the whole input is optional then, because a client may leave
 * `arguments` out for such a tool, and a key is still refused.
 */
function registerWorkflowTask(server: McpServer, task: IAiWorkflowTask, connector: HerpConnect): RegisteredTool | undefined {
    const title = task.label ?? task.name;
    const mode = taskMode(task);
    if (mode?.kind !== "workflow") {
        console.warn(`aiTask "${task.name}": ${NO_KIND}`);
        return undefined;
    }
    const start = mode.start;
    const parameters = z.object(Object.fromEntries(
        start.inputFields.map((key) => [
            key,
            z.union([z.string(), z.number(), z.boolean()]).nullish().describe(`Value for "${key}"`),
        ]),
    )).strict();
    const inputSchema: z.ZodType<Record<string, unknown> | undefined> = start.inputFields.length > 0 ? parameters : parameters.optional();
    return server.registerTool(
        task.name,
        {
            title,
            description: task.description ?? title,
            annotations: STARTS_WORKFLOW,
            inputSchema,
        },
        async (input, extra) => {
            try {
                return textResult(await runWorkflowTask(connector, start, input ?? {}, extra.signal));
            } catch (error) {
                return errorResult(error);
            }
        },
    );
}

function registerContentTask(server: McpServer, task: IAiContentTask, connector: HerpConnect): RegisteredTool | undefined {
    const title = task.label ?? task.name;
    const description = task.description ?? title;
    const mode = taskMode(task);

    switch (mode?.kind) {
        case "search": {
            const search = mode.search;
            return server.registerTool(
                task.name,
                {
                    title,
                    description,
                    annotations: READ_ONLY,
                    inputSchema: {
                        query: z.string().min(1).describe("Free-text search, e.g. a name, number or topic"),
                    },
                },
                async ({ query }, extra) => {
                    try {
                        return textResult(await runSearchTask(connector, task, search, query, extra.signal));
                    } catch (error) {
                        return errorResult(error);
                    }
                },
            );
        }
        case "list": {
            const list = mode.list;
            const filterFields = list.filterFields ?? [];
            if (filterFields.length === 0) {
                console.warn(`aiTask "${task.name}": kind "list" needs at least one filter field — skipped`);
                return undefined;
            }
            // One named, optional parameter per allowed field: small models fill
            // named parameters reliably, free-form filter syntax they do not. Models
            // filling every parameter send null for the unused ones, which counts as left out.
            const inputSchema = Object.fromEntries(
                filterFields.map((field) => [
                    field,
                    z.union([z.string(), z.number(), z.boolean()]).nullish().describe(`Exact match on "${field}"`),
                ]),
            );
            return server.registerTool(
                task.name,
                {
                    title,
                    description: `${description} Provide at least one of: ${filterFields.join(", ")}.`,
                    annotations: READ_ONLY,
                    inputSchema,
                },
                async (filters, extra) => {
                    try {
                        return textResult(await runListTask(connector, task, list, filters as Record<string, unknown>, extra.signal));
                    } catch (error) {
                        return errorResult(error);
                    }
                },
            );
        }
        case "get":
            return server.registerTool(
                task.name,
                {
                    title,
                    description,
                    annotations: READ_ONLY,
                    inputSchema: {
                        hid: z.string().min(1).describe(`The _hid of the ${task.targetEntity} document to fetch`),
                    },
                },
                async ({ hid }, extra) => {
                    try {
                        return textResult(await runGetTask(connector, task, hid, extra.signal));
                    } catch (error) {
                        return errorResult(error);
                    }
                },
            );
        case "create": {
            const parameters = createParametersOf(task, mode.create.inputFields ?? []);
            if (parameters.size === 0) {
                console.warn(`aiTask "${task.name}": kind "create" needs at least one input field the tool can take — skipped`);
                return undefined;
            }
            // The runner checks against the same fields the tool offers, not against the stored list.
            const create = { inputFields: [...parameters.keys()] };
            return server.registerTool(
                task.name,
                {
                    title,
                    description: `${description} Set at least one of: ${create.inputFields.join(", ")}.`,
                    annotations: ADDS_ONLY,
                    // Strict: a field the tool does not take is refused, not dropped before the create.
                    inputSchema: z.object(Object.fromEntries(parameters)).strict(),
                },
                async (input, extra) => {
                    try {
                        return textResult(await runCreateTask(connector, task, create, input, extra.signal));
                    } catch (error) {
                        return errorResult(error);
                    }
                },
            );
        }
        default:
            console.warn(`aiTask "${task.name}": ${NO_KIND}`);
            return undefined;
    }
}
