import { buildSlotOverrideFields } from "./slotOverrideSchema.js";

/**
 * @file Tests of the per-placement overrides of a slot mapping: besides the read widget, the label
 * placement and the visibility condition, a placement can name the container it sits in (`parent`:
 * the container placement's id and one of its inner slots), optional and with the caller's hids.
 */

const HIDS = {
    displayWidget: "Field__reference.6b14000000000000000000a1",
    labelPlacement: "Field__enumeration.6b14000000000000000000a2",
    condition: "Field__document.6b14000000000000000000a3",
    conditionFilter: "Field__string.6b14000000000000000000a4",
    conditionSource: "Field__enumeration.6b14000000000000000000a5",
    parent: "Field__document.6b14000000000000000000a6",
    parentPlacement: "Field__string.6b14000000000000000000a7",
    parentSlot: "Field__string.6b14000000000000000000a8",
};

describe("slot mapping overrides", () => {
    it("lets a placement name its container", () => {
        const { parent } = buildSlotOverrideFields(HIDS);
        expect(parent._hid).toBe(HIDS.parent);
        expect(parent.fieldType).toBe("document");
        expect(parent.optional).toBe(true);
        const fields = parent.fields as Record<string, { _hid?: string; fieldType?: string; optional?: boolean }>;
        expect(Object.keys(fields)).toEqual(["placement", "slot"]);
        expect(fields.placement).toMatchObject({ _hid: HIDS.parentPlacement, fieldType: "string" });
        expect(fields.slot).toMatchObject({ _hid: HIDS.parentSlot, fieldType: "string" });
        expect(fields.placement.optional).toBeUndefined();
        expect(fields.slot.optional).toBeUndefined();
    });
});
