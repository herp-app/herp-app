import { describe, it, expect } from "vitest";
import type { IBundle, IEntity } from "herp-types";
import {
    bindingOptionLabel,
    buildBundleNameByHid,
    buildBundleOptions,
    buildEntityOptions,
    resolveEntityBundleName,
    unwrapConfigList,
    withStoredOption,
} from "./WorkflowEntityBindingWidgets";

// ── Fixtures ───────────────────────────────────────────────────────────────

function createBundle(overrides: Partial<IBundle> = {}): IBundle {
    return {
        _hid: "Bundle.000000000000000000000001",
        type: "bundle",
        name: "sales",
        label: "Sales",
        ...overrides,
    };
}

function createEntity(overrides: Partial<IEntity> = {}): IEntity {
    return {
        _hid: "Entity.000000000000000000000001",
        type: "entity",
        bundle: "Bundle.000000000000000000000001",
        name: "orders",
        label: "Orders",
        fields: {},
        ...overrides,
    };
}

const salesBundle = createBundle();
const stockBundle = createBundle({ _hid: "Bundle.000000000000000000000002", name: "stock", label: "Stock" });
const bundles: IBundle[] = [salesBundle, stockBundle];

const ordersEntity = createEntity();
const inquiriesEntity = createEntity({
    _hid: "Entity.000000000000000000000002",
    name: "inquiries",
    label: "Inquiries",
});
const articlesEntity = createEntity({
    _hid: "Entity.000000000000000000000003",
    bundle: "Bundle.000000000000000000000002",
    name: "articles",
    label: "Articles",
});
const entities: IEntity[] = [ordersEntity, inquiriesEntity, articlesEntity];

// ── unwrapConfigList ───────────────────────────────────────────────────────

describe("unwrapConfigList", () => {
    it("passes raw arrays through", () => {
        expect(unwrapConfigList([salesBundle])).toEqual([salesBundle]);
    });

    it("unwraps IListResponse envelopes", () => {
        expect(unwrapConfigList({ data: [salesBundle], length: 1 })).toEqual([salesBundle]);
    });

    it("returns [] for undefined/null", () => {
        expect(unwrapConfigList<IBundle>(undefined)).toEqual([]);
        expect(unwrapConfigList<IBundle>(null)).toEqual([]);
    });
});

// ── bundle hid → name mapping ──────────────────────────────────────────────

describe("buildBundleNameByHid / resolveEntityBundleName", () => {
    it("maps bundle hids to names", () => {
        expect(buildBundleNameByHid(bundles)).toEqual({
            "Bundle.000000000000000000000001": "sales",
            "Bundle.000000000000000000000002": "stock",
        });
    });

    it("resolves a string bundle hid via the map", () => {
        expect(resolveEntityBundleName(ordersEntity, buildBundleNameByHid(bundles))).toBe("sales");
    });

    it("resolves an embedded IBundle object directly", () => {
        const embedded = createEntity({ bundle: stockBundle });
        expect(resolveEntityBundleName(embedded, {})).toBe("stock");
    });

    it("falls back to the raw string when the hid is unknown", () => {
        const orphan = createEntity({ bundle: "Bundle.0000000000000000000000ff" });
        expect(resolveEntityBundleName(orphan, buildBundleNameByHid(bundles))).toBe("Bundle.0000000000000000000000ff");
    });
});

// ── option building ────────────────────────────────────────────────────────

describe("buildBundleOptions", () => {
    it("maps bundles to { name, label } options", () => {
        expect(buildBundleOptions(bundles)).toEqual([
            { name: "sales", label: "Sales" },
            { name: "stock", label: "Stock" },
        ]);
    });

    it("falls back to the name when a bundle has no label", () => {
        expect(buildBundleOptions([createBundle({ label: "" })])).toEqual([{ name: "sales", label: "sales" }]);
    });
});

describe("buildEntityOptions", () => {
    it("returns all entities when no bundle name is set", () => {
        expect(buildEntityOptions(entities, bundles)).toEqual([
            { name: "orders", label: "Orders" },
            { name: "inquiries", label: "Inquiries" },
            { name: "articles", label: "Articles" },
        ]);
    });

    it("filters entities to the given bundle name (entities carry the bundle as hid)", () => {
        expect(buildEntityOptions(entities, bundles, "sales")).toEqual([
            { name: "orders", label: "Orders" },
            { name: "inquiries", label: "Inquiries" },
        ]);
        expect(buildEntityOptions(entities, bundles, "stock")).toEqual([
            { name: "articles", label: "Articles" },
        ]);
    });

    it("filters entities carrying an embedded IBundle object", () => {
        const embedded = createEntity({ bundle: stockBundle, name: "shipments", label: "Shipments" });
        expect(buildEntityOptions([embedded], bundles, "stock")).toEqual([
            { name: "shipments", label: "Shipments" },
        ]);
        expect(buildEntityOptions([embedded], bundles, "sales")).toEqual([]);
    });

    it("returns [] for an unknown bundle name", () => {
        expect(buildEntityOptions(entities, bundles, "ghost")).toEqual([]);
    });
});

// ── stored-value handling ──────────────────────────────────────────────────

describe("withStoredOption", () => {
    const options = buildBundleOptions(bundles);

    it("keeps the options untouched when the stored value is present", () => {
        expect(withStoredOption(options, "sales")).toBe(options);
    });

    it("keeps the options untouched without a stored value", () => {
        expect(withStoredOption(options, null)).toBe(options);
    });

    it("appends an unknown stored value as a label-less option (legacy values must render, not be wiped)", () => {
        expect(withStoredOption(options, "legacyname")).toEqual([
            ...options,
            { name: "legacyname", label: "" },
        ]);
    });
});

describe("bindingOptionLabel", () => {
    it("formats `<label> (<name>)`", () => {
        expect(bindingOptionLabel({ name: "sales", label: "Sales" })).toBe("Sales (sales)");
    });

    it("falls back to the plain name for label-less (synthetic) options", () => {
        expect(bindingOptionLabel({ name: "legacyname", label: "" })).toBe("legacyname");
    });
});
