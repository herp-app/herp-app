// @vitest-environment jsdom
import type { IForm } from "herp-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import { setSidebarRailCollapsedAtom, sidebarRailOpenSectionAtom } from "../../../app/AppContext";
import ViewKanbanRailStrip from "./ViewKanbanRailStrip";

/**
 * @file Tests of the kanban view's rail while no card is chosen: it stays as the strip, like the rail
 * of a form or a display, with one icon for the card's form ("Edit") and one per section of the
 * form layout's own rail. It does not open, because there is no record to show. A press on an icon
 * remembers that section for the next card. Each section has its translated title and its icon.
 * The rail key and the sections of a form are tested in recordRail/recordRailForm.spec.ts.
 */

// A test can mark translated text with a prefix. Without one the text stays as it is.
const translation = vi.hoisted(() => ({ prefix: "" }));
// useT gives the same function on every render, as the real one does.
const translate = vi.hoisted(() => (text: string): string => translation.prefix + text);

vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: translate,
    useT: () => translate,
}));

const FORM_HID = "Form.6179165c20b32aa362bfbac1";
const LAYOUT_HID = "Layout.6179165c20b32aa362bfbac2";

function formOf(sidebarRail?: object): IForm {
    return {
        _hid: FORM_HID, type: "form", name: "inquiry", label: "Inquiry",
        layouts: [{ layout: { _hid: LAYOUT_HID, type: "layout", root: { id: "root", layout: "stack", elements: [] }, ...(sidebarRail ? { sidebarRail } : {}) }, slots: [] }],
    } as unknown as IForm;
}
const RAIL = { enabled: true, sections: [{ id: "timeline", label: "Activity", icon: "history" }, { id: "actions", label: "Actions" }] };

let place: HTMLElement;

/** The buttons of the strip: the open rail's own headers stay in the tree, hidden. */
const stripButtons = (): HTMLButtonElement[] => Array.from(place.querySelectorAll("button")).filter((button) => !button.closest("[hidden]"));
/** The headers of the rail's sections, in the tree but hidden while the rail is the strip. */
const sectionHeaders = (): HTMLButtonElement[] => Array.from(place.querySelectorAll("button")).filter((button) => !!button.closest("[hidden]"));

beforeEach(() => {
    place = document.createElement("div");
    document.body.appendChild(place);
});
afterEach(() => {
    cleanup();
    place.remove();
    translation.prefix = "";
});

describe("ViewKanbanRailStrip", () => {
    it("shows the strip with Edit and the sections of the form layout's rail", () => {
        render(<Provider store={createStore()}><ViewKanbanRailStrip form={formOf(RAIL)} target={place} /></Provider>);
        const rail = place.querySelector("aside");
        expect(rail?.hasAttribute("data-collapsed")).toBe(true);
        // One button per section on the strip, no button that opens the rail.
        expect(stripButtons()).toHaveLength(3);
        expect(place.querySelector("[aria-label='Expand sidebar']")).toBeNull();
    });

    it("stays the strip also for a person who keeps the rail open, and a press on an icon remembers the section", () => {
        const store = createStore();
        store.set(setSidebarRailCollapsedAtom, { key: LAYOUT_HID, collapsed: false });
        render(<Provider store={store}><ViewKanbanRailStrip form={formOf(RAIL)} target={place} /></Provider>);
        act(() => { fireEvent.click(stripButtons()[1]); });
        expect(place.querySelector("aside")?.hasAttribute("data-collapsed")).toBe(true);
        expect(store.get(sidebarRailOpenSectionAtom)[LAYOUT_HID]).toBe("timeline");
    });

    it("gives each section its icon on the strip, the default icon for a section without one", () => {
        render(<Provider store={createStore()}><ViewKanbanRailStrip form={formOf(RAIL)} target={place} /></Provider>);
        // An icon is its ligature text.
        expect(stripButtons().map((button) => button.textContent)).toEqual(["edit", "history", "view_sidebar"]);
    });

    it("gives each section its translated title", () => {
        translation.prefix = "de:";
        render(<Provider store={createStore()}><ViewKanbanRailStrip form={formOf(RAIL)} target={place} /></Provider>);
        const headers = sectionHeaders().map((header) => header.textContent);
        expect(headers).toHaveLength(3);
        expect(headers[0]).toContain("de:Edit");
        expect(headers[1]).toContain("de:Activity");
        expect(headers[2]).toContain("de:Actions");
    });
});
