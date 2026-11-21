import { describe, expect, it } from "@jest/globals";
import { buildOpenApi } from "./openapi.js";
import type { IEndpoint } from "./endpointRegistry.js";

/**
 * @file The OpenAPI document of the endpoints: one path per route an endpoint allows, schemas typed
 * from the target entity's field types, the api key as bearer, and the errors every route answers.
 * It also checks the two file routes of herp (upload and download), which are always listed and
 * point at the host root, not at the prefix. Their section keeps its own name, the upload has an
 * empty meta sample for Swagger UI, and its statuses match the refusals of herp.
 */

const orders: IEndpoint = {
    _hid: "Content__gateway__endpoint.6af3210e12a5b8a0c3e1f050",
    path: "orders",
    label: "Orders",
    description: "The shop's orders",
    allowedRoles: [],
    allowedUsers: [],
    mode: {
        kind: "data",
        bundle: "shop",
        entity: "order",
        fieldTypes: { number: "string", total: "number", paid: "boolean", placedAt: "date", customer: "reference", lines: "multiple" },
        operations: ["list", "get", "create", "update"],
        outputFields: ["number", "total", "customer", "unknownField"],
        inputFields: ["number", "paid"],
        filterFields: ["number"],
        resultLimit: 20,
    },
};

const checkout: IEndpoint = {
    _hid: "Content__gateway__endpoint.6af3210e12a5b8a0c3e1f051",
    path: "checkout",
    label: "Checkout",
    allowedRoles: [],
    allowedUsers: [],
    mode: { kind: "action", workflow: "Workflow.6af3210e12a5b8a0c3e1f052", inputFields: ["cart"] },
};

const doc = buildOpenApi([orders, checkout], { serverUrl: "/shop", version: "1.0.0" });

/** The file routes of herp, listed after the endpoints. */
const FILE_PATHS = ["/api/assets", "/api/assets/{hid}/blob"];

describe("buildOpenApi", () => {
    it("is an OpenAPI 3.1 document for the server it is served under, with the api key as bearer", () => {
        expect(doc.openapi).toBe("3.1.0");
        expect(doc.servers).toEqual([{ url: "/shop" }]);
        expect(doc.security).toEqual([{ apiKey: [] }]);
        expect(doc.components.securitySchemes.apiKey).toMatchObject({ type: "http", scheme: "bearer" });
    });

    it("lists the routes a data endpoint allows, with its filters and paging", () => {
        expect(Object.keys(doc.paths)).toEqual(["/orders", "/orders/{hid}", "/checkout", ...FILE_PATHS]);
        expect(Object.keys(doc.paths["/orders"])).toEqual(["get", "post"]);
        expect(Object.keys(doc.paths["/orders/{hid}"])).toEqual(["get", "patch"]);
        const list = doc.paths["/orders"].get;
        expect(list?.summary).toBe("List Orders");
        expect(list?.description).toBe("The shop's orders");
        expect(list?.parameters?.map((parameter) => parameter.name)).toEqual(["number", "limit", "offset"]);
        expect(list?.parameters?.find((parameter) => parameter.name === "limit")?.schema).toEqual({ type: "integer", minimum: 1, maximum: 20 });
    });

    it("leaves out the routes of operations an endpoint does not allow", () => {
        const readOnly = buildOpenApi([{ ...orders, mode: { ...orders.mode, operations: ["get"] } as IEndpoint["mode"] }], { serverUrl: "/shop", version: "1.0.0" });
        expect(Object.keys(readOnly.paths)).toEqual(["/orders/{hid}", ...FILE_PATHS]);
        expect(Object.keys(readOnly.paths["/orders/{hid}"])).toEqual(["get"]);
    });

    it("types the record and the input from the entity's fields", () => {
        expect(doc.components.schemas.OrdersRecord).toEqual({
            type: "object",
            properties: {
                _hid: { type: "string", description: "The record's id" },
                number: { type: "string" },
                total: { type: "number" },
                customer: { type: "string", description: "The hid of the referenced record" },
                unknownField: {},
            },
            required: ["_hid"],
        });
        expect(doc.components.schemas.OrdersInput).toEqual({
            type: "object",
            properties: { number: { type: "string" }, paid: { type: "boolean" } },
            additionalProperties: false,
        });
        expect(doc.paths["/orders"].post?.requestBody?.content["application/json"].schema).toEqual({ $ref: "#/components/schemas/OrdersInput" });
    });

    it("documents an asset field as the hid of an uploaded file", () => {
        const mode = { ...orders.mode, fieldTypes: { invoice: "asset", photos: "multiple" }, outputFields: ["invoice", "photos"], inputFields: ["invoice"] } as IEndpoint["mode"];
        const withFile = buildOpenApi([{ ...orders, mode }], { serverUrl: "/shop", version: "1.0.0" });
        const asset = { type: "string", description: "The _hid of an uploaded file (POST /api/assets)" };
        expect(withFile.components.schemas.OrdersRecord.properties?.invoice).toEqual(asset);
        expect(withFile.components.schemas.OrdersInput.properties?.invoice).toEqual(asset);
        // The registry knows only that a field is multiple, not what it holds, so a list of files stays an array.
        expect(withFile.components.schemas.OrdersRecord.properties?.photos).toEqual({ type: "array" });
    });

    it("documents an action as a POST answering 202 with the job id", () => {
        const action = doc.paths["/checkout"].post;
        expect(action?.summary).toBe("Checkout");
        expect(action?.responses["202"]).toMatchObject({ description: expect.stringContaining("job") });
        expect(action?.requestBody?.content["application/json"].schema).toEqual({ $ref: "#/components/schemas/CheckoutInput" });
        expect(doc.components.schemas.CheckoutInput).toEqual({ type: "object", properties: { cart: {} }, additionalProperties: false });
    });

    it("documents the errors every route answers", () => {
        expect(Object.keys(doc.paths["/orders/{hid}"].get?.responses ?? {})).toEqual(["200", "400", "401", "403", "404"]);
        expect(doc.components.schemas.Error).toEqual({ type: "object", properties: { message: { type: "string" } }, required: ["message"] });
    });
});

