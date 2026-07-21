import type { IField } from "../../../fields/Field.js";
import type { ISchema } from "../../../schemas/ISchema.js";
import type { INodeTypeDescriptor } from "../NodeType.js";
import NodeTypeService from "../NodeTypeService.js";
import { field } from "./nodeFields.js";

/**
 * Regression: node descriptor schemas are fed straight into the web's <Form>
 * (WorkflowSidebarNodeEdit), whose widgets dereference `_hid` unconditionally
 * and use it as the React key. Every field must therefore ship a `_hid`, and
 * the hid must be STABLE across requests / registry re-inits — a random hid
 * per describe() would remount every form widget on each descriptor reload.
 */

/** Recursively collect `path → _hid` for every field of a schema, following
 *  nested `fields` (document) and object-shaped `items` (multiple). */
function collectHids(schema: ISchema | undefined, prefix: string, out: Map<string, string | undefined>): void {
    if (!schema) return;
    for (const [name, fieldDef] of Object.entries(schema)) {
        const path = `${prefix}.${name}`;
        const hid = fieldDef._hid;
        out.set(path, typeof hid === "string" ? hid : hid === undefined ? undefined : String(hid));
        const fields = (fieldDef as { fields?: unknown }).fields;
        if (fields && typeof fields === "object" && !Array.isArray(fields)) {
            collectHids(fields as ISchema, path, out);
        }
        const items = (fieldDef as { items?: unknown }).items;
        // `items` is an IField for multiple fields, but a plain value map for
        // enumerations — only recurse into field-shaped items.
        if (items && typeof items === "object" && !Array.isArray(items) && "fieldType" in items) {
            collectHids({ items: items as IField }, path, out);
        }
    }
}

function descriptorHids(descriptors: INodeTypeDescriptor[]): Map<string, string | undefined> {
    const out = new Map<string, string | undefined>();
    for (const descriptor of descriptors) {
        collectHids(descriptor.configurationSchema, `${descriptor.id}#configuration`, out);
        collectHids(descriptor.inputSchema, `${descriptor.id}#input`, out);
        collectHids(descriptor.outputSchema, `${descriptor.id}#output`, out);
    }
    return out;
}

function initRegistry(): NodeTypeService {
    const service = NodeTypeService.getInstance();
    service.clear();
    service.init();
    return service;
}

describe("nodeFields / node type descriptor hids", () => {

    afterAll(() => {
        NodeTypeService.getInstance().clear();
    });

    it("field() emits a stable name-derived _hid that extras can override", () => {
        const built = field("conditions", "unknown", "Conditions");
        expect(built._hid).toBe("workflowNodeField.conditions");
        expect(built.name).toBe("conditions");
        expect(built.fieldType).toBe("unknown");

        const overridden = field("conditions", "unknown", "Conditions", { _hid: "custom.hid" });
        expect(overridden._hid).toBe("custom.hid");
    });

    it("every descriptor schema field ships a non-empty string _hid", () => {
        const service = initRegistry();
        const hids = descriptorHids(service.getNodeTypeDescriptors());

        expect(hids.size).toBeGreaterThan(0);
        for (const [path, hid] of hids) {
            expect({ path, hid: typeof hid }).toEqual({ path, hid: "string" });
            expect(hid?.length ?? 0).toBeGreaterThan(0);
        }
    });

    it("field hids are unique within each individual schema", () => {
        const service = initRegistry();
        for (const descriptor of service.getNodeTypeDescriptors()) {
            for (const [kind, schema] of [
                ["configuration", descriptor.configurationSchema],
                ["input", descriptor.inputSchema],
                ["output", descriptor.outputSchema],
            ] as Array<[string, ISchema | undefined]>) {
                const hids = new Map<string, string | undefined>();
                collectHids(schema, `${descriptor.id}#${kind}`, hids);
                const values = [...hids.values()];
                expect(new Set(values).size).toBe(values.length);
            }
        }
    });

    it("bundle/entity binding config fields are reference fields storing the NAME via valueKey", () => {
        const service = initRegistry();
        const byId = new Map(service.getNodeTypeDescriptors().map(d => [d.id, d]));

        const boundNodeTypes = [
            "workflow/data/create",
            "workflow/data/update",
            "workflow/data/delete",
            "workflow/data/fetch",
            "workflow/trigger/contentEvent",
            "workflow/trigger/scheduledQuery",
        ];

        for (const nodeTypeId of boundNodeTypes) {
            const configuration = byId.get(nodeTypeId)?.configurationSchema;
            for (const [name, referenceType] of [["bundle", "Bundle"], ["entity", "Entity"]] as const) {
                const bindingField = configuration?.[name];
                // The designer renders the STANDARD reference widget for these;
                // `valueKey: "name"` keeps the stored value the plain NAME the
                // engine / write-time validation / NodeEditContext consumers use.
                expect({ nodeTypeId, name, fieldType: bindingField?.fieldType }).toEqual({ nodeTypeId, name, fieldType: "reference" });
                expect(bindingField?.reference).toEqual({ type: referenceType });
                expect(bindingField?.options).toEqual({ valueKey: "name" });
            }
        }

        // Trigger OUTPUTS publish the resolved names as plain strings — they
        // are values, not bindings, and must stay string fields.
        expect(byId.get("workflow/trigger/contentEvent")?.outputSchema?.bundle?.fieldType).toBe("string");
        expect(byId.get("workflow/trigger/scheduledQuery")?.outputSchema?.entity?.fieldType).toBe("string");
    });

    it("entity-filter descriptor fields carry fieldType `filter` (designer filter builder)", () => {
        const service = initRegistry();
        const byId = new Map(service.getNodeTypeDescriptors().map(d => [d.id, d]));

        const fetchFilter = byId.get("workflow/data/fetch")?.inputSchema?.filter;
        expect(fetchFilter?.fieldType).toBe("filter");

        const scheduledConditions = byId.get("workflow/trigger/scheduledQuery")?.configurationSchema?.conditions;
        expect(scheduledConditions?.fieldType).toBe("filter");
    });

    it("getNodeTypeDescriptors returns identical _hids across two registry inits", () => {
        const first = descriptorHids(initRegistry().getNodeTypeDescriptors());
        // Re-init constructs fresh node instances — a per-instance random
        // hid (e.g. `new HerpId("Field")`) would diverge here.
        const second = descriptorHids(initRegistry().getNodeTypeDescriptors());

        expect(Object.fromEntries(second)).toEqual(Object.fromEntries(first));
    });
});
