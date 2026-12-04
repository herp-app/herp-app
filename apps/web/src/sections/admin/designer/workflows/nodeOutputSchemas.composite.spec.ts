import { describe, expect, it } from "vitest";
import type { Node } from "reactflow";
import type { ISchema } from "herp-types";
import type { INodeTypeDescriptor, WorkflowNodeData } from "./workflowTypes";
import { DEFAULT_BRANCH, WORKFLOW_NODE_TYPE } from "./workflowMapping";
import { flattenOutputSchema, nodePublishedOutputFields } from "./nodeOutputSchemas";

/**
 * @file Specs of the composite fields (measure, dateRange) in the workflow output paths. The
 * composite table of herp-types says which field is a composite, so the conditions builder offers
 * its parts with their own types (range.start is a date) next to the field itself.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

const part = (name: string, fieldType: string) => ({
    _hid: `f.range.${name}`, type: "field", bundle: BUNDLE, fieldType, name, label: name, optional: true,
});

/** A dateRange field as the api sends it in an entity schema: with its parts in `fields`. */
const rangeField = {
    _hid: "f.range", type: "field", bundle: BUNDLE, fieldType: "dateRange", name: "range", label: "Range",
    fields: {
        startLocal: part("startLocal", "string"),
        endLocal: part("endLocal", "string"),
        allDay: part("allDay", "boolean"),
        timeZone: part("timeZone", "string"),
        start: part("start", "date"),
        end: part("end", "date"),
        seriesEnd: part("seriesEnd", "date"),
    },
};

const fetchDescriptor: INodeTypeDescriptor = {
    id: "workflow/data/fetch",
    group: "data",
    label: "Fetch content",
    branches: [DEFAULT_BRANCH],
    trigger: false,
    freeformInputs: false,
    compensable: false,
    container: false,
    outputSchema: {
        content: { _hid: "f.content", type: "field", bundle: BUNDLE, fieldType: "unknown", name: "content", label: "Content" },
    } as unknown as ISchema,
};

function fetchNode(config: Record<string, unknown>): Node<WorkflowNodeData> {
    return {
        id: "n1",
        type: WORKFLOW_NODE_TYPE,
        position: { x: 0, y: 0 },
        data: { descriptor: fetchDescriptor, config, inputs: {} },
    };
}

describe("flattenOutputSchema, composite fields", () => {
    it("keeps a nested dateRange pickable next to its parts", () => {
        const keys = flattenOutputSchema({
            values: { _hid: "f.values", type: "field", bundle: BUNDLE, fieldType: "document", name: "values", label: "Values", fields: { range: rangeField } },
        } as unknown as ISchema);
        expect(keys).toContainEqual({ key: "values.range", fieldType: "dateRange" });
        expect(keys).toContainEqual({ key: "values.range.start", fieldType: "date" });
        expect(keys).toContainEqual({ key: "values.range.end", fieldType: "date" });
    });

    it("still expands a measure", () => {
        const measure = {
            _hid: "f.width", type: "field", bundle: BUNDLE, fieldType: "measure", name: "width", label: "Width",
            fields: { amount: { ...part("amount", "number"), _hid: "f.width.amount" } },
        };
        const keys = flattenOutputSchema({
            values: { _hid: "f.values", type: "field", bundle: BUNDLE, fieldType: "document", name: "values", label: "Values", fields: { width: measure } },
        } as unknown as ISchema);
        expect(keys).toContainEqual({ key: "values.width.amount", fieldType: "number" });
    });
});

describe("nodePublishedOutputFields, dateRange of a fetched record", () => {
    const entitySchemas = { "planning/events": { range: rangeField } as unknown as ISchema };

    it("offers content.range.start and content.range.end as typed condition paths", () => {
        const fields = nodePublishedOutputFields(fetchNode({ bundle: "planning", entity: "events" }), entitySchemas);
        expect(fields).toContainEqual({ key: "content.range", fieldType: "dateRange" });
        expect(fields).toContainEqual({ key: "content.range.start", fieldType: "date" });
        expect(fields).toContainEqual({ key: "content.range.end", fieldType: "date" });
    });

    it("keeps the parts when the node populates references", () => {
        const fields = nodePublishedOutputFields(fetchNode({ bundle: "planning", entity: "events", populateLevel: 1 }), entitySchemas);
        expect(fields).toContainEqual({ key: "content.range.start", fieldType: "date" });
    });
});