describe("the file routes in buildOpenApi", () => {
    const upload = doc.paths["/api/assets"]?.post;
    const download = doc.paths["/api/assets/{hid}/blob"]?.get;

    it("are always listed, also for a caller who may call no endpoint", () => {
        expect(Object.keys(buildOpenApi([], { serverUrl: "/shop", version: "1.0.0" }).paths)).toEqual(FILE_PATHS);
        expect(Object.keys(doc.paths["/api/assets"])).toEqual(["servers", "post"]);
        expect(Object.keys(doc.paths["/api/assets/{hid}/blob"])).toEqual(["servers", "get"]);
    });

    it("point at the host root, while the endpoints keep the prefix", () => {
        for (const path of FILE_PATHS) {
            expect(doc.paths[path].servers).toEqual([{ url: "/", description: expect.stringContaining("prefix") }]);
        }
        expect(doc.paths["/orders"].servers).toBeUndefined();
        expect(doc.servers).toEqual([{ url: "/shop" }]);
    });

    it("take the api key like every other route and stand under the tag herp files", () => {
        expect(doc.security).toEqual([{ apiKey: [] }]);
        for (const operation of [upload, download]) {
            expect(operation?.tags).toEqual(["herp files"]);
            // No security of their own: they take the document's, like the endpoints.
            expect(operation).not.toHaveProperty("security");
        }
    });

    it("keep their own section when an endpoint is labeled Files", () => {
        const files = buildOpenApi([{ ...orders, label: "Files" }], { serverUrl: "/shop", version: "1.0.0" });
        expect(files.paths["/orders"].get?.tags).toEqual(["Files"]);
        expect(files.paths["/api/assets"].post?.tags).not.toEqual(["Files"]);
        expect(files.paths["/api/assets/{hid}/blob"].get?.tags).not.toEqual(["Files"]);
    });

    it("document the upload as multipart with assetType and meta before file", () => {
        const schema = upload?.requestBody?.content["multipart/form-data"]?.schema;
        expect(upload?.requestBody?.required).toBe(true);
        expect(Object.keys(schema?.properties ?? {})).toEqual(["assetType", "meta", "file"]);
        expect(schema?.required).toEqual(["assetType", "file"]);
        expect(schema?.properties?.assetType).toMatchObject({ type: "string", description: expect.stringMatching(/hid of the asset type[\s\S]*before[\s\S]*file/) });
        expect(schema?.properties?.meta).toMatchObject({ type: "string", description: expect.stringContaining("JSON") });
        expect(schema?.properties?.file).toMatchObject({ type: "string", format: "binary" });
        expect(upload?.description).toMatch(/assetType[\s\S]*meta[\s\S]*before[\s\S]*file/);
    });

    it("give meta an empty sample, so Try it out does not send the text 'string' as meta", () => {
        // Swagger UI fills a field with its first example. herp skips an empty meta, but "string" is no JSON and fails.
        expect(upload?.requestBody?.content["multipart/form-data"]?.schema.properties?.meta?.examples).toEqual([""]);
    });

    it("answer the upload with the new asset and its _hid", () => {
        const answer = upload?.responses["200"]?.content?.["application/json"]?.schema;
        expect(answer?.properties?._hid).toMatchObject({ type: "string" });
        expect(answer?.required).toEqual(["_hid"]);
        expect(Object.keys(upload?.responses ?? {})).toEqual(["200", "400", "401", "403", "409", "413"]);
    });

    it("tell which refusal of the upload comes with which status", () => {
        // Meta that does not fit the fields of the asset type is a ValidationError in herp, so a 400.
        expect(upload?.responses["400"]?.description).toContain("meta");
        // A bad asset type hid and a file over the asset type's own limit are DataErrors, so a 409.
        expect(upload?.responses["409"]?.description).toMatch(/unknown asset type/);
        expect(upload?.responses["409"]?.description).toMatch(/size limit of the asset type/);
        // 413 is only the transport limit, not the limit of the asset type.
        expect(upload?.responses["413"]?.description).toMatch(/herp Cloud/);
        for (const status of ["400", "409", "413"]) {
            expect(upload?.responses[status]?.content).toEqual({ "application/json": { schema: { $ref: "#/components/schemas/Error" } } });
        }
    });

    it("document the download with its hid, an optional Range and the bytes as answer", () => {
        expect(download?.parameters?.map((parameter) => [parameter.name, parameter.in, parameter.required])).toEqual([["hid", "path", true], ["Range", "header", false]]);
        for (const status of ["200", "206"]) {
            expect(Object.keys(download?.responses[status]?.content ?? {})).toEqual(["application/octet-stream"]);
        }
        expect(Object.keys(download?.responses ?? {})).toEqual(["200", "206", "401", "403", "404", "416"]);
    });

    it("tells in the description of the document where files go", () => {
        expect(doc.info.description).toContain("/api/assets");
        expect(doc.info.description).toContain("herp files");
    });
});
