import { jest } from "@jest/globals";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import { systemBundleOf } from "./systemBundles.js";

/**
 * @file Specs of the bundles the system provides in code: found by hid and by name, and nothing
 * else is taken for one.
 */

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

describe("systemBundleOf", () => {

    beforeEach(() => {
        jest.spyOn(SystemConfigurationService.getInstance(), "getConfigurationsByType").mockImplementation((type) => (type === "bundle" ? [
            { configuration: { _hid: SYSTEM_BUNDLE, type: "bundle", name: "system", label: "System" }, protectedFields: [] },
        ] : [
            { configuration: { _hid: "Entity.69f0e00100000000000000b1", type: "entity", bundle: SYSTEM_BUNDLE, name: "system" }, protectedFields: [] },
        ]));
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("finds the system bundle by its hid and by its name", () => {
        expect(systemBundleOf({ hid: SYSTEM_BUNDLE })).toEqual({ hid: SYSTEM_BUNDLE, name: "system" });
        expect(systemBundleOf({ name: "system" })).toEqual({ hid: SYSTEM_BUNDLE, name: "system" });
    });

    it("finds none for a bundle the system does not provide, nor for a document of another type", () => {
        expect(systemBundleOf({ hid: "Bundle.aa0000000000000000000001" })).toBeUndefined();
        expect(systemBundleOf({ name: "masterdata" })).toBeUndefined();
        expect(systemBundleOf({ hid: "Entity.69f0e00100000000000000b1" })).toBeUndefined();
    });
});
