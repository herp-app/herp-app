import { describe, expect, it } from "@jest/globals";
import { buildOpenApi } from "./openapi.js";
import type { IEndpoint } from "./endpointRegistry.js";

/**
 * @file The OpenAPI document of the endpoints: one path per route an endpoint allows, schemas typed
 * from the target entity's field types, the api key as bearer, and the errors every route answers.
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

describe("buildOpenApi", () => {
    it("is an OpenAPI 3.1 document for the server it is served under, with the api key as bearer", () => {
        expect(doc.openapi).toBe("3.1.0");
        expect(doc.servers).toEqual([{ url: "/shop" }]);
        expect(doc.security).toEqual([{ apiKey: [] }]);
        expect(doc.components.securitySchemes.apiKey).toMatchObject({ type: "http", scheme: "bearer" });
    });

    it("lists the routes a data endpoint allows, with its filters and paging", () => {
        expect(Object.keys(doc.paths)).toEqual(["/orders", "/orders/{hid}", "/checkout"]);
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
        expect(Object.keys(readOnly.paths)).toEqual(["/orders/{hid}"]);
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
