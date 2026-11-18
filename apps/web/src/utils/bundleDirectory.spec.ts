import type { IBundle, IEntity } from "herp-types";
import { describe, expect, it } from "vitest";
import {
    BUNDLE_LIST_PATH,
    bundleNameOf,
    bundleNamesByHid,
    contentPathOf,
    entityContentTypeOf,
    isBundleHid,
    unwrapList,
    type BundleNameLookup,
} from "./bundleDirectory";

/**
 * @file Unit tests of the bundle directory helpers. A Bundle hid is looked up in the bundle list,
 * a populated bundle gives its name, a name stays a name, and an unknown hid or any other hid gives
 * nothing. The content path is built from the name and stays empty while the name is unknown. It
 * carries the hid only when the lookup hands the hid back (the hook does that after a 403). A
 * content type never carries a hid.
 */

const ORDERMANAGEMENT_HID = "Bundle.6179165c20b32aa362bfba11";
const UNKNOWN_HID = "Bundle.6179165c20b32aa362bfba99";

const bundles: IBundle[] = [
    { _hid: ORDERMANAGEMENT_HID, type: "bundle", name: "ordermanagement", label: "Order management" },
    { _hid: "Bundle.6179165c20b32aa362bfba12", type: "bundle", name: "crm", label: "CRM" },
];
const namesByHid = bundleNamesByHid(bundles);

/** The strict lookup, as the hook's `strictNameOf` does it. */
const strict: BundleNameLookup = (bundle) => bundleNameOf(bundle, namesByHid);

/** A lookup that hands a Bundle hid back unchanged, as the hook's `nameOf` does after a 403. */
const hidFallback: BundleNameLookup = (bundle) => (typeof bundle === "string" && isBundleHid(bundle) ? bundle : bundleNameOf(bundle, namesByHid));

/** No bundle list yet: only names and populated bundles are known. */
const loading: BundleNameLookup = (bundle) => bundleNameOf(bundle, {});

function entity(bundle: IEntity["bundle"], name: string): Pick<IEntity, "bundle" | "name"> {
    return { bundle, name };
}

describe("bundle list", () => {
    it("is read from /bundles", () => {
        expect(BUNDLE_LIST_PATH).toBe("/bundles");
    });

    it("maps every Bundle hid to its name", () => {
        expect(namesByHid).toEqual({ [ORDERMANAGEMENT_HID]: "ordermanagement", "Bundle.6179165c20b32aa362bfba12": "crm" });
    });

    it("reads a raw list and a list envelope", () => {
        expect(unwrapList(bundles)).toBe(bundles);
        expect(unwrapList({ data: bundles, length: 2 })).toBe(bundles);
        expect(unwrapList<IBundle>(null)).toEqual([]);
        expect(unwrapList<IBundle>(undefined)).toEqual([]);
    });
});

describe("isBundleHid", () => {
    it("knows a Bundle hid by its type, like the api does", () => {
        expect(isBundleHid(ORDERMANAGEMENT_HID)).toBe(true);
        expect(isBundleHid("Bundle.aaa")).toBe(true);
        expect(isBundleHid("ordermanagement")).toBe(false);
        expect(isBundleHid("Entity.6179165c20b32aa362bfba11")).toBe(false);
        expect(isBundleHid(undefined)).toBe(false);
    });
});

