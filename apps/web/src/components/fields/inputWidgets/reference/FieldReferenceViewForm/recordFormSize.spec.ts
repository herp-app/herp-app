import type { IField, IForm, ILayoutSlotMapping } from "herp-types";
import { describe, expect, it } from "vitest";
import { isCompactForm, MAX_COMPACT_FIELDS } from "./recordFormSize";

/**
 * @file Specs of the size rule of a reference field's form: a small form (a few input fields, nothing
 * nested, in edit mode no history) opens right below the field; anything bigger opens as a record
 * window (the column beside the page).
 */

const field = (name: string, fieldType = "string", extra: Partial<IField> = {}): IField => ({
    _hid: `Field__${fieldType}.${name}`, type: "field", fieldType, bundle: "b", name, label: name, ...extra,
} as IField);

const fieldSlot = (f: IField): ILayoutSlotMapping => ({ slotId: "main", element: { field: { fieldReference: f._hid as string } } });

function form(fields: IField[], extraSlots: ILayoutSlotMapping[] = [], placed: IField[] = fields): Pick<IForm, "entity" | "layouts"> {
    return {
        entity: { fields: Object.fromEntries(fields.map((f) => [f.name, f])) } as IForm["entity"],
        layouts: [{ layout: {} as never, slots: [...placed.map(fieldSlot), ...extraSlots] }],
    };
}

const ADDRESS = ["name", "addition", "street", "streetNumber", "zip", "city"].map((name) => field(name));
const COUNTRY = field("country", "enumeration");
const METADATA = [field("createdBy", "reference", { options: { disabled: true } }), field("createdAt", "date", { options: { disabled: true } })];
const TIMELINE: ILayoutSlotMapping = { slotId: "timeline", element: { timeline: { timelineReference: "Timeline.1" } } as never };

describe("isCompactForm", () => {
    it("is small for an address: a few input fields; read-only metadata does not count", () => {
        expect(isCompactForm(form([...ADDRESS, COUNTRY, ...METADATA]), false)).toBe(true);
    });

    it("is big with more input fields than the limit", () => {
        const many = Array.from({ length: MAX_COMPACT_FIELDS + 1 }, (_, i) => field(`f${i}`));
        expect(isCompactForm(form(many), false)).toBe(false);
    });

    it("is big with a nested list or document (positions, contacts)", () => {
        expect(isCompactForm(form([...ADDRESS, field("contacts", "multiple")]), false)).toBe(false);
        expect(isCompactForm(form([field("name"), field("details", "document")]), false)).toBe(false);
    });

    it("is big with an embedded list, layout or view", () => {
        const view: ILayoutSlotMapping = { slotId: "x", element: { view: { viewReference: "View.1" } } as never };
        expect(isCompactForm(form(ADDRESS, [view]), false)).toBe(false);
    });

    it("ignores the history while creating (there is none yet) but is big when editing with it", () => {
        expect(isCompactForm(form(ADDRESS, [TIMELINE]), false)).toBe(true);
        expect(isCompactForm(form(ADDRESS, [TIMELINE]), true)).toBe(false);
    });

    it("counts only the fields the form places, and texts or messages not at all", () => {
        const text: ILayoutSlotMapping = { slotId: "x", element: { text: { text: "Hint" } } as never };
        const many = Array.from({ length: MAX_COMPACT_FIELDS + 4 }, (_, i) => field(`f${i}`));
        expect(isCompactForm(form(many, [text], many.slice(0, 3)), false)).toBe(true);
    });

    it("is big without any input field (nothing to type in below the field)", () => {
        expect(isCompactForm(form(METADATA), false)).toBe(false);
        expect(isCompactForm({ entity: { fields: {} } as IForm["entity"] }, false)).toBe(false);
    });
});
