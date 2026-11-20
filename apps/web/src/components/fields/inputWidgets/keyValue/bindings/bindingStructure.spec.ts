import { describe, expect, it } from "vitest";
import type { IBindingUnitState } from "./bindingStructure";
import { leavesOf, locateBinding, locateOption, resolveBindingStructure, targetOfFieldPath, targetOptionsOf, unitsOf } from "./bindingStructure";
import { calculationFieldPaths, calculationSchema, routingListSchema, routingSchema, singleStepSchema } from "./bindingFixtures";

/**
 * @file Specs of the bindings widget's path derivation: the target structure resolved from the
 * schema (lists on the way, the unit), the units found in the form's field paths, the bindable
 * leaves of a unit, the target keys (by stable id, by position, bare path) with their labels, a
 * stored key located again (also as the offered field it names under another spelling), and a
 * clicked field path turned into a target.
 */

const identity = (text: string): string => text;

function calculation() {
    const structure = resolveBindingStructure(calculationSchema, ["templateBindings"], "calculationBlocks.blocks");
    if (!structure) throw new Error("no structure");
    return structure;
}

/** The calculation's units as the widget sees them with their states read. */
const calculationUnits: Array<IBindingUnitState> = [
    { path: "calculationBlocks.0.blocks.0", itemPath: "calculationBlocks.0.blocks.0", indices: [0, 0], itemId: "Item.aaaaaaaaaaaaaaaaaaaaaaaa", blockKey: "size" },
    { path: "calculationBlocks.0.blocks.1", itemPath: "calculationBlocks.0.blocks.1", indices: [0, 1], itemId: "Item.bbbbbbbbbbbbbbbbbbbbbbbb", blockKey: "material" },
    { path: "calculationBlocks.1.blocks.0", itemPath: "calculationBlocks.1.blocks.0", indices: [1, 0], blockKey: "size" },
];

describe("resolveBindingStructure", () => {
    it("walks the calculator's groups and blocks: two lists, the block item is the unit", () => {
        const structure = calculation();
        expect(structure.base).toEqual([]);
        expect(structure.levels.map((level) => level.segments)).toEqual([["calculationBlocks"], ["blocks"]]);
        expect(structure.levels.map((level) => level.stableIds)).toEqual([true, true]);
        expect(structure.tail).toEqual([]);
        expect(structure.unit.fieldType).toBe("block");
    });

    it("takes a list of step blocks as one level", () => {
        const structure = resolveBindingStructure(routingSchema, ["stepBindings"], "steps");
        expect(structure?.levels.map((level) => level.segments)).toEqual([["steps"]]);
        expect(structure?.unit.fieldType).toBe("block");
    });

    it("takes a single block as a unit without lists", () => {
        const structure = resolveBindingStructure(singleStepSchema, ["bindings"], "step");
        expect(structure?.levels).toEqual([]);
        expect(structure?.tail).toEqual(["step"]);
        expect(structure?.unit.fieldType).toBe("block");
    });

    it("resolves the target next to a bindings field inside a list item", () => {
        const structure = resolveBindingStructure(routingListSchema, ["routings", "2", "stepBindings"], "steps");
        expect(structure?.base).toEqual(["routings", "2"]);
        expect(structure?.levels.map((level) => level.segments)).toEqual([["steps"]]);
    });

    it("has no structure for a missing, empty or plain target", () => {
        expect(resolveBindingStructure(routingSchema, ["stepBindings"], "")).toBeUndefined();
        expect(resolveBindingStructure(routingSchema, ["stepBindings"], "nothing")).toBeUndefined();
        expect(resolveBindingStructure(routingSchema, ["stepBindings"], "title")).toBeUndefined();
        expect(resolveBindingStructure(routingSchema, ["stepBindings"], "title.deeper")).toBeUndefined();
    });
});

