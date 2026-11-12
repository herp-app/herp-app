import type { IActionEndpointMode, IDataEndpointMode, IEndpoint } from "./endpointRegistry.js";

/**
 * @file The OpenAPI 3.1 document of the endpoints. A data endpoint documents the routes of the
 * operations it allows (list and create on `/<path>`, get and update on `/<path>/{hid}`), an action
 * endpoint its `POST /<path>`. The record and input schemas are typed from the field types of the
 * target entity; a field of unknown type is documented without a type. Every route takes the herp
 * api key as bearer and answers its errors as `{ message }`. The server is where the document is
 * served: the public prefix through herp Cloud, the app's api path in herp.
 */

export type JsonSchema = {
    type?: string;
    format?: string;
    description?: string;
    properties?: Record<string, JsonSchema>;
    items?: JsonSchema;
    required?: string[];
    additionalProperties?: boolean;
    minimum?: number;
    maximum?: number;
    $ref?: string;
};

export interface IOpenApiParameter {
    name: string;
    in: "query" | "path";
    required?: boolean;
    description?: string;
    schema: JsonSchema;
}

export interface IOpenApiResponse {
    description: string;
    content?: Record<string, { schema: JsonSchema }>;
}

export interface IOpenApiOperation {
    operationId: string;
    summary: string;
    description?: string;
    tags: string[];
    parameters?: IOpenApiParameter[];
    requestBody?: { required: boolean; content: Record<string, { schema: JsonSchema }> };
    responses: Record<string, IOpenApiResponse>;
}

export type OpenApiPathItem = Partial<Record<"get" | "post" | "patch", IOpenApiOperation>>;

export interface IOpenApiDocument {
    openapi: "3.1.0";
    info: { title: string; version: string; description: string };
    servers: Array<{ url: string }>;
    security: Array<Record<string, string[]>>;
    paths: Record<string, OpenApiPathItem>;
    components: {
        securitySchemes: Record<string, { type: "http"; scheme: "bearer"; description: string }>;
        schemas: Record<string, JsonSchema>;
    };
}

export interface IOpenApiOptions {
    /** Where the routes are served, e.g. `/shop` through herp Cloud or `/apps/<app>/api` in herp. */
    serverUrl: string;
    /** The gateway's version. */
    version: string;
}

/** The schema of a stored value of a field type; unknown types are documented without a type. */
function schemaOfType(type: string | undefined): JsonSchema {
    switch (type) {
        case "string":
        case "enumeration":
            return { type: "string" };
        case "number":
            return { type: "number" };
        case "boolean":
            return { type: "boolean" };
        case "date":
            return { type: "string", format: "date-time" };
        case "reference":
            return { type: "string", description: "The hid of the referenced record" };
        case "multiple":
            return { type: "array" };
        case "document":
        case "block":
        case "keyValue":
            return { type: "object" };
        default:
            return {};
    }
}

/** `order-items` as `OrderItems`, the base of an endpoint's schema names. */
function schemaBase(path: string): string {
    return path.split("-").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("");
}

const ref = (name: string): JsonSchema => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: JsonSchema) => ({ "application/json": { schema } });

const ERRORS: Record<string, IOpenApiResponse> = {
    "400": { description: "The request is malformed: an unknown parameter or field, or a bad value", content: json(ref("Error")) },
    "401": { description: "No valid api key", content: json(ref("Error")) },
    "403": { description: "The key's user may not call this endpoint, or lacks the rights in herp", content: json(ref("Error")) },
};
const NOT_FOUND: IOpenApiResponse = { description: "No such record", content: json(ref("Error")) };

function inputSchema(fields: string[], fieldTypes: Readonly<Record<string, string>> | undefined): JsonSchema {
    return {
        type: "object",
        properties: Object.fromEntries(fields.map((field) => [field, schemaOfType(fieldTypes?.[field])])),
        additionalProperties: false,
    };
}

function recordSchema(mode: IDataEndpointMode): JsonSchema {
    const fields = mode.outputFields.length > 0 ? mode.outputFields : Object.keys(mode.fieldTypes ?? {});
    return {
        type: "object",
        properties: {
            _hid: { type: "string", description: "The record's id" },
            ...Object.fromEntries(fields.filter((field) => field !== "_hid").map((field) => [field, schemaOfType(mode.fieldTypes?.[field])])),
        },
        required: ["_hid"],
    };
}

