import type { IConfigChange, IMigrationOperation } from "herp-types";
import { describe, expect, it } from "vitest";
import {
    type AppConfiguration, changeChipOf, changeSummary, changesOf, configurationDetail, configurationLabel, dockDetail,
    groupByBundle, isDock, kindOf, operationSummary, orderByChange, typeSummary,
} from "./reviewConfiguration";

/**
 * @file Spec of the pure helpers of the install review: the groups of the delivered configuration
 * by bundle, the summaries of a bundle, the label and second line of one object, the order of
 * the objects by their kind of change, and the short text of a migration operation. The change of
 * each document is found by its position, so two documents with one hid keep their own change. And
 * docks, the objects of another unit the app only adds entries to: which documents they are, their
 * chip and the line that says what is added.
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
        // The same objects, not copies: the change of a document is looked up by the object.
        expect(groups[0].configurations[1]).toBe(ENTITY);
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

describe("changesOf and kindOf", () => {
    it("reads the kind of change of a document from the change at its position", () => {
        const changes = changesOf([BUNDLE, ENTITY], [
            { hid: String(BUNDLE._hid), kind: "unchanged" },
            { hid: String(ENTITY._hid), kind: "update" },
        ]);

        expect(kindOf(changes, BUNDLE)).toBe("unchanged");
        expect(kindOf(changes, ENTITY)).toBe("update");
        expect(kindOf(changes, MENU)).toBeUndefined();
    });

    it("keeps the kinds of a core form and a feature dock with the same hid apart, and only the dock is a dock", () => {
        const FORM_HID = "Form.6b0eab26b733506b924ca22f";
        const FEATURE_HID = "Feature.6b0eab26de8a61c8565e403b";
        const coreForm = configuration({ _hid: FORM_HID, type: "form", bundle: BUNDLE_HID, name: "parcelForm", label: "Parcel", layouts: [] });
        const featureDock = configuration({ _hid: FORM_HID, type: "form", bundle: BUNDLE_HID, name: "parcelForm", feature: FEATURE_HID, layouts: [] });
        const changes = changesOf([coreForm, featureDock], [
            { hid: FORM_HID, kind: "create" },
            { hid: FORM_HID, kind: "update", dock: true, feature: FEATURE_HID },
        ]);

        expect(kindOf(changes, coreForm)).toBe("create");
        expect(kindOf(changes, featureDock)).toBe("update");
        expect(isDock(changes, coreForm)).toBe(false);
        expect(isDock(changes, featureDock)).toBe(true);
        // Each document counts on its own in the summary of the whole review.
        expect(changes.size).toBe(2);
    });

    it("uses no change whose hid is not the hid of the document at its position", () => {
        const changes = changesOf([ENTITY, MENU], [{ hid: String(MENU._hid), kind: "create" }]);

        expect(kindOf(changes, ENTITY)).toBeUndefined();
        expect(kindOf(changes, MENU)).toBeUndefined();
        expect(changes.size).toBe(0);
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

    it("reads the docks from the changes of the core, document by document", () => {
        const delivered: Array<IConfigChange> = [
            { hid: String(ENTITY._hid), kind: "create" },
            { hid: String(ENTITY_DOCK._hid), kind: "update", dock: true },
        ];
        const changes = changesOf([ENTITY, ENTITY_DOCK], delivered);

        expect(isDock(changes, ENTITY)).toBe(false);
        expect(isDock(changes, ENTITY_DOCK)).toBe(true);
        expect(isDock(changes, MENU)).toBe(false);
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

    it("does not take the feature a dock belongs to for a list it adds entries to", () => {
        const featureDock = configuration({ ...FORM_DOCK, feature: "Feature.6b0eab26de8a61c8565e403b" });

        expect(dockDetail(featureDock, translate)).toBe("Adds entries to: layouts");
    });
});
