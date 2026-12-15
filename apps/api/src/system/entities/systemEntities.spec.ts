import { jest } from "@jest/globals";
import type { IValues } from "../fields/BaseCollection.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import { overSystemEntity, systemEntityOf } from "./systemEntities.js";

/**
 * @file Specs of the entities the system provides as a target of additions: finding one by its hid or
 * by bundle and name, and laying the file of an instance over it. The file wins key by key, the
 * fields of both add up, and neither the system's entity nor the file is changed by it.
 */

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const TENANTS = "Entity.69f0e00100000000000000b1";

const seed = (): IValues => ({
    _hid: TENANTS, type: "entity", bundle: SYSTEM_BUNDLE, name: "tenants", label: "Tenant", description: "A tenant scopes content.",
    disableTenantScope: true, fields: { name: "Field__string.69f0e00100000000000000a1", timezone: "Field__string.69f0e00100000000000000a3" },
});

describe("systemEntityOf", () => {

    beforeEach(() => {
        jest.spyOn(SystemConfigurationService.getInstance(), "getConfigurationsByType").mockImplementation((type) => (type === "entity" ? [
            { configuration: seed(), protectedFields: ["type", "bundle", "name"] },
            { configuration: { _hid: "Entity.69f0e00100000000000000b2", type: "entity", bundle: "Bundle.aa0000000000000000000001", name: "tenants", label: "Other" }, protectedFields: [] },
        ] : []));
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("finds the system's entity by its hid, and by its bundle and name", () => {
        expect(systemEntityOf({ hid: TENANTS })).toEqual(seed());
        expect(systemEntityOf({ bundle: SYSTEM_BUNDLE, name: "tenants" })).toEqual(seed());
    });

    it("finds none for a hid, a bundle or a name the system does not provide an entity under", () => {
        expect(systemEntityOf({ hid: "Entity.aa0000000000000000000009" })).toBeUndefined();
        expect(systemEntityOf({ bundle: SYSTEM_BUNDLE, name: "ledger" })).toBeUndefined();
        expect(systemEntityOf({ bundle: "Bundle.bb0000000000000000000001", name: "tenants" })).toBeUndefined();
    });

    it("hands out a copy, so nothing a caller does to it reaches the system's entity", () => {
        const found = systemEntityOf({ hid: TENANTS });
        (found?.fields as Record<string, string>).logo = "Field__asset.aa0000000000000000000001";

        expect(systemEntityOf({ hid: TENANTS })).toEqual(seed());
    });
});

describe("overSystemEntity", () => {

    it("is the system's entity when the instance has no file of it", () => {
        expect(overSystemEntity(seed(), undefined)).toEqual(seed());
    });

    it("adds the fields of the file to the system's, and keeps every key the file does not name", () => {
        const file: IValues = { _hid: TENANTS, type: "entity", bundle: SYSTEM_BUNDLE, name: "tenants", fields: { seller: "Field__document.aa0000000000000000000002" } };

        expect(overSystemEntity(seed(), file)).toEqual({
            ...seed(),
            fields: { name: "Field__string.69f0e00100000000000000a1", timezone: "Field__string.69f0e00100000000000000a3", seller: "Field__document.aa0000000000000000000002" },
        });
    });

    it("lets the file win key by key, a field of the system's entity included", () => {
        const file: IValues = { label: "Mandant", defaultDisplay: "Display.aa0000000000000000000003", fields: { timezone: "Field__string.aa0000000000000000000004" } };
        const merged = overSystemEntity(seed(), file);

        expect(merged.label).toBe("Mandant");
        expect(merged.defaultDisplay).toBe("Display.aa0000000000000000000003");
        expect(merged.disableTenantScope).toBe(true);
        expect(merged.fields).toEqual({ name: "Field__string.69f0e00100000000000000a1", timezone: "Field__string.aa0000000000000000000004" });
    });

    it("changes neither the system's entity nor the file", () => {
        const system = seed();
        const file: IValues = { fields: { seller: "Field__document.aa0000000000000000000002" } };
        overSystemEntity(system, file);

        expect(system).toEqual(seed());
        expect(file).toEqual({ fields: { seller: "Field__document.aa0000000000000000000002" } });
    });
});
