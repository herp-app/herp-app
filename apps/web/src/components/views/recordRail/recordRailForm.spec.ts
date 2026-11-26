import type { IForm } from "herp-types";
import { describe, expect, it } from "vitest";
import { recordRailKey, recordRailSections } from "./recordRailForm";

/**
 * @file Tests what a view knows about the record rail from the form alone. The rail is remembered
 * under the hid of the form's first layout, or under the hid of the form when it has no layout.
 * The sections are the sections of the first layout's own rail. A rail is on only with the flag
 * `enabled`, as the layout renders it only then. A section without an id is left out.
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
