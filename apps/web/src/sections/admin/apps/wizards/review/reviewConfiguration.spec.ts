import type { IMigrationOperation } from "herp-types";
import { describe, expect, it } from "vitest";
import {
    type AppConfiguration, changeChipOf, changeSummary, configurationDetail, configurationLabel, dockDetail, dockedHidsOf,
    groupByBundle, kindOf, operationSummary, orderByChange, typeSummary,
} from "./reviewConfiguration";

/**
 * @file Spec of the pure helpers of the install review: the groups of the delivered configuration
 * by bundle, the summaries of a bundle, the label and second line of one object, the order of
 * the objects by their kind of change, and the short text of a migration operation. And docks, the
 * objects of another party the app only adds entries to: which hids they are, their chip and the
 * line that says what is added.
 */

const configuration = (values: Record<string, unknown>): AppConfiguration => values as unknown as AppConfiguration;

const BUNDLE_HID = "Bundle.6af000000000000000000001";
const OTHER_BUNDLE_HID = "Bundle.6af000000000000000000002";
const BUNDLE = configuration({ _hid: BUNDLE_HID, type: "bundle", name: "shipping" });
const ENTITY = configuration({ _hid: "Entity.6af000000000000000000003", type: "entity", bundle: BUNDLE_HID, name: "parcel", label: "Parcel" });
const MENU = configuration({ _hid: "Menu.6af000000000000000000004", type: "menu", bundle: BUNDLE_HID, name: "parcelAdd", label: "Add" });
const FOREIGN = configuration({ _hid: "Field.6af000000000000000000005", type: "field", bundle: OTHER_BUNDLE_HID, name: "weight" });

const translate = (text: string): string => text;

describe("groupByBundle", () => {
    it("groups the objects by their bundle and names only a bundle the app ships", () => {
        const groups = groupByBundle([BUNDLE, ENTITY, FOREIGN, MENU]);

        expect(groups.map((group) => [group.hid, group.name, group.configurations.length])).toEqual([
            [BUNDLE_HID, "shipping", 3],
            [OTHER_BUNDLE_HID, undefined, 1],
        ]);
        expect(groups[0].configurations).toEqual([BUNDLE, ENTITY, MENU]);
    });
});

describe("changeSummary", () => {
    it("counts the kinds in the order new, changed, unknown, unchanged and leaves out a kind without objects", () => {
        expect(changeSummary(["unchanged", "create", "update", "unchanged", "create"], translate)).toBe("2 new · 1 changed · 2 unchanged");
        expect(changeSummary(["unknown"], translate)).toBe("1 unknown");
        expect(changeSummary([], translate)).toBe("");
    });
});

describe("typeSummary", () => {
    it("counts the objects by their type", () => {
        expect(typeSummary([BUNDLE, ENTITY, MENU, configuration({ type: "menu" })])).toBe("1 bundle · 1 entity · 2 menu");
    });
});

describe("kindOf", () => {
    it("reads the kind of change of an object by its hid", () => {
        const changes = new Map([[String(ENTITY._hid), "update" as const]]);

        expect(kindOf(changes, ENTITY)).toBe("update");
        expect(kindOf(changes, MENU)).toBeUndefined();
    });
});

describe("orderByChange", () => {
    it("puts new first, then changed, unknown and unchanged, and keeps the delivered order inside a kind", () => {
        const ordered = orderByChange([BUNDLE, ENTITY, MENU, FOREIGN], ["unchanged", "update", "create", "update"]);

        expect(ordered.map((entry) => [entry.configuration, entry.kind, entry.index])).toEqual([
            [MENU, "create", 2],
            [ENTITY, "update", 1],
            [FOREIGN, "update", 3],
            [BUNDLE, "unchanged", 0],
        ]);
    });

    it("ranks an object without a kind like an unknown one", () => {
        const ordered = orderByChange([BUNDLE, ENTITY, MENU], ["unchanged", undefined, "unknown"]);

        expect(ordered.map((entry) => entry.index)).toEqual([1, 2, 0]);
    });
});

describe("configurationLabel and configurationDetail", () => {
    it("takes the label, or the hid for an object without any readable text", () => {
        expect(configurationLabel(ENTITY)).toBe("Parcel");
        expect(configurationLabel(configuration({ _hid: "Translation.6af000000000000000000006", type: "translation" }))).toBe("Translation.6af000000000000000000006");
    });

    it("takes the description as second line, else the name when it differs from the label", () => {
        expect(configurationDetail(configuration({ ...MENU, description: "Adds a parcel" }), "Add")).toBe("Adds a parcel");
        expect(configurationDetail(MENU, "Add")).toBe("parcelAdd");
        expect(configurationDetail(MENU, "parcelAdd")).toBeUndefined();
    });
});

describe("operationSummary", () => {
    it("names the entity, the name or field and the key an operation touches", () => {
        const operation = (params: Record<string, unknown>): IMigrationOperation => ({ action: "addField", params } as unknown as IMigrationOperation);

        expect(operationSummary(operation({ entity: "parcel", name: "weight" }))).toBe("parcel · weight");
        expect(operationSummary(operation({ entity: "parcel", field: "weight", key: "unit" }))).toBe("parcel · weight · unit");
        expect(operationSummary(operation({}))).toBe("");
    });
});

describe("docks", () => {
    const ENTITY_DOCK = configuration({ _hid: "Entity.6af000000000000000000006", type: "entity", bundle: OTHER_BUNDLE_HID, name: "product", fields: { priceTable: "Field__document.6af000000000000000000007", taxScheme: "Field__enumeration.6af000000000000000000008" } });
    const FORM_DOCK = configuration({ _hid: "Form.6af000000000000000000009", type: "form", bundle: OTHER_BUNDLE_HID, name: "productForm", layouts: [{ layout: "Layout.6af00000000000000000000a", slots: [] }] });

    it("reads the docked hids from the changes of the core", () => {
        const docked = dockedHidsOf([
            { hid: String(ENTITY._hid), kind: "create" },
            { hid: String(ENTITY_DOCK._hid), kind: "update", dock: true },
        ]);
        expect([...docked]).toEqual([ENTITY_DOCK._hid]);
    });

    it("says of a dock that it adds entries, and keeps the chips of every other object", () => {
        expect(changeChipOf("update", true).label).toBe("adds entries");
        expect(changeChipOf("unchanged", true).label).toBe("unchanged");
        expect(changeChipOf("update", false).label).toBe("changed");
        expect(changeChipOf("create", false).label).toBe("new");
    });

    it("names the fields docked into an entity and the lists a document gets entries in", () => {
        expect(dockDetail(ENTITY_DOCK, translate)).toBe("Docks fields: priceTable, taxScheme");
        expect(dockDetail(FORM_DOCK, translate)).toBe("Adds entries to: layouts");
    });
});
