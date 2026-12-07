import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as core from "./ICore.js";

/**
 * @file Pins the menu hids the core ships for apps to dock under: the Home menu keeps the hid
 * installations already store, and it is not the Setup menu.
 */

describe("ICore menu hids", () => {
    it("exports the Home menu under the hid installations already store", () => {
        assert.equal(core.HOME_MENU_HID, "Menu.6058c25d2b7824c9382005c7");
    });

    it("keeps the Home menu apart from the Setup menu", () => {
        assert.notEqual(core.HOME_MENU_HID, core.SETUP_MENU_HID);
        assert.equal(core.SETUP_MENU_HID, "Menu.6b0000000000000000000503");
    });
});
