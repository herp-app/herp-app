import fields from "../fields/fields/index.js";
import { fieldTypeOf } from "herp-types";
import { FIELD_TYPES, buildSlotElementField } from "./slotElementSchema.js";

/**
 * @file Tests of the slot element schema. Its field reference must take every registered field
 * type. The list is still kept by hand (see the comment there). This spec fails when it misses a
 * registered field type, as it missed the secret field, which then could not be placed in any form.
 * The colour of a badge is checked as a colour (`format: "color"`). The workflow actions element takes
 * a title, a look (buttons or links), a group and the workflows it leaves out, all optional. A card
 * (`fieldset`) is a container placement: a label and the optional settings of the layout's fieldset.
 * Placed tabs (`tabs`) are a container placement with one inner slot per tab (id, label, icon) and the
 * optional frame of a placed card.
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

describe("workflow actions element", () => {
    it("takes an optional title, look, group and left-out workflows", () => {
        const element = buildSlotElementField({ hid: "Field__block.6aed93d7874fea8899e91430" });
        type Fields = Record<string, { fieldType?: string; optional?: boolean; items?: Record<string, string>; references?: Array<{ type: string }> }>;
        const actions = element.fields?.workflowActions as { fields?: Fields } | undefined;
        const settings = actions?.fields ?? {};
        expect(Object.keys(settings)).toEqual(["title", "style", "group", "exclude"]);
        expect(Object.values(settings).every((field) => field.optional === true)).toBe(true);
        expect(Object.keys(settings.style?.items ?? {})).toEqual(["button", "link"]);
        expect(settings.exclude?.fieldType).toBe("referenceMultiple");
        expect(settings.exclude?.references).toEqual([{ type: "Workflow" }]);
    });
});

describe("fieldset element (a placed card)", () => {
    it("takes a label and the optional settings of the layout's fieldset", () => {
        const element = buildSlotElementField({ hid: "Field__block.6aed93d7874fea8899e91430" });
        type Fields = Record<string, { fieldType?: string; optional?: boolean; items?: Record<string, string> }>;
        const fieldset = element.fields?.fieldset as { optional?: boolean; fields?: Fields } | undefined;
        expect(fieldset?.optional).toBe(true);
        const settings = fieldset?.fields ?? {};
        expect(Object.keys(settings)).toEqual(["label", "icon", "description", "variant", "collapsible", "defaultOpen"]);
        expect(settings.label?.optional).toBeUndefined();
        expect(Object.entries(settings).filter(([key]) => key !== "label").every(([, field]) => field.optional === true)).toBe(true);
        expect(Object.keys(settings.variant?.items ?? {})).toEqual(["section", "bordered", "card"]);
        expect(settings.collapsible?.fieldType).toBe("boolean");
        expect(settings.defaultOpen?.fieldType).toBe("boolean");
    });
});

describe("tabs element (placed tabs)", () => {
    type Field = { fieldType?: string; optional?: boolean; items?: unknown; fields?: Record<string, Field>; options?: { updateItems?: string } };
    const tabsOf = () => (buildSlotElementField({ hid: "Field__block.6aed93d7874fea8899e91430" }).fields?.tabs as Field | undefined);

    it("takes the tabs and the optional frame settings of a placed card", () => {
        const tabs = tabsOf();
        expect(tabs?.optional).toBe(true);
        expect(Object.keys(tabs?.fields ?? {})).toEqual(["tabs", "defaultTab", "label", "icon", "description", "variant", "collapsible", "defaultOpen"]);
        const settings = tabs?.fields ?? {};
        expect(settings.tabs?.optional).toBeUndefined();
        expect(Object.entries(settings).filter(([key]) => key !== "tabs").every(([, field]) => field.optional === true)).toBe(true);
        expect(Object.keys((settings.variant?.items ?? {}) as Record<string, string>)).toEqual(["section", "bordered", "card"]);
    });

    it("lists its tabs with an id, a label and an optional icon; the sent list wins", () => {
        const list = tabsOf()?.fields?.tabs;
        expect(list?.fieldType).toBe("multiple");
        expect(list?.options?.updateItems).toBe("replace");
        const tab = (list?.items as Field | undefined)?.fields ?? {};
        expect(Object.keys(tab)).toEqual(["id", "label", "icon"]);
        expect(tab.id?.optional).toBeUndefined();
        expect(tab.label?.optional).toBeUndefined();
        expect(tab.icon?.optional).toBe(true);
    });
});
