import type { IMenu } from "herp-types";
import { describe, it, expect } from "vitest";
import { isDirectChildMenu } from "./menuHierarchy";

/**
 * @file Unit tests of isDirectChildMenu: a menu is a direct child of another one whether its `parent`
 * is the bare hid (the menu list) or the populated parent menu (a row or header action of a view or
 * display, populated by the view read), so `go(menu)` pushes onto the nav stack in both cases.
 */

const TABLE = "Menu.6aeb5734d6760439a09d4274";
const SHOW = "Menu.6aeb573424539c5429e136d5";
const OTHER = "Menu.6aeb5735015b79f6d00a9501";

const menu = (hid: string, parent?: IMenu["parent"]): IMenu => ({
    _hid: hid, type: "menu", bundle: "Bundle.6aeb5735cbafb8d8adbb8190", name: hid.slice(-4), label: hid.slice(-4), action: { _hid: "", display: { _hid: "Display.6aeb5735d61126e20f69a227", type: "display", bundle: "b", name: "n" } }, parent,
});

describe("isDirectChildMenu", () => {
    it("knows a child by its parent's bare hid", () => {
        expect(isDirectChildMenu(menu(SHOW, TABLE), TABLE)).toBe(true);
        expect(isDirectChildMenu(menu(SHOW, TABLE), OTHER)).toBe(false);
        expect(isDirectChildMenu(menu(SHOW), TABLE)).toBe(false);
    });

    it("knows a child by its populated parent menu, as a view's row action carries it", () => {
        const populatedParent = { ...menu(TABLE), _label: "Table View" } as unknown as IMenu["parent"];

        expect(isDirectChildMenu(menu(SHOW, populatedParent), TABLE)).toBe(true);
        expect(isDirectChildMenu(menu(SHOW, populatedParent), OTHER)).toBe(false);
    });
});
