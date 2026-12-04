import type { IForm, ISchema, IValues } from "herp-types";
import { describe, expect, it } from "vitest";
import { getSchemaValidation } from "../../forms/SchemaValidator";
import { changedValues, recordRailKey, recordRailSections } from "./recordRailForm";

/**
 * @file Tests what a view knows about the record rail from the form alone. The rail is remembered
 * under the hid of the form's first layout, or under the hid of the form when it has no layout.
 * The sections are the sections of the first layout's own rail. A rail is on only with the flag
 * `enabled`, as the layout renders it only then. A section without an id is left out.
 * A save of the rail sends only the fields whose value differs from what the form started with.
 * The check of the form turns a date field into a Date, and a Date is the same as the date text of
 * the api when both are the same moment.
 */

const FORM_HID = "Form.6179165c20b32aa362bfbac1";
const LAYOUT_HID = "Layout.6179165c20b32aa362bfbac2";
const SECOND_LAYOUT_HID = "Layout.6b046edeb658ffec77278dad";

/** A layout entry of a form, with the given hid and rail. */
function layoutOf(layoutHid: string, sidebarRail?: object): object {
    return { layout: { _hid: layoutHid, type: "layout", root: { id: "root", layout: "stack", elements: [] }, ...(sidebarRail ? { sidebarRail } : {}) }, slots: [] };
}

/** A form with one layout. The layout has the given rail, or none. */
function formOf(sidebarRail?: object): IForm {
    return { _hid: FORM_HID, type: "form", name: "inquiry", label: "Inquiry", layouts: [layoutOf(LAYOUT_HID, sidebarRail)] } as unknown as IForm;
}

/** A form with the given layout entries. */
function formWith(layouts: unknown[]): IForm {
    return { _hid: FORM_HID, type: "form", name: "inquiry", label: "Inquiry", layouts } as unknown as IForm;
}

const RAIL = { enabled: true, sections: [{ id: "timeline", label: "Activity", icon: "history" }, { id: "actions", label: "Actions" }] };

describe("recordRailKey", () => {
    it("keys the rail by the form's layout, or by the form without one", () => {
        expect(recordRailKey(formOf())).toBe(LAYOUT_HID);
        expect(recordRailKey({ _hid: FORM_HID, layouts: [] } as unknown as IForm)).toBe(FORM_HID);
        expect(recordRailKey({ _hid: FORM_HID } as unknown as IForm)).toBe(FORM_HID);
    });

    it("keys the rail by the first layout of a form with several layouts", () => {
        expect(recordRailKey(formWith([layoutOf(LAYOUT_HID), layoutOf(SECOND_LAYOUT_HID)]))).toBe(LAYOUT_HID);
    });

    it("keys the rail by the form when its first layout entry has no layout", () => {
        expect(recordRailKey(formWith([{ slots: [] }, layoutOf(SECOND_LAYOUT_HID)]))).toBe(FORM_HID);
    });
});

describe("recordRailSections", () => {
    it("lists the sections of the layout's rail, none for a rail that is switched off or missing", () => {
        expect(recordRailSections(formOf(RAIL)).map((section) => section.id)).toEqual(["timeline", "actions"]);
        expect(recordRailSections(formOf({ ...RAIL, enabled: false }))).toEqual([]);
        expect(recordRailSections(formOf())).toEqual([]);
        // A rail without the flag is off, as the layout renders it only when it is switched on.
        expect(recordRailSections(formOf({ sections: RAIL.sections }))).toEqual([]);
    });

    it("leaves out a section without an id, and a switched on rail without sections has none", () => {
        const withoutId = { enabled: true, sections: [{ label: "No id" }, { id: "timeline", label: "Activity" }] };
        expect(recordRailSections(formOf(withoutId)).map((section) => section.id)).toEqual(["timeline"]);
        expect(recordRailSections(formOf({ enabled: true }))).toEqual([]);
    });

    it("leaves out a section with an empty id and an empty entry of the list", () => {
        const rail = { enabled: true, sections: [{ id: "", label: "Empty id" }, null, { id: "timeline", label: "Activity" }] };
        expect(recordRailSections(formOf(rail)).map((section) => section.id)).toEqual(["timeline"]);
    });

    it("gives the sections whole, as the layout has them", () => {
        expect(recordRailSections(formOf(RAIL))).toEqual(RAIL.sections);
    });

    it("takes the rail of the first layout only", () => {
        expect(recordRailSections(formWith([layoutOf(LAYOUT_HID), layoutOf(SECOND_LAYOUT_HID, RAIL)]))).toEqual([]);
        expect(recordRailSections(formWith([layoutOf(LAYOUT_HID, RAIL), layoutOf(SECOND_LAYOUT_HID)])).map((section) => section.id)).toEqual(["timeline", "actions"]);
    });

    it("has no sections for a form without layouts, or with a first layout entry without a layout", () => {
        expect(recordRailSections({ _hid: FORM_HID } as unknown as IForm)).toEqual([]);
        expect(recordRailSections(formWith([]))).toEqual([]);
        expect(recordRailSections(formWith([{ slots: [] }, layoutOf(SECOND_LAYOUT_HID, RAIL)]))).toEqual([]);
    });
});

