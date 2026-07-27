import { describe, it, expect } from "vitest";
import type { IBundle } from "herp-types";
import { entityBundleFilterJson, unwrapConfigList } from "./WorkflowEntityReferenceWidget";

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

const salesBundle = createBundle();
const stockBundle = createBundle({ _hid: "Bundle.000000000000000000000002", name: "stock", label: "Stock" });
const bundles: IBundle[] = [salesBundle, stockBundle];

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

// ── entityBundleFilterJson ─────────────────────────────────────────────────

describe("entityBundleFilterJson", () => {
    it("maps the sibling bundle NAME to a hid $eq filter (entities store the bundle as hid)", () => {
        expect(entityBundleFilterJson(bundles, "stock")).toBe(JSON.stringify({
            _hid: "",
            fields: { bundle: { $eq: "Bundle.000000000000000000000002" } },
        }));
    });

    it("returns undefined (unfiltered list) without a sibling bundle value", () => {
        expect(entityBundleFilterJson(bundles, undefined)).toBeUndefined();
        expect(entityBundleFilterJson(bundles, null)).toBeUndefined();
        expect(entityBundleFilterJson(bundles, "")).toBeUndefined();
        expect(entityBundleFilterJson(bundles, 42)).toBeUndefined();
    });

    it("returns undefined for runtime {{...}} expressions (no design-time scoping possible)", () => {
        expect(entityBundleFilterJson(bundles, "{{context(bundle)}}")).toBeUndefined();
        expect(entityBundleFilterJson(bundles, "sales{{context(x)}}")).toBeUndefined();
    });

    it("returns undefined for an unknown/stale bundle name or a still-loading list", () => {
        expect(entityBundleFilterJson(bundles, "ghost")).toBeUndefined();
        expect(entityBundleFilterJson([], "sales")).toBeUndefined();
    });
});
