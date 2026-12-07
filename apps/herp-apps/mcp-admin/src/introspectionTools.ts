import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type HerpConnect from "herp-connect";
import { errorResult, textResult, type ToolResult } from "herp-mcp";
import { CONFIG_CATALOG, catalogEntryOf, hidShapeOf, isHidOfEntry, type IConfigCatalogEntry } from "./configCatalog.js";

/**
 * @file The introspection tools of the admin server: they read the herp configuration and change
 * nothing. Every call runs on the caller's connector, so the role of the caller's api key decides
 * what comes back. A type must be in the config catalog and a hid must belong to its type, because
 * both go into a URL path. The list routes of the core answer in two shapes and not all of them
 * filter or page, so the list tool reads the whole list, reduces the rows, and filters and pages
 * here. The layout element schemas come as one object and are answered as they are. A node type
 * row keeps the flags that say where a node may sit (container, alwaysSuspends). A failed call to
 * herp comes back as a tool error with the core's own reason. The checks of
 * a type and of a hid, the readers of a list answer and of a bundle hid, and the answer wrapper are
 * exported, the write tools use the same ones.
 */

/** Every tool here only reads. */
const READ_ONLY = { readOnlyHint: true };

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

const TYPE_NAMES = CONFIG_CATALOG.map((entry) => entry.type).join(", ");

/** The `type` parameter every config tool takes. The allow-list check runs in the handler. */
export const typeParameter = z.string().describe(`The config type, one of: ${TYPE_NAMES}`);

