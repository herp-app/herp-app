import { describe, expect, it } from "vitest";
import type { IFilter } from "herp-types";
import { FILTER_STARTS_WITH_OPERATOR, buildStartsWithRegex, parseStartsWithRegexPrefix } from "herp-types";
import { Query } from "mingo";
import { buildIFilterFromState, buildStateFromIFilter } from "./filterWidgetConverter";
import { buildFilterSchemaInfo } from "./useFilterSchema";
import { createCondition, createGroup, isFilterCondition, type FilterCondition } from "./types";

/**
 * @file Spec of the filter widget converter: the stored shape of conditions, loading them back,
 * and the operators the schema offers for them (starts-with, nested part paths).
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** Minimal filter-form schema the way FilterFormSchema serves it: one string
 *  field (contains offered) and one enumeration field (no $regex). */
function schemaWithStringField(): IFilter {
    const stringValueField = (name: string, label: string) => ({
        type: "field", bundle: BUNDLE, fieldType: "string", name, label, optional: true,
    });
    return {
        filters: { items: { fields: {
            title: {
                type: "field", bundle: BUNDLE, fieldType: "block", name: "title", label: "Title",
                fields: {
                    $eq: stringValueField("equal", "equal"),
                    $regex: stringValueField("regex", "contains"),
                },
            },
            status: {
                type: "field", bundle: BUNDLE, fieldType: "block", name: "status", label: "Status",
                fields: {
                    $in: { type: "field", bundle: BUNDLE, fieldType: "multiple", name: "in", label: "one of" },
                },
            },
        } } },
    } as unknown as IFilter;
}

function stateWith(condition: Partial<FilterCondition>) {
    return createGroup("and", [createCondition(condition)]);
}

function singleCondition(filter: IFilter): FilterCondition {
    const state = buildStateFromIFilter(filter);
    expect(state.children).toHaveLength(1);
    const node = state.children[0];
    if (!isFilterCondition(node)) throw new Error("expected a condition node");
    return node;
}

// ── operator offering (builder dropdown) ───────────────────────────────────

describe("buildFilterSchemaInfo starts-with offering", () => {
    it("offers the virtual starts-with operator for string fields, right after contains", () => {
        const info = buildFilterSchemaInfo(schemaWithStringField());
        const keys = info.getOperatorsForField("title").map(op => op.key);
        expect(keys).toEqual(["$eq", "$regex", FILTER_STARTS_WITH_OPERATOR.key]);
    });

    it("does not offer starts-with without a $regex operator (non-string fields)", () => {
        const info = buildFilterSchemaInfo(schemaWithStringField());
        const keys = info.getOperatorsForField("status").map(op => op.key);
        expect(keys).not.toContain(FILTER_STARTS_WITH_OPERATOR.key);
    });

    it("serves a plain string value field for starts-with (reused from $regex, so switching contains <-> starts-with keeps the typed value)", () => {
        const info = buildFilterSchemaInfo(schemaWithStringField());
        const valueField = info.getValueField("title", FILTER_STARTS_WITH_OPERATOR.key);
        expect(valueField?.fieldType).toBe("string");
        expect(valueField?.fieldType).toBe(info.getValueField("title", "$regex")?.fieldType);
    });
});

// ── stored shape (state -> IFilter) ────────────────────────────────────────

describe("starts-with stored shape", () => {
    it("stores the portable anchored $regex without $options (case-sensitive like the builder's contains)", () => {
        const filter = buildIFilterFromState(stateWith({
            fieldPath: "title", operator: FILTER_STARTS_WITH_OPERATOR.key, value: "Ord",
        }));
        expect(filter?.fields).toEqual({ title: { $regex: "^Ord" } });
    });

    it("regex-escapes the prefix so metacharacters like '.' and '(' match literally", () => {
        const filter = buildIFilterFromState(stateWith({
            fieldPath: "title", operator: FILTER_STARTS_WITH_OPERATOR.key, value: "a.b(c)",
        }));
        expect(filter?.fields).toEqual({ title: { $regex: "^a\\.b\\(c\\)" } });

        // Starts-with semantics on mingo (the engine behind in-memory lists).
        const docs = [{ title: "a.b(c) print" }, { title: "aXb(c)" }, { title: "x a.b(c)" }];
        expect(new Query(filter?.fields ?? {}).find(docs).count()).toBe(1);
    });

    it("stores a {{...}} data-input prefix unescaped so pill resolution keeps working", () => {
        const pill = "{{context(currentUser:/currentUser)}}";
        const filter = buildIFilterFromState(stateWith({
            fieldPath: "createdBy", operator: FILTER_STARTS_WITH_OPERATOR.key, value: pill,
        }));
        expect(filter?.fields).toEqual({ createdBy: { $regex: `^${pill}` } });
    });
});

// ── loading stored filters (IFilter -> state) ──────────────────────────────

