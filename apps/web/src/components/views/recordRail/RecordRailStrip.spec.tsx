// @vitest-environment jsdom
import type { IForm } from "herp-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import { sidebarRailOpenSectionAtom } from "../../../app/AppContext";
import { SIDEBAR_RAIL_PAGE_SECTION } from "../../layout/LayoutSidebarRail";
import RecordRailStrip from "./RecordRailStrip";

/**
 * @file Tests the strip of the record rail on its own, without a kanban around it. The strip shows
 * the icons of the form it gets: "Edit" first, then the sections of the form layout's rail. A
 * calendar has a form per source. So when the form changes, the strip shows the icons of the new
 * form and remembers a pressed section under the key of the new form. A press on "Edit" remembers
 * the page section of the rail, so the next chosen record opens on its form. A section with an
 * empty icon gets the default icon, as on the rail of a chosen record.
 */

// useT gives the same function on every render, as the real one does. A new function on each
// render would run the strip's memo again and hide a missing dependency.
const translate = vi.hoisted(() => (text: string): string => text);

vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: translate,
    useT: () => translate,
}));

const TASK_LAYOUT_HID = "Layout.6179165c20b32aa362bfbf21";
const CONTACT_LAYOUT_HID = "Layout.6179165c20b32aa362bfbf22";

function formOf(formHid: string, layoutHid: string, sections: object[]): IForm {
    return {
        _hid: formHid, type: "form", name: "form", label: "Form",
        layouts: [{ layout: { _hid: layoutHid, type: "layout", root: { id: "root", layout: "stack", elements: [] }, sidebarRail: { enabled: true, sections } }, slots: [] }],
    } as unknown as IForm;
}

const TASK_FORM = formOf("Form.6179165c20b32aa362bfbf23", TASK_LAYOUT_HID, [{ id: "timeline", label: "Activity", icon: "history" }]);
const CONTACT_FORM = formOf("Form.6179165c20b32aa362bfbf24", CONTACT_LAYOUT_HID, [{ id: "files", label: "Files", icon: "attach_file" }, { id: "notes", label: "Notes", icon: "notes" }]);

let place: HTMLElement;

/** The buttons of the strip. The headers of the open rail stay in the tree, hidden. */
const stripButtons = (): HTMLButtonElement[] => Array.from(place.querySelectorAll("button")).filter((button) => !button.closest("[hidden]"));
/** The icons of the strip. An icon is its ligature text. */
const icons = (): string[] => stripButtons().map((button) => button.textContent ?? "");

beforeEach(() => {
    place = document.createElement("div");
    document.body.appendChild(place);
});
afterEach(() => {
    cleanup();
    place.remove();
});

describe("RecordRailStrip", () => {
    it("shows the strip of the form it gets, without a view around it", () => {
        render(<Provider store={createStore()}><RecordRailStrip form={TASK_FORM} target={place} /></Provider>);
        expect(place.querySelector("aside")?.hasAttribute("data-collapsed")).toBe(true);
        expect(icons()).toEqual(["edit", "history"]);
    });

    it("follows a form that changes: the icons of the new form, and a pressed section is kept under its key", () => {
        const store = createStore();
        const { rerender } = render(<Provider store={store}><RecordRailStrip form={TASK_FORM} target={place} /></Provider>);
        expect(icons()).toEqual(["edit", "history"]);

        rerender(<Provider store={store}><RecordRailStrip form={CONTACT_FORM} target={place} /></Provider>);
        expect(icons()).toEqual(["edit", "attach_file", "notes"]);

        act(() => { fireEvent.click(stripButtons()[2]); });
        expect(store.get(sidebarRailOpenSectionAtom)[CONTACT_LAYOUT_HID]).toBe("notes");
        expect(store.get(sidebarRailOpenSectionAtom)[TASK_LAYOUT_HID]).toBeUndefined();
    });

    it("shows the default icon for a section with an empty icon, as the rail of a chosen record does", () => {
        // The rail of a chosen record turns an empty icon into no icon, so herp-ui shows its default
        // icon. The strip must do the same, else the same section has two different icons.
        const form = formOf("Form.6b04987b2bad1bfd9164a42d", TASK_LAYOUT_HID, [{ id: "files", label: "Files", icon: "" }, { id: "notes", label: "Notes" }]);
        render(<Provider store={createStore()}><RecordRailStrip form={form} target={place} /></Provider>);
        expect(icons()).toEqual(["edit", "view_sidebar", "view_sidebar"]);
    });

    it("remembers the page section for a press on Edit, the id the rail of a chosen record has for its form", () => {
        const store = createStore();
        render(<Provider store={store}><RecordRailStrip form={TASK_FORM} target={place} /></Provider>);
        act(() => { fireEvent.click(stripButtons()[0]); });
        expect(store.get(sidebarRailOpenSectionAtom)[TASK_LAYOUT_HID]).toBe(SIDEBAR_RAIL_PAGE_SECTION);
    });
});
