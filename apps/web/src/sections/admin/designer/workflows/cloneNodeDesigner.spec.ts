import { describe, it, expect } from "vitest";
import type { Node } from "reactflow";
import type { ISchema } from "herp-types";
import { WORKFLOW_NODE_TYPES } from "herp-types";
import type { INodeTypeDescriptor, WorkflowNodeData } from "./workflowTypes";
import { DEFAULT_BRANCH, WORKFLOW_NODE_TYPE } from "./workflowMapping";
import { nodeOutputFields, nodePublishedOutputFields } from "./nodeOutputSchemas";
import { contentInputKeyOf, nodeTypeBehavior } from "./nodeTypeBehaviors";

/**
 * @file Designer behavior of the Clone data node: entity-bound with the update-mode entity content
 * form on its `set` input (Create/Update keep `content`), and its design-time output shapes — the
 * clone's `content` without record hid, system fields, create-assigned serials/hids and backwards
 * references, the original under `source`.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

const cloneDescriptor: INodeTypeDescriptor = {
    id: WORKFLOW_NODE_TYPES.clone,
    group: "data",
    label: "Clone data",
    branches: [DEFAULT_BRANCH],
    trigger: false,
    freeformInputs: false,
    compensable: false,
    container: false,
    outputSchema: {
        content: { _hid: "f.content", type: "field", bundle: BUNDLE, fieldType: "unknown", name: "content", label: "Clone" },
        source: { _hid: "f.source", type: "field", bundle: BUNDLE, fieldType: "unknown", name: "source", label: "Source" },
    } as unknown as ISchema,
};

const entitySchemas: Record<string, ISchema> = {
    "sales/orders": {
        customer: { _hid: "f.customer", type: "field", bundle: BUNDLE, fieldType: "string", name: "customer", label: "Customer" },
        quantity: { _hid: "f.quantity", type: "field", bundle: BUNDLE, fieldType: "number", name: "quantity", label: "Quantity" },
    } as unknown as ISchema,
};

function cloneNode(config: Record<string, unknown>): Node<WorkflowNodeData> {
    return {
        id: "c1",
        type: WORKFLOW_NODE_TYPE,
        position: { x: 0, y: 0 },
        data: { descriptor: cloneDescriptor, config, inputs: {} },
    };
}

describe("Clone node designer behavior", () => {
    it("is entity-bound and edits `set` with the update-mode content form", () => {
        expect(nodeTypeBehavior(WORKFLOW_NODE_TYPES.clone)).toMatchObject({ entityBound: true, contentEditMode: "update" });
        expect(contentInputKeyOf(WORKFLOW_NODE_TYPES.clone)).toBe("set");
        // Create/Update keep the default key, nodes without a content form have none.
        expect(contentInputKeyOf(WORKFLOW_NODE_TYPES.create)).toBe("content");
        expect(contentInputKeyOf(WORKFLOW_NODE_TYPES.update)).toBe("content");
        expect(contentInputKeyOf(WORKFLOW_NODE_TYPES.fetch)).toBeUndefined();
        expect(contentInputKeyOf(undefined)).toBeUndefined();
    });

    it("publishes the clone without identity and system fields, the source with them", () => {
        const node = cloneNode({ bundle: "sales", entity: "orders" });
        expect(nodePublishedOutputFields(node, entitySchemas)).toEqual([
            { key: "content.customer", fieldType: "string" },
            { key: "content.quantity", fieldType: "number" },
            { key: "source._hid", fieldType: "hid" },
            { key: "source.customer", fieldType: "string" },
            { key: "source.quantity", fieldType: "number" },
            { key: "source.createdBy", fieldType: "hid" },
            { key: "source.createdAt", fieldType: "date" },
            { key: "source.updatedBy", fieldType: "hid" },
            { key: "source.updatedAt", fieldType: "date" },
        ]);
        // The source's hid carries the entity's content type (reference-input compatibility).
        const source = nodeOutputFields(node, { entitySchemas }).source as { fields?: Record<string, { idType?: string }> };
        expect(source.fields?._hid?.idType).toBe("Content__sales__orders");
    });

    it("leaves what the create path assigns and backwards references out of the clone", () => {
        const withAssigned: Record<string, ISchema> = {
            "sales/offers": {
                title: { _hid: "f.title", type: "field", bundle: BUNDLE, fieldType: "string", name: "title", label: "Title" },
                number: { _hid: "f.number", type: "field", bundle: BUNDLE, fieldType: "serial", name: "number", label: "Number", format: "{{index(offer;5)}}" },
                note: { _hid: "f.note", type: "field", bundle: BUNDLE, fieldType: "serial", name: "note", label: "Note", format: "x", optional: true },
                orders: { _hid: "f.orders", type: "field", bundle: BUNDLE, fieldType: "referenceBackwards", name: "orders", label: "Orders" },
            } as unknown as ISchema,
        };
        const keys = nodePublishedOutputFields(cloneNode({ bundle: "sales", entity: "offers" }), withAssigned).map(f => f.key);
        expect(keys.filter(key => key.startsWith("content."))).toEqual(["content.title", "content.note"]);
        // The source is the record as read — it still has them.
        expect(keys).toEqual(expect.arrayContaining(["source.number", "source.orders"]));
    });

    it("falls back to the declared outputs without a binding or schema", () => {
        expect(nodePublishedOutputFields(cloneNode({}), entitySchemas)).toEqual([
            { key: "content", fieldType: "unknown" },
            { key: "source", fieldType: "unknown" },
        ]);
        expect(nodePublishedOutputFields(cloneNode({ bundle: "sales", entity: "orders" }))).toEqual([
            { key: "content", fieldType: "unknown" },
            { key: "source", fieldType: "unknown" },
        ]);
    });
});