function addData(document: IOpenApiDocument, endpoint: IEndpoint, mode: IDataEndpointMode): void {
    const base = schemaBase(endpoint.path);
    const record = `${base}Record`;
    const input = `${base}Input`;
    const tags = [endpoint.label];
    const describe = endpoint.description !== undefined ? { description: endpoint.description } : {};
    const hid: IOpenApiParameter = { name: "hid", in: "path", required: true, description: "The record's id", schema: { type: "string" } };
    document.components.schemas[record] = recordSchema(mode);
    if (mode.operations.includes("create") || mode.operations.includes("update")) {
        document.components.schemas[input] = inputSchema(mode.inputFields, mode.fieldTypes);
    }

    const collection: OpenApiPathItem = {};
    if (mode.operations.includes("list")) {
        collection.get = {
            operationId: `list${base}`,
            summary: `List ${endpoint.label}`,
            ...describe,
            tags,
            parameters: [
                ...mode.filterFields.map((field): IOpenApiParameter => ({ name: field, in: "query", description: "Exact match", schema: schemaOfType(mode.fieldTypes?.[field]) })),
                { name: "limit", in: "query", description: "How many records at most", schema: { type: "integer", minimum: 1, maximum: mode.resultLimit } },
                { name: "offset", in: "query", description: "How many records to skip", schema: { type: "integer", minimum: 0 } },
            ],
            responses: {
                "200": {
                    description: "The records and how many match in all",
                    content: json({ type: "object", properties: { data: { type: "array", items: ref(record) }, length: { type: "integer" } }, required: ["data", "length"] }),
                },
                ...ERRORS,
            },
        };
    }
    if (mode.operations.includes("create")) {
        collection.post = {
            operationId: `create${base}`,
            summary: `Create ${endpoint.label}`,
            ...describe,
            tags,
            requestBody: { required: true, content: json(ref(input)) },
            responses: { "201": { description: "The created record", content: json(ref(record)) }, ...ERRORS },
        };
    }

    const item: OpenApiPathItem = {};
    if (mode.operations.includes("get")) {
        item.get = {
            operationId: `get${base}`,
            summary: `Get ${endpoint.label}`,
            ...describe,
            tags,
            parameters: [hid],
            responses: { "200": { description: "The record", content: json(ref(record)) }, ...ERRORS, "404": NOT_FOUND },
        };
    }
    if (mode.operations.includes("update")) {
        item.patch = {
            operationId: `update${base}`,
            summary: `Update ${endpoint.label}`,
            ...describe,
            tags,
            parameters: [hid],
            requestBody: { required: true, content: json(ref(input)) },
            responses: { "200": { description: "The changed record", content: json(ref(record)) }, ...ERRORS, "404": NOT_FOUND },
        };
    }

    if (Object.keys(collection).length > 0) document.paths[`/${endpoint.path}`] = collection;
    if (Object.keys(item).length > 0) document.paths[`/${endpoint.path}/{hid}`] = item;
}

function addAction(document: IOpenApiDocument, endpoint: IEndpoint, mode: IActionEndpointMode): void {
    const base = schemaBase(endpoint.path);
    const input = `${base}Input`;
    document.components.schemas[input] = mode.inputFields.length > 0 ? inputSchema(mode.inputFields, undefined) : { type: "object" };
    document.paths[`/${endpoint.path}`] = {
        post: {
            operationId: `run${base}`,
            summary: endpoint.label,
            ...(endpoint.description !== undefined ? { description: endpoint.description } : {}),
            tags: [endpoint.label],
            requestBody: { required: false, content: json(ref(input)) },
            responses: {
                "202": {
                    description: "The workflow started; the answer names its job",
                    content: json({ type: "object", properties: { jobId: { type: "string" } }, required: ["jobId"] }),
                },
                ...ERRORS,
                "409": { description: "The workflow is running and takes no second start now", content: json(ref("Error")) },
            },
        },
    };
}

export function buildOpenApi(endpoints: IEndpoint[], options: IOpenApiOptions): IOpenApiDocument {
    const document: IOpenApiDocument = {
        openapi: "3.1.0",
        info: {
            title: "herp API",
            version: options.version,
            description: "The endpoints this herp installation publishes. Every request authenticates with a herp api key and runs with the rights of the key's user.",
        },
        servers: [{ url: options.serverUrl }],
        security: [{ apiKey: [] }],
        paths: {},
        components: {
            securitySchemes: {
                apiKey: { type: "http", scheme: "bearer", description: "A herp api key as <keyId>.<secret>" },
            },
            schemas: {
                Error: { type: "object", properties: { message: { type: "string" } }, required: ["message"] },
            },
        },
    };
    for (const endpoint of endpoints) {
        if (endpoint.mode.kind === "data") {
            addData(document, endpoint, endpoint.mode);
        } else {
            addAction(document, endpoint, endpoint.mode);
        }
    }
    return document;
}
