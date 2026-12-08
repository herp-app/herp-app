import type { IMenu } from "herp-types";
import { describe, expect, it } from "vitest";
import { visibleChildrenOf } from "./MenuUtils";

/**
 * @file Specs of `visibleChildrenOf`: the entries the left menu shows under a menu are its children
 * that are not hidden in the left sidebar, sorted by weight like the Menu Designer.
 */

function menu(hid: string, parent: string | undefined, extra: Partial<IMenu> = {}): IMenu {
    return { _hid: hid, type: "menu", bundle: "b", name: hid, label: hid, parent, action: { _hid: "" }, ...extra };
}

const ROOT = menu("Menu.6b0000000000000000000001", undefined);
const A = menu("Menu.6b0000000000000000000002", ROOT._hid, { weight: 2 });
const B = menu("Menu.6b0000000000000000000003", ROOT._hid, { weight: 1 });
const HIDDEN = menu("Menu.6b0000000000000000000004", ROOT._hid, { hiddenInLeftSidebar: true });
const GRANDCHILD = menu("Menu.6b0000000000000000000005", A._hid);

describe("visibleChildrenOf", () => {
    it("lists the children not hidden in the left sidebar, by weight", () => {
        expect(visibleChildrenOf([ROOT, A, B, HIDDEN, GRANDCHILD], ROOT._hid)).toEqual([B, A]);
    });

    it("lists nothing for a menu without visible children", () => {
        expect(visibleChildrenOf([ROOT, A, B, HIDDEN, GRANDCHILD], B._hid)).toEqual([]);
        expect(visibleChildrenOf([ROOT, HIDDEN], ROOT._hid)).toEqual([]);
    });

    it("keeps the order of equal weights", () => {
        const first = menu("Menu.6b0000000000000000000006", ROOT._hid);
        const second = menu("Menu.6b0000000000000000000007", ROOT._hid);
        expect(visibleChildrenOf([second, first], ROOT._hid)).toEqual([second, first]);
    });
});
