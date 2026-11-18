import { describe, it, expect } from "vitest";
import type { IBundle } from "herp-types";
import { entityBundleFilterJson } from "./WorkflowEntityReferenceWidget";

/**
 * @file Spec of the bundle filter of the workflow entity picker. The sibling bundle NAME becomes a
 * hid `$eq` filter. Unwrapping the bundle list is tested with the bundle directory.
 */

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
