import type { IField, ISchema } from "herp-types";

/**
 * @file Schema fixtures shared by the bindings widget specs: the calculator's calculation (groups
 * of block lists), a routing with a list of step blocks, a record with a single step block, and a
 * list of routings whose items carry their own bindings.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

export function fieldOf(fieldType: string, name: string, label: string, extra: Record<string, unknown> = {}): IField {
    return { _hid: `Field__${fieldType}.${name}`, type: "field", bundle: BUNDLE, fieldType, name, label, ...extra } as IField;
}

const size = fieldOf("document", "size", "Size", {
    fields: {
        width: fieldOf("number", "width", "Width"),
        height: fieldOf("number", "height", "Height"),
        bleeding: fieldOf("document", "bleeding", "Bleeding", { fields: { top: fieldOf("number", "top", "Top") } }),
    },
});
const material = fieldOf("document", "material", "Material", {
    fields: {
        material: fieldOf("reference", "material", "Material", { reference: { type: "Content__masterdata__productVariant" } }),
        equip: fieldOf("multiple", "equip", "Equipment", { items: fieldOf("string", "equipItem", "Equipment") }),
    },
});
const calculationBlock = fieldOf("block", "calculationBlock", "Block", { fields: { size, material } });

export const calculationSchema: ISchema = {
    calculationBlocks: fieldOf("multiple", "calculationBlocksGroups", "Calculation Blocks Group", {
        options: { stableItemIds: true },
        items: fieldOf("document", "calculationBlocksGroup", "Calculation Block Group", {
            fields: {
                title: fieldOf("string", "groupTitle", "Title of the Group"),
                blocks: fieldOf("multiple", "calculationBocks", "Calculation Blocks", { options: { stableItemIds: true }, items: calculationBlock }),
            },
        }),
    }),
    templateBindings: fieldOf("keyValue", "templateBindings", "Template bindings", {
        items: fieldOf("string", "templateBinding", "Expression", { expressions: { mode: "store", allowed: ["context"] } }),
    }),
} as ISchema;

const stepBlock = fieldOf("block", "step", "Step", {
    fields: {
        print: fieldOf("document", "print", "Print", {
            fields: {
                printFile: fieldOf("asset", "printFile", "Print file"),
                instruction: fieldOf("string", "instruction", "Instruction"),
            },
        }),
        manual: fieldOf("document", "manual", "Manual work", { fields: { instruction: fieldOf("string", "instruction", "Instruction") } }),
    },
});

export const routingSchema: ISchema = {
    title: fieldOf("string", "title", "Title"),
    steps: fieldOf("multiple", "steps", "Steps", { options: { stableItemIds: true }, items: stepBlock }),
    stepBindings: fieldOf("keyValue", "stepBindings", "Step bindings", { items: fieldOf("string", "stepBinding", "Expression") }),
} as ISchema;

export const singleStepSchema: ISchema = {
    step: stepBlock,
    bindings: fieldOf("keyValue", "bindings", "Bindings", { items: fieldOf("string", "binding", "Expression") }),
} as ISchema;

export const routingListSchema: ISchema = {
    routings: fieldOf("multiple", "routings", "Routings", { items: fieldOf("document", "routing", "Routing", { fields: routingSchema }) }),
} as ISchema;

/** Field paths of a calculation form: two groups, the first with two blocks, the second with one. */
export const calculationFieldPaths: Array<string> = [
    "calculationBlocks",
    "calculationBlocks.0",
    "calculationBlocks.0._hid",
    "calculationBlocks.0.title",
    "calculationBlocks.0.blocks",
    "calculationBlocks.0.blocks.0",
    "calculationBlocks.0.blocks.0._hid",
    "calculationBlocks.0.blocks.0.size",
    "calculationBlocks.0.blocks.0.size.width",
    "calculationBlocks.0.blocks.0.size.height",
    "calculationBlocks.0.blocks.0.material",
    "calculationBlocks.0.blocks.0.material.material",
    "calculationBlocks.0.blocks.1",
    "calculationBlocks.0.blocks.1._hid",
    "calculationBlocks.0.blocks.1.size",
    "calculationBlocks.0.blocks.1.size.width",
    "calculationBlocks.0.blocks.1.material.material",
    "calculationBlocks.1",
    "calculationBlocks.1.title",
    "calculationBlocks.1.blocks",
    "calculationBlocks.1.blocks.0",
    "calculationBlocks.1.blocks.0.size.width",
    "templateBindings",
];