describe("bundleNameOf", () => {
    it("looks a Bundle hid up in the list", () => {
        expect(bundleNameOf(ORDERMANAGEMENT_HID, namesByHid)).toBe("ordermanagement");
    });

    it("gives the name of a populated bundle", () => {
        expect(bundleNameOf(bundles[1], namesByHid)).toBe("crm");
        expect(bundleNameOf(bundles[1], {})).toBe("crm");
    });

    it("looks up the hid of a populated bundle that carries no name", () => {
        expect(bundleNameOf({ _hid: ORDERMANAGEMENT_HID }, namesByHid)).toBe("ordermanagement");
        expect(bundleNameOf({ _hid: UNKNOWN_HID }, namesByHid)).toBeUndefined();
    });

    it("takes a name as it is, also before the list is there", () => {
        expect(bundleNameOf("ordermanagement", namesByHid)).toBe("ordermanagement");
        expect(bundleNameOf("ordermanagement", {})).toBe("ordermanagement");
    });

    it("gives nothing for an unknown Bundle hid, so it never stands in for a name", () => {
        expect(bundleNameOf(UNKNOWN_HID, namesByHid)).toBeUndefined();
        expect(bundleNameOf(ORDERMANAGEMENT_HID, {})).toBeUndefined();
    });

    it("gives nothing for any other hid, an empty value or a prototype key", () => {
        expect(bundleNameOf("Entity.6179165c20b32aa362bfba11", namesByHid)).toBeUndefined();
        expect(bundleNameOf("", namesByHid)).toBeUndefined();
        expect(bundleNameOf(undefined, namesByHid)).toBeUndefined();
        expect(bundleNameOf(null, namesByHid)).toBeUndefined();
        expect(bundleNameOf(42, namesByHid)).toBeUndefined();
        expect(bundleNameOf("Bundle.toString", namesByHid)).toBeUndefined();
    });
});

describe("contentPathOf", () => {
    it("builds the content path from the bundle name", () => {
        expect(contentPathOf(entity(ORDERMANAGEMENT_HID, "inquiry"), strict)).toBe("content/ordermanagement/inquiry");
        expect(contentPathOf(entity("crm", "customers"), strict)).toBe("content/crm/customers");
        expect(contentPathOf(entity(bundles[1], "customers"), strict)).toBe("content/crm/customers");
    });

    it("is empty while the bundle name is not known", () => {
        expect(contentPathOf(entity(ORDERMANAGEMENT_HID, "inquiry"), loading)).toBe("");
        expect(contentPathOf(entity(UNKNOWN_HID, "inquiry"), strict)).toBe("");
    });

    it("knows a name before the list is there", () => {
        expect(contentPathOf(entity("ordermanagement", "inquiry"), loading)).toBe("content/ordermanagement/inquiry");
    });

    it("carries the hid only when the lookup hands it back", () => {
        expect(contentPathOf(entity(UNKNOWN_HID, "inquiry"), hidFallback)).toBe(`content/${UNKNOWN_HID}/inquiry`);
        expect(contentPathOf(entity(ORDERMANAGEMENT_HID, "inquiry"), hidFallback)).toBe(`content/${ORDERMANAGEMENT_HID}/inquiry`);
    });

    it("is empty without an entity or an entity name", () => {
        expect(contentPathOf(undefined, strict)).toBe("");
        expect(contentPathOf(null, strict)).toBe("");
        expect(contentPathOf(entity(ORDERMANAGEMENT_HID, ""), strict)).toBe("");
    });
});

describe("entityContentTypeOf", () => {
    it("builds the content type from the bundle name", () => {
        expect(entityContentTypeOf(entity(ORDERMANAGEMENT_HID, "inquiry"), strict)).toBe("Content__ordermanagement__inquiry");
        expect(entityContentTypeOf(entity(bundles[1], "customers"), strict)).toBe("Content__crm__customers");
        expect(entityContentTypeOf(entity("crm", "customers"), loading)).toBe("Content__crm__customers");
    });

    it("gives no type while the bundle name is not known", () => {
        expect(entityContentTypeOf(entity(UNKNOWN_HID, "inquiry"), strict)).toBeUndefined();
        expect(entityContentTypeOf(entity(ORDERMANAGEMENT_HID, "inquiry"), loading)).toBeUndefined();
    });

    it("never builds a type with a hid, even when the lookup hands the hid back", () => {
        expect(entityContentTypeOf(entity(UNKNOWN_HID, "inquiry"), hidFallback)).toBeUndefined();
        expect(entityContentTypeOf(entity(ORDERMANAGEMENT_HID, "inquiry"), hidFallback)).toBeUndefined();
    });

    it("gives no type without an entity or an entity name", () => {
        expect(entityContentTypeOf(undefined, strict)).toBeUndefined();
        expect(entityContentTypeOf(entity(ORDERMANAGEMENT_HID, ""), strict)).toBeUndefined();
    });
});
