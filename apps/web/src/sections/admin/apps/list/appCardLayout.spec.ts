import type { ISchema } from "herp-types";
import { describe, expect, it } from "vitest";
import { buildAppCardLayout } from "./appCardLayout";

/**
 * @file Spec of the card layout of the apps list. The title row holds the icon, the name, the
 * update chip and the health lamp. The description follows, then a row with version and status.
 * A field the schema does not have gets no slot mapping.
 */

const field = (name: string, hex: string): ISchema[string] =>
    ({ _hid: `Field__string.${hex}`, type: "field", fieldType: "string", name, label: name } as unknown as ISchema[string]);

const SCHEMA: ISchema = {
    label: field("label", "6af000000000000000000001"),
    description: field("description", "6af000000000000000000002"),
    version: field("version", "6af000000000000000000003"),
    installed: field("installed", "6af000000000000000000004"),
};

type SlotMapping = { slotId: string; element: { field: { fieldReference: string } }; fieldDesign?: string; widget?: unknown };
type Region = { region: { id: string; elements: Array<{ slot: { id: string } }> } };
type CardLayout = Array<{ layout: { _hid: string; root: { elements: Array<Region | { slot: { id: string } }> } }; slots: Array<SlotMapping> }>;

const build = (schema: ISchema): CardLayout[number] => (buildAppCardLayout(schema) as unknown as CardLayout)[0];

describe("buildAppCardLayout", () => {
    it("maps the fields of the app to the slots of the card", () => {
        const { slots } = build(SCHEMA);

        expect(slots.map((slot) => [slot.slotId, slot.element.field.fieldReference])).toEqual([
            ["title", "Field__string.6af000000000000000000001"],
            ["description", "Field__string.6af000000000000000000002"],
            ["version", "Field__string.6af000000000000000000003"],
            ["status", "Field__string.6af000000000000000000004"],
        ]);
        expect(slots.every((slot) => slot.fieldDesign === undefined)).toBe(true);
        expect(slots[0].widget).toEqual({ configuration: { displayLabel: "disable", variant: "h6" } });
        expect(slots[1].widget).toEqual({ configuration: { displayLabel: "disable" } });
    });

    it("puts icon, title, update and health in the title row, then description and the meta row", () => {
        const { layout } = build(SCHEMA);
        const [titleRow, description, meta] = layout.root.elements;

        expect(layout._hid).toBe("Layout.appCard");
        expect((titleRow as Region).region.elements.map((element) => element.slot.id)).toEqual(["icon", "title", "update", "health"]);
        expect(description).toEqual({ slot: { id: "description" } });
        expect((meta as Region).region.elements.map((element) => element.slot.id)).toEqual(["version", "status"]);
    });

    it("maps no slot for a field the schema does not have", () => {
        const { slots } = build({ label: SCHEMA.label });

        expect(slots.map((slot) => slot.slotId)).toEqual(["title"]);
    });
});
