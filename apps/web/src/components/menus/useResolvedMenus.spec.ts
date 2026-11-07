import type { IMenu } from "herp-types";
import { describe, expect, it } from "vitest";
import { resolveMenus } from "./useResolvedMenus";

/**
 * @file Unit tests of the menu reference resolution behind a config's `actions`: a populated menu
 * stays as it is, a hid (string or `{ _hid }` stub) resolves against the known menus in the given
 * order, and an unknown or empty reference is left out.
 */

function menu(hid: string, label: string): IMenu {
    return { _hid: hid, type: "menu", bundle: "mail", name: label.toLowerCase(), label, action: { _hid: "", link: { _hid: "", type: "form", bundle: "mail", name: "mail" } } };
}

const REPLY = menu("Menu.65f000000000000000000001", "Reply");
const FORWARD = menu("Menu.65f000000000000000000002", "Forward");
const ARCHIVE = menu("Menu.65f000000000000000000003", "Archive");

describe("resolveMenus", () => {
    it("keeps a populated menu as it arrives, even when the store holds another copy", () => {
        const populated = { ...REPLY, label: "Reply (populated)" };
        expect(resolveMenus([populated], [REPLY])).toEqual([populated]);
    });

    it("resolves hid strings and `{ _hid }` stubs against the known menus, in the given order", () => {
        expect(resolveMenus([String(FORWARD._hid), { _hid: REPLY._hid }], [REPLY, FORWARD, ARCHIVE])).toEqual([FORWARD, REPLY]);
    });

    it("leaves out unknown and empty references", () => {
        expect(resolveMenus(["Menu.65f000000000000000000009", undefined, null, "", REPLY], [ARCHIVE])).toEqual([REPLY]);
    });

    it("resolves nothing without references", () => {
        expect(resolveMenus(undefined, [REPLY])).toEqual([]);
    });
});