describe("starts-with loading", () => {
    it("renders a recognized anchored literal $regex as starts-with with the unescaped prefix", () => {
        const condition = singleCondition({ _hid: "", fields: { title: { $regex: "^a\\.b\\(c\\)" } } } as unknown as IFilter);
        expect(condition.operator).toBe(FILTER_STARTS_WITH_OPERATOR.key);
        expect(condition.value).toBe("a.b(c)");
    });

    it("renders an anchored {{...}} expression as starts-with with the verbatim pill", () => {
        const pill = "{{context(currentUser:/currentUser)}}";
        const condition = singleCondition({ _hid: "", fields: { createdBy: { $regex: `^${pill}` } } } as unknown as IFilter);
        expect(condition.operator).toBe(FILTER_STARTS_WITH_OPERATOR.key);
        expect(condition.value).toBe(pill);
    });

    it("keeps every other regex as the raw $regex condition (never destroyed)", () => {
        for (const pattern of ["Ord", "^Ord.*", "^\\d+", "^", "^Ord$"]) {
            const condition = singleCondition({ _hid: "", fields: { title: { $regex: pattern } } } as unknown as IFilter);
            expect(condition.operator).toBe("$regex");
            expect(condition.value).toBe(pattern);
        }
    });

    it("keeps an anchored $regex with an $options companion raw (hand-crafted pair, display stays honest)", () => {
        const stored = { _hid: "", fields: { title: { $regex: "^Ord", $options: "i" } } } as unknown as IFilter;
        const state = buildStateFromIFilter(stored);
        const operators = state.children.filter(isFilterCondition).map(condition => condition.operator);
        expect(operators).toEqual(["$regex", "$options"]);
        // ... and the pair survives a re-save unchanged.
        expect(buildIFilterFromState(state)?.fields).toEqual(stored.fields);
    });
});

// ── full round trip ────────────────────────────────────────────────────────

describe("starts-with round trip", () => {
    it("select starts-with -> stored shape -> reload renders starts-with again", () => {
        const saved = buildIFilterFromState(stateWith({
            fieldPath: "title", operator: FILTER_STARTS_WITH_OPERATOR.key, value: "Order (2024).",
        }));
        expect(saved?.fields).toEqual({ title: { $regex: buildStartsWithRegex("Order (2024).") } });

        const reloaded = singleCondition(saved as IFilter);
        expect(reloaded.fieldPath).toBe("title");
        expect(reloaded.operator).toBe(FILTER_STARTS_WITH_OPERATOR.key);
        expect(reloaded.value).toBe("Order (2024).");

        // ... and re-saving emits the identical wire shape.
        expect(buildIFilterFromState(stateWith(reloaded))?.fields).toEqual(saved?.fields);
    });

    it("escape helpers invert each other on metacharacter-heavy input", () => {
        const nasty = "a.b(c)[d]{e}|f*g+h?i^j$k\\l";
        expect(parseStartsWithRegexPrefix(buildStartsWithRegex(nasty))).toBe(nasty);
    });
});

// ── nested part paths (a dateRange part, a measure part) ───────────────────

/** FilterFormSchema keys a part of a composite field with "/" (range/start). */
function schemaWithRangeParts(): IFilter {
    const dateValueField = (name: string, label: string) => ({
        type: "field", bundle: BUNDLE, fieldType: "date", name, label, optional: true,
    });
    return {
        filters: { items: { fields: {
            "range/start": {
                type: "field", bundle: BUNDLE, fieldType: "block", name: "range/start", label: "Range - Start",
                fields: { $gte: dateValueField("gte", "greater or equal"), $lt: dateValueField("lt", "less") },
            },
            "range/end": {
                type: "field", bundle: BUNDLE, fieldType: "block", name: "range/end", label: "Range - End",
                fields: { $lt: dateValueField("lt", "less") },
            },
        } } },
    } as unknown as IFilter;
}

describe("nested part paths", () => {
    it("stores a part condition with a dot path", () => {
        const saved = buildIFilterFromState(stateWith({ fieldPath: "range/start", operator: "$gte", value: "2026-01-01T00:00" }));
        expect(saved?.fields).toEqual({ "range.start": { $gte: "2026-01-01T00:00" } });
    });

    it("loads a stored dot path back as the schema key, so the row finds its field", () => {
        const info = buildFilterSchemaInfo(schemaWithRangeParts());
        const saved = buildIFilterFromState(stateWith({ fieldPath: "range/start", operator: "$gte", value: "2026-01-01T00:00" }));
        const state = buildStateFromIFilter(saved, info.schemaPathOf);
        const node = state.children[0];
        if (!isFilterCondition(node)) throw new Error("expected a condition node");
        expect(node.fieldPath).toBe("range/start");
        expect(info.fieldOptions.map(option => option.path)).toContain(node.fieldPath);
        expect(info.getOperatorsForField(node.fieldPath ?? "").map(op => op.key)).toEqual(["$gte", "$lt"]);
        // ... and re-saving gives the same stored shape.
        expect(buildIFilterFromState(state)?.fields).toEqual(saved?.fields);
    });

    it("finds operators and value fields for a dot path too", () => {
        const info = buildFilterSchemaInfo(schemaWithRangeParts());
        expect(info.getOperatorsForField("range.end").map(op => op.key)).toEqual(["$lt"]);
        expect(info.getValueField("range.start", "$gte")?.fieldType).toBe("date");
    });

    it("keeps paths the schema does not know as they are", () => {
        const info = buildFilterSchemaInfo(schemaWithRangeParts());
        expect(info.schemaPathOf("nodes.n4.items")).toBe("nodes.n4.items");
        expect(info.schemaPathOf("range/start")).toBe("range/start");
        expect(info.schemaPathOf("range.start")).toBe("range/start");
    });
});