/** A plain object out of an answer, or nothing for a list, a text or null. */
export function recordOf(value: unknown): Record<string, unknown> | undefined {
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

/** The catalog row of the type; throws the refusal for a type that is not in the allow-list. */
export function entryOf(type: string): IConfigCatalogEntry {
    const entry = catalogEntryOf(type);
    if (!entry) throw new Error(`Unknown config type ${JSON.stringify(type)}. Use one of: ${TYPE_NAMES}.`);
    return entry;
}

/** The path of one document; throws the refusal for a hid that is not one of the type, since it goes into the path. */
export function documentPathOf(entry: IConfigCatalogEntry, hid: string): string {
    if (!isHidOfEntry(entry, hid)) {
        throw new Error(`This is no hid of the type ${entry.type} (it must look like "${hidShapeOf(entry)}").`);
    }
    return `${entry.path}/${hid}`;
}

/** The answer of a GET on the caller's connector. */
async function read(connector: HerpConnect, path: string): Promise<unknown> {
    return (await connector.rest.get<unknown>(path)).data;
}

/** The rows of a list answer: the core answers a bare array on some routes and { data, length } on others. */
export function rowsOf(answer: unknown): unknown[] | undefined {
    if (Array.isArray(answer)) return answer;
    const data = recordOf(answer)?.data;
    return Array.isArray(data) ? data : undefined;
}

/** The hid of the bundle a document belongs to: stored as a hid, or populated as the bundle itself. */
export function bundleHidOf(value: unknown): string | undefined {
    if (typeof value === "string") return value;
    const hid = recordOf(value)?._hid;
    return typeof hid === "string" ? hid : undefined;
}

/** One row of the list tool: what is needed to pick a document, not the document. */
interface IConfigRow {
    _hid?: unknown;
    name?: unknown;
    label?: unknown;
    bundle?: string;
}

function reducedRow(document: Record<string, unknown>): IConfigRow {
    const bundle = bundleHidOf(document.bundle);
    return {
        ...(document._hid !== undefined ? { _hid: document._hid } : {}),
        ...(document.name !== undefined ? { name: document.name } : {}),
        ...(document.label !== undefined ? { label: document.label } : {}),
        ...(bundle !== undefined ? { bundle } : {}),
    };
}

/** The reduced rows of a type, filtered by bundle and paged here. `length` counts the rows after the filter. */
async function listConfig(connector: HerpConnect, type: string, bundle?: string | null, limit?: number | null, skip?: number | null) {
    const entry = entryOf(type);
    const rows = rowsOf(await read(connector, entry.path));
    if (!rows) throw new Error(`herp answered no list for ${entry.type}.`);

    const reduced = rows.map(recordOf).filter((row) => row !== undefined).map(reducedRow);
    const filtered = bundle ? reduced.filter((row) => row.bundle === bundle) : reduced;
    const from = skip ?? 0;
    const count = limit ?? DEFAULT_LIMIT;
    return { data: filtered.slice(from, from + count), length: filtered.length, limit: count, skip: from };
}

/** One config document, whole. */
async function getConfig(connector: HerpConnect, type: string, hid: string) {
    const entry = entryOf(type);
    return read(connector, documentPathOf(entry, hid));
}

/** Why a type has no schema to read, with the tool that helps instead. */
function noSchemaText(entry: IConfigCatalogEntry): string {
    switch (entry.type) {
        case "field":
            return "The type field has no schema of its own. Each field type brings its schema: use list_field_types.";
        case "fieldWidget":
            return "The type fieldWidget has no schema of its own. Each widget type brings its configuration schema: use list_widget_types.";
        default:
            return `The type ${entry.type} has no schema, it can only be read.`;
    }
}

/** The schema of a config type: the `schema` part of the core's answer, without the filter schema. */
async function getConfigSchema(connector: HerpConnect, type: string) {
    const entry = entryOf(type);
    if (!entry.schemaPath) throw new Error(noSchemaText(entry));
    const schema = recordOf(await read(connector, entry.schemaPath))?.schema;
    if (schema === undefined || schema === null) throw new Error(`herp answered no schema for ${entry.type}.`);
    return schema;
}

/** The rows of a route that lists types, as herp gives them. */
async function listRows(connector: HerpConnect, path: string, what: string) {
    const rows = rowsOf(await read(connector, path));
    if (!rows) throw new Error(`herp answered no list of ${what}.`);
    return rows;
}

const LAYOUT_ELEMENT_SCHEMAS_PATH = "/layouts/element-schemas";

/** The settings schemas of the parts of a layout: one object with a schema per part. */
async function getLayoutElementSchemas(connector: HerpConnect) {
    const schemas = recordOf(await read(connector, LAYOUT_ELEMENT_SCHEMAS_PATH));
    if (!schemas) throw new Error("herp answered no layout element schemas.");
    return schemas;
}

const NODE_TYPES_PATH = "/workflows/nodeTypes";

/**
 * The keys of a node type that tell what it is and where it may sit: `container` marks a loop,
 * `alwaysSuspends` a node that cannot sit inside one. The schemas stay in get_workflow_node_type.
 */
const NODE_TYPE_ROW_KEYS = ["id", "group", "subGroup", "label", "description", "trigger", "container", "alwaysSuspends"] as const;

async function nodeTypesOf(connector: HerpConnect): Promise<Array<Record<string, unknown>>> {
    return (await listRows(connector, NODE_TYPES_PATH, "workflow node types")).map(recordOf).filter((row) => row !== undefined);
}

async function listNodeTypes(connector: HerpConnect) {
    return (await nodeTypesOf(connector)).map((nodeType) =>
        Object.fromEntries(NODE_TYPE_ROW_KEYS.filter((key) => nodeType[key] !== undefined).map((key) => [key, nodeType[key]])),
    );
}

/** One node type, whole. The id is looked up in the list and never goes into a path. */
async function getNodeType(connector: HerpConnect, id: string) {
    const nodeType = (await nodeTypesOf(connector)).find((row) => row.id === id);
    if (!nodeType) throw new Error(`herp knows no workflow node type ${JSON.stringify(id)}. Use list_workflow_node_types.`);
    return nodeType;
}

/** Runs a tool and answers its data as text, or a failure as a tool error. */
export async function answer(run: () => unknown): Promise<ToolResult> {
    try {
        return textResult(await run());
    } catch (error) {
        return errorResult(error);
    }
}

/** Puts the read-only tools on the server. They run on the given connector, as its caller. */
export function registerIntrospectionTools(server: McpServer, connector: HerpConnect): void {
    server.registerTool(
        "list_config_types",
        {
            title: "List config types",
            description: "Lists the herp configuration types these tools know, with the hid prefix of each and whether it has a schema, can be created and updated, and can be deleted.",
            annotations: READ_ONLY,
        },
        () => answer(() => CONFIG_CATALOG.map((entry) => ({
            type: entry.type,
            hidPrefix: entry.prefix,
            schema: entry.schemaPath !== undefined,
            write: entry.write,
            delete: entry.remove,
        }))),
    );

    server.registerTool(
        "list_config",
        {
            title: "List config documents",
            description: "Lists the documents of one config type as short rows (_hid, name, label, bundle). Use get_config for a whole document.",
            annotations: READ_ONLY,
            inputSchema: {
                type: typeParameter,
                bundle: z.string().nullish().describe("Only documents of this bundle, given as the bundle's _hid (Bundle.<id>)"),
                limit: z.number().int().min(1).max(MAX_LIMIT).nullish().describe(`How many rows to return, ${DEFAULT_LIMIT} by default, at most ${MAX_LIMIT}`),
                skip: z.number().int().min(0).nullish().describe("How many rows to skip, for the next page"),
            },
        },
        ({ type, bundle, limit, skip }) => answer(() => listConfig(connector, type, bundle, limit, skip)),
    );

    server.registerTool(
        "get_config",
        {
            title: "Get a config document",
            description: "Reads one config document whole, by its type and _hid.",
            annotations: READ_ONLY,
            inputSchema: {
                type: typeParameter,
                hid: z.string().describe("The _hid of the document, e.g. Entity.<id> or Field__string.<id>"),
            },
        },
        ({ type, hid }) => answer(() => getConfig(connector, type, hid)),
    );

    server.registerTool(
        "get_config_schema",
        {
            title: "Get the schema of a config type",
            description: "Reads the schema of one config type: the keys a document of that type has. Fields and field widgets have none of their own, see list_field_types and list_widget_types.",
            annotations: READ_ONLY,
            inputSchema: { type: typeParameter },
        },
        ({ type }) => answer(() => getConfigSchema(connector, type)),
    );

    server.registerTool(
        "list_field_types",
        {
            title: "List field types",
            description: "Lists the field types herp has, each with the schema a field of that type takes.",
            annotations: READ_ONLY,
        },
        () => answer(() => listRows(connector, "/fields/types", "field types")),
    );

    server.registerTool(
        "list_widget_types",
        {
            title: "List field widget types",
            description: "Lists the field widget types herp has, each with the field types it fits and its configuration schema.",
            annotations: READ_ONLY,
        },
        () => answer(() => listRows(connector, "/fieldWidgets/types", "field widget types")),
    );

    server.registerTool(
        "get_layout_element_schemas",
        {
            title: "Get layout element schemas",
            description: "Reads the settings schemas of the parts of a layout: fieldset, wrapper, page area, the presentation keys of a slot, and the sidebar rail. What sits in a slot (field, badge, workflow actions and the others) is not here, it is in the schema of a form and of a display (get_config_schema).",
            annotations: READ_ONLY,
        },
        () => answer(() => getLayoutElementSchemas(connector)),
    );

    server.registerTool(
        "list_workflow_node_types",
        {
            title: "List workflow node types",
            description: "Lists the node types a workflow can use as short rows (id, group, label, description, trigger, container, alwaysSuspends). Use get_workflow_node_type for the schemas of one.",
            annotations: READ_ONLY,
        },
        () => answer(() => listNodeTypes(connector)),
    );

    server.registerTool(
        "get_workflow_node_type",
        {
            title: "Get a workflow node type",
            description: "Reads one workflow node type whole, with its configuration, input and output schema.",
            annotations: READ_ONLY,
            inputSchema: { id: z.string().describe("The id of the node type, e.g. workflow/logic/if") },
        },
        ({ id }) => answer(() => getNodeType(connector, id)),
    );
}
