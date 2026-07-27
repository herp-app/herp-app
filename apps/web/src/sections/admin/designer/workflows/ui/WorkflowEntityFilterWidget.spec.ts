import { describe, expect, it } from "vitest";
import type { IFilter } from "herp-types";
import { WORKFLOW_NODE_TYPES } from "herp-types";
import {
    entityContentType,
    entityFilterStorage,
    hasFilterableFields,
    isLossyEntityFilter,
    normalizeEntityFilterFields,
    shouldFallbackToRawEditor,
    storedFilterToWidgetValue,
    widgetValueToStoredFilter,
} from "./WorkflowEntityFilterWidget";
import { parseContentType } from "../../../../../utils/helper";

/** Parse a widget value back for structural assertions. */
function parsed(widgetValue: string | null | undefined): IFilter | undefined {
    return typeof widgetValue === "string" ? JSON.parse(widgetValue) as IFilter : undefined;
}

// ── entityFilterStorage (node type → stored shape) ─────────────────────────

describe("entityFilterStorage", () => {
    it("maps the fetch node to the IFilter wrapper and the scheduled query to the plain conditions map", () => {
        expect(entityFilterStorage(WORKFLOW_NODE_TYPES.fetch)).toBe("filter");
        expect(entityFilterStorage(WORKFLOW_NODE_TYPES.triggerScheduledQuery)).toBe("conditions");
    });

    it("offers no builder for foreign node types", () => {
        expect(entityFilterStorage("workflow/logic/if")).toBeUndefined();
        expect(entityFilterStorage(undefined)).toBeUndefined();
    });
});

// ── entityContentType (filterSchema binding format) ────────────────────────

describe("entityContentType", () => {
    it("produces the content-type string the filter widget's parser expects", () => {
        const contentType = entityContentType("his", "orders");
        expect(contentType).toBe("Content__his__orders");
        // Cross-check with the ACTUAL parser FieldFilterChips uses.
        expect(parseContentType(contentType)).toEqual({ bundle: "his", entity: "orders" });
    });
});

// ── normalizeEntityFilterFields (short forms, group-aware) ─────────────────

describe("normalizeEntityFilterFields", () => {
    it("wraps short-form literals in $eq and keeps operator maps as-is", () => {
        expect(normalizeEntityFilterFields({ status: "open", amount: { $gt: 5 } }))
            .toEqual({ status: { $eq: "open" }, amount: { $gt: 5 } });
    });

    it("recurses through $and/$or branches WITHOUT wrapping the group arrays", () => {
        expect(normalizeEntityFilterFields({ $or: [{ status: "open" }, { amount: { $gt: 1 } }] }))
            .toEqual({ $or: [{ status: { $eq: "open" } }, { amount: { $gt: 1 } }] });
    });

    it("passes other $-keys through untouched (the lossy gate decides)", () => {
        const nor = { $nor: [{ status: { $eq: "open" } }] };
        expect(normalizeEntityFilterFields(nor)).toEqual(nor);
    });
});

// ── storedFilterToWidgetValue (node value → chips JSON string) ─────────────

describe("storedFilterToWidgetValue", () => {
    it("treats absent and empty values as no filter (null)", () => {
        expect(storedFilterToWidgetValue(undefined)).toBeNull();
        expect(storedFilterToWidgetValue(null)).toBeNull();
        expect(storedFilterToWidgetValue("")).toBeNull();
        expect(storedFilterToWidgetValue({})).toBeNull();
    });

    it("wraps a plain conditions map (scheduled query storage) into the IFilter JSON", () => {
        const value = storedFilterToWidgetValue({ status: { $eq: "open" } });
        expect(parsed(value)?.fields).toEqual({ status: { $eq: "open" } });
    });

    it("accepts the fetch node's IFilter wrapper storage", () => {
        const value = storedFilterToWidgetValue({ _hid: "", fields: { amount: { $gt: 5 } } });
        expect(parsed(value)?.fields).toEqual({ amount: { $gt: 5 } });
    });

    it("accepts hand-written JSON string configs via the shared parser", () => {
        const value = storedFilterToWidgetValue('{"status": {"$eq": "open"}}');
        expect(parsed(value)?.fields).toEqual({ status: { $eq: "open" } });
    });

    it("normalizes mingo short-form literals to $eq for the builder", () => {
        const value = storedFilterToWidgetValue({ status: "open" });
        expect(parsed(value)?.fields).toEqual({ status: { $eq: "open" } });
    });

    it("keeps {{...}} expression strings in condition values verbatim", () => {
        const value = storedFilterToWidgetValue({ updatedAt: { $lt: "{{date(now-7d)}}" } });
        expect(parsed(value)?.fields).toEqual({ updatedAt: { $lt: "{{date(now-7d)}}" } });
    });

    it("returns undefined for unreadable values — the raw editor keeps them", () => {
        expect(storedFilterToWidgetValue("{broken json")).toBeUndefined();
        expect(storedFilterToWidgetValue(42)).toBeUndefined();
        expect(storedFilterToWidgetValue([1, 2])).toBeUndefined();
    });
});

// ── widgetValueToStoredFilter (chips JSON string → node value) ─────────────

