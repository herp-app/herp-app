import type { IBundle, IEntity } from "herp-types";
import type { BundleNameLookup } from "../../../../../utils/bundleDirectory";
import { describe, expect, it } from "vitest";
import { bundleNameOf, bundleNamesByHid, entityContentTypeOf, unwrapList } from "../../../../../utils/bundleDirectory";
import {
    acceptsAnyEntity,
    entityHidsToReferences,
    normalizeReferences,
    referencesToEntityHids,
    sameReferences,
} from "./referenceTargets";

/**
 * @file Specs for the field editor's `references` conversion of a referenceMultiple: picked Entity
 * hids <-> stored content types (`Content__<bundle>__<entity>`), the empty = any entity rule,
 * that nothing stored gets lost on the way through the picker, and that an entity whose bundle is
 * not known yields no type. The bundle name lookup is the strict one of the bundle directory.
 */

const bundles: IBundle[] = [
    { _hid: "Bundle.aaa", type: "bundle", name: "crm", label: "CRM" },
    { _hid: "Bundle.bbb", type: "bundle", name: "sales", label: "Sales" },
];
const bundleNameByHid = bundleNamesByHid(bundles);
const nameOf: BundleNameLookup = (bundle) => bundleNameOf(bundle, bundleNameByHid);

function entity(hid: string, bundle: string | IBundle, name: string): IEntity {
    return { _hid: hid, type: "entity", bundle, name, label: name, fields: {} };
}

const customers = entity("Entity.c1", "Bundle.aaa", "customers");
const orders = entity("Entity.o1", "Bundle.bbb", "orders");
// Bundle populated instead of a hid — the name comes from the object.
const inquiries = entity("Entity.i1", bundles[1], "inquiries");
const entities = [customers, orders, inquiries];
// Its bundle hid is not in the /bundles map: no bundle name, so no content type.
const orphan = entity("Entity.x1", "Bundle.zzz", "things");

describe("acceptsAnyEntity", () => {
    it("is true without references or with an empty list", () => {
        expect(acceptsAnyEntity(undefined)).toBe(true);
        expect(acceptsAnyEntity(null)).toBe(true);
        expect(acceptsAnyEntity([])).toBe(true);
    });

    it("is false once an entity is listed", () => {
        expect(acceptsAnyEntity([{ type: "Content__crm__customers" }])).toBe(false);
    });
});

describe("entityContentTypeOf with the bundle list", () => {
    it("builds Content__<bundleName>__<entityName> from a bundle hid", () => {
        expect(entityContentTypeOf(customers, nameOf)).toBe("Content__crm__customers");
    });

    it("reads the bundle name of a populated bundle", () => {
        expect(entityContentTypeOf(inquiries, nameOf)).toBe("Content__sales__inquiries");
    });

    it("gives no type when the bundle name is not known, instead of using the bundle hid", () => {
        expect(entityContentTypeOf(orphan, nameOf)).toBeUndefined();
        // A hid of another type is no bundle name either.
        expect(entityContentTypeOf(entity("Entity.x2", "Entity.c1", "things"), nameOf)).toBeUndefined();
    });
});

describe("normalizeReferences", () => {
    it("keeps type and a set path, drops entries without a type", () => {
        expect(normalizeReferences([
            { type: "Content__crm__customers" },
            { type: "Content__sales__orders", path: "customer" },
            { type: "" },
            { path: "x" },
            null,
            "Content__crm__customers",
        ])).toEqual([
            { type: "Content__crm__customers" },
            { type: "Content__sales__orders", path: "customer" },
        ]);
    });

    it("reads anything but a list as no references", () => {
        expect(normalizeReferences(undefined)).toEqual([]);
        expect(normalizeReferences({ type: "Content__crm__customers" })).toEqual([]);
    });
});