describe("unitsOf", () => {
    it("finds every block of every group in the field paths, in list order", () => {
        const units = unitsOf(calculation(), calculationFieldPaths);
        expect(units).toEqual([
            { path: "calculationBlocks.0.blocks.0", itemPath: "calculationBlocks.0.blocks.0", indices: [0, 0] },
            { path: "calculationBlocks.0.blocks.1", itemPath: "calculationBlocks.0.blocks.1", indices: [0, 1] },
            { path: "calculationBlocks.1.blocks.0", itemPath: "calculationBlocks.1.blocks.0", indices: [1, 0] },
        ]);
    });

    it("orders positions numerically", () => {
        const structure = resolveBindingStructure(routingSchema, ["stepBindings"], "steps");
        if (!structure) throw new Error("no structure");
        const paths = ["steps", "steps.10", "steps.10.print.instruction", "steps.2", "steps.2.manual.instruction", "steps.0", "steps.0._hid"];
        expect(unitsOf(structure, paths).map((unit) => unit.indices)).toEqual([[0], [2], [10]]);
    });

    it("finds the single block when the form renders it, and nothing when it does not", () => {
        const structure = resolveBindingStructure(singleStepSchema, ["bindings"], "step");
        if (!structure) throw new Error("no structure");
        expect(unitsOf(structure, ["step", "step.print.printFile", "bindings"])).toEqual([{ path: "step", indices: [] }]);
        expect(unitsOf(structure, ["bindings"])).toEqual([]);
    });
});

describe("leavesOf", () => {
    it("lists the fields of the block a unit has selected, through documents, block key first", () => {
        const leaves = leavesOf(calculation().unit, "size");
        expect(leaves.map((leaf) => leaf.path)).toEqual(["size.width", "size.height", "size.bleeding.top"]);
        expect(leaves.map((leaf) => leaf.labels)).toEqual([["Size", "Width"], ["Size", "Height"], ["Size", "Bleeding", "Top"]]);
    });

    it("takes a list inside a block as one leaf", () => {
        expect(leavesOf(calculation().unit, "material").map((leaf) => leaf.path)).toEqual(["material.material", "material.equip"]);
    });

    it("has nothing to bind in a block without a selection", () => {
        expect(leavesOf(calculation().unit, undefined)).toEqual([]);
        expect(leavesOf(calculation().unit, "unknownBlock")).toEqual([]);
    });
});

describe("targetOptionsOf", () => {
    it("keys a block with a stable id by its id and one without by its position", () => {
        const options = targetOptionsOf(calculation(), calculationUnits, undefined, identity);
        expect(options.map((option) => option.key)).toEqual([
            "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.width",
            "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.height",
            "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.bleeding.top",
            "Item.bbbbbbbbbbbbbbbbbbbbbbbb/material.material",
            "Item.bbbbbbbbbbbbbbbbbbbbbbbb/material.equip",
            "1.0/size.width",
            "1.0/size.height",
            "1.0/size.bleeding.top",
        ]);
        expect(options.filter((option) => option.byPosition).map((option) => option.key)).toEqual(["1.0/size.width", "1.0/size.height", "1.0/size.bleeding.top"]);
    });

    it("labels a target by its position, block and field chain", () => {
        const [first, , third] = targetOptionsOf(calculation(), calculationUnits, undefined, identity);
        expect(first.unitLabel).toBe("#1.1 Size");
        expect(first.fieldLabel).toBe("Width");
        expect(third.fieldLabel).toBe("Bleeding · Top");
    });

    it("offers only the bindable fields", () => {
        const options = targetOptionsOf(calculation(), calculationUnits, ["size.width", "material"], identity);
        expect(options.map((option) => option.key)).toEqual([
            "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.width",
            "Item.bbbbbbbbbbbbbbbbbbbbbbbb/material.material",
            "Item.bbbbbbbbbbbbbbbbbbbbbbbb/material.equip",
            "1.0/size.width",
        ]);
    });

    it("addresses by position when the list keeps no stable ids, even if an item carries a hid", () => {
        const structure = resolveBindingStructure(routingSchema, ["stepBindings"], "steps");
        if (!structure) throw new Error("no structure");
        const unstable = { ...structure, levels: structure.levels.map((level) => ({ ...level, stableIds: false })) };
        const options = targetOptionsOf(unstable, [{ path: "steps.0", itemPath: "steps.0", indices: [0], itemId: "Field_block_legacy.123", blockKey: "manual" }], undefined, identity);
        expect(options.map((option) => option.key)).toEqual(["0/manual.instruction"]);
    });

    it("keys a single block by the bare path", () => {
        const structure = resolveBindingStructure(singleStepSchema, ["bindings"], "step");
        if (!structure) throw new Error("no structure");
        const options = targetOptionsOf(structure, [{ path: "step", indices: [], blockKey: "print" }], undefined, identity);
        expect(options.map((option) => option.key)).toEqual(["print.printFile", "print.instruction"]);
        expect(options[0].unitLabel).toBe("Print");
    });
});