describe("widgetValueToStoredFilter", () => {
    const chipsJson = JSON.stringify({ _hid: "", fields: { status: { $eq: "open" } } });

    it("stores the IFilter wrapper for the fetch node's filter input", () => {
        expect(widgetValueToStoredFilter(chipsJson, "filter")).toEqual({
            _hid: "",
            fields: { status: { $eq: "open" } },
        });
    });

    it("stores the plain mingo conditions map for the scheduled query trigger", () => {
        expect(widgetValueToStoredFilter(chipsJson, "conditions")).toEqual({ status: { $eq: "open" } });
    });

    it("stores null for cleared and empty filters", () => {
        expect(widgetValueToStoredFilter(null, "filter")).toBeNull();
        expect(widgetValueToStoredFilter("", "conditions")).toBeNull();
        expect(widgetValueToStoredFilter(JSON.stringify({ _hid: "", fields: {} }), "conditions")).toBeNull();
        expect(widgetValueToStoredFilter(undefined, "filter")).toBeNull();
    });

    it("round-trips {{...}} expression values through both storages", () => {
        const conditions = { updatedAt: { $lt: "{{date(now-7d)}}" }, owner: { $eq: "{{context(currentUser:/_hid)}}" } };

        const conditionsTrip = widgetValueToStoredFilter(storedFilterToWidgetValue(conditions), "conditions");
        expect(conditionsTrip).toEqual(conditions);

        const filterStored = { _hid: "", fields: conditions };
        const filterTrip = widgetValueToStoredFilter(storedFilterToWidgetValue(filterStored), "filter");
        expect(filterTrip).toEqual(filterStored);
    });
});

// ── isLossyEntityFilter (builder representability gate) ────────────────────

describe("isLossyEntityFilter", () => {
    it("treats absent, empty and flat operator-map filters as representable", () => {
        expect(isLossyEntityFilter(undefined)).toBe(false);
        expect(isLossyEntityFilter({})).toBe(false);
        expect(isLossyEntityFilter({ status: { $eq: "open" }, amount: { $gt: 5, $lt: 10 } })).toBe(false);
    });

    it("treats $and/$or groups of operator maps as representable (unlike the context builder)", () => {
        expect(isLossyEntityFilter({
            $or: [{ status: { $eq: "open" } }, { amount: { $gt: 100 } }],
        })).toBe(false);
    });

    it("normalizes short forms — top level AND inside groups — as not lossy", () => {
        expect(isLossyEntityFilter({ status: "open" })).toBe(false);
        expect(isLossyEntityFilter({ $or: [{ status: "open" }, { amount: { $gt: 1 } }] })).toBe(false);
    });

    it("flags shapes the FilterWidget converter drops", () => {
        // $nor is no FilterWidget group operator.
        expect(isLossyEntityFilter({ $nor: [{ status: { $eq: "open" } }] })).toBe(true);
        // Null-valued conditions are dropped by the converter's emit.
        expect(isLossyEntityFilter({ status: { $eq: null } })).toBe(true);
    });

    it("flags semantically identical reshapes too — conservative by design", () => {
        // A single-branch $and collapses to its branch on re-emit.
        expect(isLossyEntityFilter({ $and: [{ status: { $eq: "open" } }] })).toBe(true);
    });

    it("flags unreadable values — never replace them blindly", () => {
        expect(isLossyEntityFilter("{broken json")).toBe(true);
        expect(isLossyEntityFilter([1])).toBe(true);
    });
});

// ── hasFilterableFields ────────────────────────────────────────────────────

describe("hasFilterableFields", () => {
    it("accepts a schema with at least one filterable field", () => {
        expect(hasFilterableFields({ filters: { items: { fields: { status: { fieldType: "block" } } } } })).toBe(true);
    });

    it("rejects absent, empty and underscore-only schemas", () => {
        expect(hasFilterableFields(undefined)).toBe(false);
        expect(hasFilterableFields({})).toBe(false);
        expect(hasFilterableFields({ filters: { items: { fields: {} } } })).toBe(false);
        expect(hasFilterableFields({ filters: { items: { fields: { _hid: {} } } } })).toBe(false);
    });
});

// ── shouldFallbackToRawEditor ──────────────────────────────────────────────

describe("shouldFallbackToRawEditor", () => {
    const editable = {
        storage: "filter" as const,
        bundleName: "his",
        entityName: "orders",
        widgetValue: null,
        lossy: false,
        schemaQueryFailed: false,
        schemaEmpty: false,
    };

    it("offers the builder when the binding resolves and the value is representable", () => {
        expect(shouldFallbackToRawEditor(editable)).toBe(false);
    });

    it("falls back without a supported node type or static entity binding", () => {
        expect(shouldFallbackToRawEditor({ ...editable, storage: undefined })).toBe(true);
        expect(shouldFallbackToRawEditor({ ...editable, bundleName: undefined })).toBe(true);
        expect(shouldFallbackToRawEditor({ ...editable, entityName: undefined })).toBe(true);
    });

    it("falls back on unreadable or lossy values and unusable schemas", () => {
        expect(shouldFallbackToRawEditor({ ...editable, widgetValue: undefined })).toBe(true);
        expect(shouldFallbackToRawEditor({ ...editable, lossy: true })).toBe(true);
        expect(shouldFallbackToRawEditor({ ...editable, schemaQueryFailed: true })).toBe(true);
        expect(shouldFallbackToRawEditor({ ...editable, schemaEmpty: true })).toBe(true);
    });
});