describe("changedValues", () => {
    const start: IValues = { _hid: "Content__a__b.6179165c20b32aa362bfbac9", title: "Old", day: "2026-11-23", rank: 2, tags: ["x"], address: { city: "B" } };

    it("gives only the fields that differ, never the _hid", () => {
        expect(changedValues({ ...start, _hid: "other", title: "New" }, start)).toEqual({ title: "New" });
    });

    it("compares lists and objects by their content", () => {
        expect(changedValues({ ...start, tags: ["x"], address: { city: "B" } }, start)).toEqual({});
        expect(changedValues({ ...start, address: { city: "C" } }, start)).toEqual({ address: { city: "C" } });
    });

    it("sends an emptied field as null, and leaves out a field that stays empty or that the form does not set", () => {
        expect(changedValues({ ...start, day: null } as unknown as IValues, start)).toEqual({ day: null });
        expect(changedValues({ ...start, note: null } as unknown as IValues, start)).toEqual({});
        expect(changedValues({ ...start, title: undefined }, start)).toStrictEqual({});
    });

    it("gives a new field and every field without a start", () => {
        expect(changedValues({ ...start, note: "n" }, start)).toEqual({ note: "n" });
        expect(changedValues({ _hid: "", title: "New", rank: 0 }, undefined)).toEqual({ title: "New", rank: 0 });
    });

    it("counts a date of the form's check as the same value as the date text of the api, also inside a document or a list", async () => {
        // The form checks its values before the save, and that check turns a date field into a Date.
        const schema = {
            title: { name: "title", fieldType: "string", optional: true },
            plannedAt: { name: "plannedAt", fieldType: "date", optional: true },
            visits: { name: "visits", fieldType: "multiple", optional: true, items: { name: "visit", fieldType: "date", optional: true } },
            delivery: { name: "delivery", fieldType: "document", optional: true, fields: { at: { name: "at", fieldType: "date", optional: true } } },
        } as unknown as ISchema;
        const loaded: IValues = {
            _hid: "Content__a__b.6179165c20b32aa362bfbac9",
            title: "Old",
            plannedAt: "2026-11-23T08:00:00.000Z",
            visits: ["2026-11-24T09:30:00.000Z"],
            delivery: { at: "2026-11-25T10:00:00Z" },
        };
        const checked = await getSchemaValidation(schema).validate({ ...loaded, title: "New" }, { abortEarly: false });
        expect(checked.plannedAt).toBeInstanceOf(Date);
        expect(changedValues(checked as IValues, loaded)).toEqual({ title: "New" });
    });

    it("gives a date the person moved to another moment", () => {
        const loaded: IValues = { _hid: "", plannedAt: "2026-11-23T08:00:00.000Z", note: "n" };
        const moved = new Date("2026-11-23T09:00:00.000Z");
        expect(changedValues({ ...loaded, plannedAt: moved }, loaded)).toEqual({ plannedAt: moved });
        // a field that was empty, or held text that is no date, or a number
        expect(changedValues({ ...loaded, note: moved }, loaded)).toEqual({ note: moved });
        expect(changedValues({ _hid: "", plannedAt: moved }, { _hid: "" })).toEqual({ plannedAt: moved });
        const newYear = new Date("2026-01-01T00:00:00.000Z");
        expect(changedValues({ _hid: "", year: newYear }, { _hid: "", year: 2026 })).toEqual({ year: newYear });
    });

    it("compares the date text of the form with a Date the rail saved before", () => {
        const saved: IValues = { _hid: "", plannedAt: new Date("2026-11-23T08:00:00.000Z") as unknown as string };
        expect(changedValues({ _hid: "", plannedAt: "2026-11-23T08:00:00Z" }, saved)).toEqual({});
        expect(changedValues({ _hid: "", plannedAt: "2026-11-23T09:00:00Z" }, saved)).toEqual({ plannedAt: "2026-11-23T09:00:00Z" });
    });
});