describe("locateBinding", () => {
    it("finds the unit of a stored key by id or by position", () => {
        const structure = calculation();
        expect(locateBinding("Item.bbbbbbbbbbbbbbbbbbbbbbbb/material.material", structure, calculationUnits)?.unit?.path).toBe("calculationBlocks.0.blocks.1");
        expect(locateBinding("1.0/size.width", structure, calculationUnits)?.unit?.path).toBe("calculationBlocks.1.blocks.0");
        expect(locateBinding("Item.bbbbbbbbbbbbbbbbbbbbbbbb/size/width", structure, calculationUnits)?.target.path).toBe("size.width");
    });

    it("reports a key whose unit is gone, and nothing for a malformed key", () => {
        const located = locateBinding("Item.cccccccccccccccccccccccc/size.width", calculation(), calculationUnits);
        expect(located?.unit).toBeUndefined();
        expect(located?.target.itemId).toBe("Item.cccccccccccccccccccccccc");
        expect(locateBinding("size.width", calculation(), calculationUnits)).toBeUndefined();
    });
});

describe("locateOption", () => {
    const offered = (bindableFields?: Array<string>) => targetOptionsOf(calculation(), calculationUnits, bindableFields, identity);

    it("names the offered target of a stored key", () => {
        expect(locateOption("Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.height", calculation(), calculationUnits, offered())).toMatchObject({ option: { key: "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.height" }, byPosition: false });
        expect(locateOption("1.0/size.width", calculation(), calculationUnits, offered())).toMatchObject({ option: { key: "1.0/size.width" }, byPosition: true });
    });

    it("finds the field a key by position names after its block got an id, and a key spelled with slashes", () => {
        // The calculator still resolves `0.0/…` by position; it is the block that is offered by id now.
        expect(locateOption("0.0/size.width", calculation(), calculationUnits, offered())).toMatchObject({ option: { key: "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.width" }, byPosition: true });
        expect(locateOption("Item.aaaaaaaaaaaaaaaaaaaaaaaa/size/width", calculation(), calculationUnits, offered())).toMatchObject({ option: { key: "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.width" }, byPosition: false });
    });

    it("names nothing when the unit or its field is gone, or the field may not be bound", () => {
        expect(locateOption("Item.cccccccccccccccccccccccc/size.width", calculation(), calculationUnits, offered())).toBeUndefined();
        expect(locateOption("0.0/material.material", calculation(), calculationUnits, offered())).toBeUndefined();
        expect(locateOption("0.0/size.height", calculation(), calculationUnits, offered(["size.width"]))).toBeUndefined();
        expect(locateOption("", calculation(), calculationUnits, offered())).toBeUndefined();
    });
});

describe("targetOfFieldPath", () => {
    it("turns a clicked block field into its target, by id", () => {
        expect(targetOfFieldPath("calculationBlocks.0.blocks.0.size.width", calculation(), calculationUnits, undefined, identity)?.key).toBe("Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.width");
        expect(targetOfFieldPath("calculationBlocks.1.blocks.0.size.height", calculation(), calculationUnits, undefined, identity)).toMatchObject({ key: "1.0/size.height", byPosition: true });
    });

    it("takes the bound leaf for a click inside it", () => {
        expect(targetOfFieldPath("calculationBlocks.0.blocks.1.material.equip.2", calculation(), calculationUnits, undefined, identity)?.key).toBe("Item.bbbbbbbbbbbbbbbbbbbbbbbb/material.equip");
    });

    it("refuses a click outside the units, on a unit itself or on a field that is not bindable", () => {
        const structure = calculation();
        expect(targetOfFieldPath("templateBindings", structure, calculationUnits, undefined, identity)).toBeUndefined();
        expect(targetOfFieldPath("calculationBlocks.0.title", structure, calculationUnits, undefined, identity)).toBeUndefined();
        expect(targetOfFieldPath("calculationBlocks.0.blocks.0", structure, calculationUnits, undefined, identity)).toBeUndefined();
        expect(targetOfFieldPath("calculationBlocks.0.blocks.0.size.height", structure, calculationUnits, ["size.width"], identity)).toBeUndefined();
        // A position prefix of another position is not that unit.
        expect(targetOfFieldPath("calculationBlocks.0.blocks.10.size.width", structure, calculationUnits, undefined, identity)).toBeUndefined();
    });
});