describe("referencesToEntityHids", () => {
    it("maps stored content types to entity hids in stored order", () => {
        const result = referencesToEntityHids(
            [{ type: "Content__sales__orders" }, { type: "Content__crm__customers" }],
            entities,
            nameOf,
        );
        expect(result.entityHids).toEqual(["Entity.o1", "Entity.c1"]);
        expect(result.unmatched).toEqual([]);
    });

    it("reports types no known entity stands for as unmatched", () => {
        const result = referencesToEntityHids(
            [{ type: "Content__crm__customers" }, { type: "Content__gone__things", path: "a" }],
            entities,
            nameOf,
        );
        expect(result.entityHids).toEqual(["Entity.c1"]);
        expect(result.unmatched).toEqual([{ type: "Content__gone__things", path: "a" }]);
    });

    it("matches no entry to an entity whose bundle is not known", () => {
        const stored = [{ type: "Content__Bundle.zzz__things" }, { type: "Content__crm__customers" }];
        const result = referencesToEntityHids(stored, [...entities, orphan], nameOf);
        expect(result.entityHids).toEqual(["Entity.c1"]);
        expect(result.unmatched).toEqual([{ type: "Content__Bundle.zzz__things" }]);
    });

    it("gives an empty selection for an empty list (any entity)", () => {
        expect(referencesToEntityHids([], entities, nameOf)).toEqual({ entityHids: [], unmatched: [] });
    });
});

describe("entityHidsToReferences", () => {
    it("maps picked entity hids to content types", () => {
        expect(entityHidsToReferences(["Entity.c1", "Entity.i1"], entities, nameOf, [])).toEqual([
            { type: "Content__crm__customers" },
            { type: "Content__sales__inquiries" },
        ]);
    });

    it("gives an empty list when nothing is picked — any content entity", () => {
        const next = entityHidsToReferences([], entities, nameOf, [{ type: "Content__crm__customers" }]);
        expect(next).toEqual([]);
        expect(acceptsAnyEntity(next)).toBe(true);
    });

    it("accepts populated entities and skips empty rows and unknown hids", () => {
        expect(entityHidsToReferences(
            [{ _hid: "Entity.o1" }, "", null, "Entity.unknown"],
            entities,
            nameOf,
            [],
        )).toEqual([{ type: "Content__sales__orders" }]);
    });

    it("writes no type for a picked entity whose bundle is not known", () => {
        expect(entityHidsToReferences(["Entity.x1", "Entity.o1"], [...entities, orphan], nameOf, [])).toEqual([
            { type: "Content__sales__orders" },
        ]);
    });

    it("counts an entity picked twice once", () => {
        expect(entityHidsToReferences(["Entity.c1", "Entity.c1"], entities, nameOf, [])).toEqual([
            { type: "Content__crm__customers" },
        ]);
    });

    it("keeps the path of an entry that stays picked", () => {
        const previous = [{ type: "Content__sales__orders", path: "customer" }];
        expect(entityHidsToReferences(["Entity.o1", "Entity.c1"], entities, nameOf, previous)).toEqual([
            { type: "Content__sales__orders", path: "customer" },
            { type: "Content__crm__customers" },
        ]);
    });

    it("carries unmatched stored entries along unchanged", () => {
        const previous = [{ type: "Content__gone__things" }, { type: "Content__crm__customers" }];
        expect(entityHidsToReferences(["Entity.o1"], entities, nameOf, previous)).toEqual([
            { type: "Content__sales__orders" },
            { type: "Content__gone__things" },
        ]);
    });

    it("round-trips a stored list unchanged", () => {
        const stored = [{ type: "Content__crm__customers" }, { type: "Content__sales__orders", path: "x" }];
        const { entityHids } = referencesToEntityHids(stored, entities, nameOf);
        const next = entityHidsToReferences(entityHids, entities, nameOf, stored);
        expect(sameReferences(next, stored)).toBe(true);
    });
});

describe("sameReferences", () => {
    it("compares type, path and order", () => {
        expect(sameReferences([{ type: "A" }], [{ type: "A" }])).toBe(true);
        expect(sameReferences([{ type: "A", path: "p" }], [{ type: "A" }])).toBe(false);
        expect(sameReferences([{ type: "A" }, { type: "B" }], [{ type: "B" }, { type: "A" }])).toBe(false);
        expect(sameReferences([], [])).toBe(true);
    });
});

describe("unwrapList", () => {
    it("accepts a raw array, an IListResponse envelope or nothing", () => {
        expect(unwrapList(bundles)).toBe(bundles);
        expect(unwrapList({ data: bundles, length: 2 })).toBe(bundles);
        expect(unwrapList<IBundle>(undefined)).toEqual([]);
    });
});
