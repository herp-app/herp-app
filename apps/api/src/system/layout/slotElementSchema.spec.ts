import fields from "../fields/fields/index.js";
import { fieldTypeOf } from "herp-types";
import { FIELD_TYPES, buildSlotElementField } from "./slotElementSchema.js";

/**
 * @file Tests of the slot element schema. Its field reference must take every registered field
 * type. The list is still kept by hand (see the comment there). This spec fails when it misses a
 * registered field type, as it missed the secret field, which then could not be placed in any form.
 * The colour of a badge is checked as a colour (`format: "color"`).
 */

describe("slot element field types", () => {
    it("lists every registered field type, no more and no less", () => {
        const registered = fields.map((field) => field.fieldType).sort();
        expect([...FIELD_TYPES].sort()).toEqual(registered);
    });

    it("lets a field reference point to a secret field", () => {
        const element = buildSlotElementField({ hid: "Field__block.6aed93d7874fea8899e91430" });
        const placement = element.fields?.field as { fields?: Record<string, { references?: Array<{ type: string }> }> } | undefined;
        const types = placement?.fields?.fieldReference?.references?.map((reference) => reference.type);
        expect(types).toContain(fieldTypeOf("secret"));
    });
});

describe("badge element", () => {
    it("checks its colour as a colour", () => {
        const element = buildSlotElementField({ hid: "Field__block.6aed93d7874fea8899e91430" });
        const badge = element.fields?.badge as { fields?: Record<string, { options?: { format?: string } }> } | undefined;
        expect(badge?.fields?.color?.options?.format).toBe("color");
    });
});
