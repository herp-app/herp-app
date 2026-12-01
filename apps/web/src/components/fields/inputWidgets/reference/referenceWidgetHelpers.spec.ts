import { describe, it, expect } from "vitest";
import type { IFilter, IValues } from "herp-types";
import { Query } from "mingo";
import {
    autoSearchLabelFields,
    buildReferenceSearchFilter,
    deriveTypeSearchLabelFields,
    escapeRegexTerm,
    referenceOptionValue,
    searchableLabelFields,
    withRawValueOption,
    withoutFallbackConditions,
    parseFillFields,
    fillValuesFromItem,
    matchesReferenceFilter,
    referenceSearchFields,
    templateSearchFields,
    withReferencesAsHids,
    type ReferenceOption,
} from "./referenceWidgetHelpers";

/**
 * @file Tests of the pure helpers of the default reference widget: the stored value of an option,
 * the fields the server search looks at (the direct pills of the label template, else derived from
 * the loaded records), the server search filter, the raw value option, the fill mappings and the
 * filter check of a loaded record (also with its references loaded as objects).
 */

// ── Fixtures ───────────────────────────────────────────────────────────────

const bundleItem: IValues = {
    _hid: "Bundle.000000000000000000000001",
    type: "bundle",
    name: "his",
    label: "HIS",
};

const options: ReferenceOption[] = [
    { name: "HIS", value: "his", key: "Bundle.000000000000000000000001", visible: true },
    { name: "Stock", value: "stock", key: "Bundle.000000000000000000000002", visible: true },
];

// ── referenceOptionValue (valueKey storage) ────────────────────────────────

describe("referenceOptionValue", () => {
    it("stores the hid without a valueKey (default mode unchanged)", () => {
        expect(referenceOptionValue(bundleItem)).toBe("Bundle.000000000000000000000001");
    });

    it("stores values[valueKey] when a valueKey is configured", () => {
        expect(referenceOptionValue(bundleItem, "name")).toBe("his");
    });

    it("stringifies non-string valueKey values", () => {
        expect(referenceOptionValue({ ...bundleItem, position: 7 }, "position")).toBe("7");
    });

    it("falls back to the hid when the valueKey is missing or empty", () => {
        expect(referenceOptionValue(bundleItem, "missingKey")).toBe("Bundle.000000000000000000000001");
        expect(referenceOptionValue({ ...bundleItem, name: "" }, "name")).toBe("Bundle.000000000000000000000001");
    });
});

// ── withRawValueOption (valueKey display / legacy values) ──────────────────

describe("withRawValueOption", () => {
    it("returns the options unchanged in hid mode (no valueKey)", () => {
        expect(withRawValueOption(options, "legacyname")).toBe(options);
    });

    it("returns the options unchanged when the stored value is present", () => {
        expect(withRawValueOption(options, "his", "name")).toBe(options);
    });

    it("returns the options unchanged without a stored value", () => {
        expect(withRawValueOption(options, null, "name")).toBe(options);
        expect(withRawValueOption(options, undefined, "name")).toBe(options);
    });

    it("appends an unknown stored value as a raw synthetic option (legacy values stay displayable, never wiped)", () => {
        expect(withRawValueOption(options, "legacyname", "name")).toEqual([
            ...options,
            { name: "legacyname", value: "legacyname", key: "legacyname", visible: true },
        ]);
    });
});

// ── templateSearchFields / referenceSearchFields (fields of the label template) ──

const ADDRESS_TEMPLATE = "{{context(referencedContent:/name;defaultValue:-)}}, {{context(referencedContent:/city;defaultValue:-)}}";
const POSITION_TEMPLATE = "{{context(referencedContent:/position;defaultValue:-)}} · {{context(referencedContent:/product.title;defaultValue:-)}}";

describe("templateSearchFields", () => {
    it("takes the direct paths of the referenced record, not the nested ones", () => {
        expect(templateSearchFields(ADDRESS_TEMPLATE)).toEqual(["name", "city"]);
        expect(templateSearchFields(POSITION_TEMPLATE)).toEqual(["position"]);
    });

    it("has no field for a template without pills of the referenced record", () => {
        expect(templateSearchFields("{{context(referencedContent:/product.title)}}")).toEqual([]);
        expect(templateSearchFields("{{context(currentUser:/name)}}")).toEqual([]);
        expect(templateSearchFields("Select an Article")).toEqual([]);
        expect(templateSearchFields(undefined)).toEqual([]);
    });
});

describe("referenceSearchFields", () => {
    const entityTemplate = "{{context(referencedContent:/code;defaultValue:-)}} - {{context(referencedContent:/title;defaultValue:-)}}";

    it("searches the direct fields of the widget's label override first", () => {
        expect(referenceSearchFields({ widgetTemplate: ADDRESS_TEMPLATE, entityTemplate, autoFields: "label" })).toBe("name,city");
    });

    it("searches the direct fields of the entity's reference label without an override", () => {
        expect(referenceSearchFields({ entityTemplate, autoFields: "label" })).toBe("code,title");
        // An override without pills names nothing, the entity's label decides.
        expect(referenceSearchFields({ widgetTemplate: "Pick one", entityTemplate, autoFields: "label" })).toBe("code,title");
    });

    it("falls back to the fields derived from the loaded records", () => {
        expect(referenceSearchFields({ widgetTemplate: "{{context(referencedContent:/product.title)}}", entityTemplate, autoFields: "label" })).toBe("label");
        expect(referenceSearchFields({ autoFields: "title,name" })).toBe("title,name");
        expect(referenceSearchFields({})).toBeUndefined();
    });

    it("feeds buildReferenceSearchFilter with the fields of the template", () => {
        const searchFields = referenceSearchFields({ widgetTemplate: ADDRESS_TEMPLATE });
        expect(buildReferenceSearchFilter({ term: "ber", searchFields })?.fields).toEqual({ $or: [
            { name: { $regex: "ber", $options: "i" } },
            { city: { $regex: "ber", $options: "i" } },
        ] });
    });
});

// ── autoSearchLabelFields (derived search fields without a label template) ─

describe("autoSearchLabelFields", () => {
    it("returns undefined while nothing is loaded", () => {
        expect(autoSearchLabelFields(undefined)).toBeUndefined();
        expect(autoSearchLabelFields([])).toBeUndefined();
    });

    it("derives the same auto label key getLabel displays (name here)", () => {
        const customer: IValues = {
            _hid: "Content__masterdata__customers.000000000000000000000001",
            type: "customers",
            customerNumber: 1017,
            name: "ACME GmbH",
        };
        expect(autoSearchLabelFields([customer])).toBe("name");
    });

    it("unions distinct keys across items, comma-joined for buildReferenceSearchFilter", () => {
        const items: IValues[] = [
            { _hid: "X.000000000000000000000001", title: "A" },
            { _hid: "X.000000000000000000000002", name: "B" },
            { _hid: "X.000000000000000000000003", name: "C" },
        ];
        const derived = autoSearchLabelFields(items);
        expect(derived).toBe("title,name");
        const filter = buildReferenceSearchFilter({ term: "a", searchFields: derived });
        expect(filter?.fields).toEqual({ $or: [
            { title: { $regex: "a", $options: "i" } },
            { name: { $regex: "a", $options: "i" } },
        ] });
    });

    it("returns undefined when no item carries a display-worthy key (search stays off instead of guessing)", () => {
        const items: IValues[] = [
            { _hid: "X.000000000000000000000001", type: "x", deleted: false },
        ];
        expect(autoSearchLabelFields(items)).toBeUndefined();
    });
});

// ── deriveTypeSearchLabelFields (per-type derivation, referenceMultiple) ───

describe("deriveTypeSearchLabelFields", () => {
    const orderItems: IValues[] = [
        { _hid: "Content__his__orders.000000000000000000000001", title: "Order A" },
    ];
    const customerItems: IValues[] = [
        { _hid: "Content__masterdata__customers.000000000000000000000001", name: "ACME GmbH" },
    ];

    it("derives each target type's search field from ITS OWN loaded items", () => {
        const derived = deriveTypeSearchLabelFields({}, [
            { type: "Entity.orders", data: orderItems },
            { type: "Entity.customers", data: customerItems },
        ]);
        expect(derived).toEqual({ "Entity.orders": "title", "Entity.customers": "name" });
    });

    it("returns the SAME reference when nothing changed (setState latch, no re-render loop)", () => {
        const current = { "Entity.orders": "title" };
        expect(deriveTypeSearchLabelFields(current, [
            { type: "Entity.orders", data: orderItems },
        ])).toBe(current);
        expect(deriveTypeSearchLabelFields(current, [])).toBe(current);
    });

    it("latches: a type with no loaded/derivable items keeps its previous derivation (zero-hit search cannot un-derive)", () => {
        const current = { "Entity.orders": "title" };
        const derived = deriveTypeSearchLabelFields(current, [
            { type: "Entity.orders", data: [] },
            { type: "Entity.customers", data: undefined },
        ]);
        expect(derived).toBe(current);
    });

    it("adds newly derivable types without touching latched ones", () => {
        const current = { "Entity.orders": "title" };
        const derived = deriveTypeSearchLabelFields(current, [
            { type: "Entity.orders", data: [] },
            { type: "Entity.customers", data: customerItems },
        ]);
        expect(derived).toEqual({ "Entity.orders": "title", "Entity.customers": "name" });
        // input map is never mutated
        expect(current).toEqual({ "Entity.orders": "title" });
    });

    it("feeds buildReferenceSearchFilter PER TYPE: the term reaches each type's request on that type's field(s)", () => {
        const derived = deriveTypeSearchLabelFields({}, [
            { type: "Entity.orders", data: orderItems },
            { type: "Entity.customers", data: customerItems },
        ]);
        const term = "acme";
        expect(buildReferenceSearchFilter({ term, searchFields: derived["Entity.orders"] })?.fields)
            .toEqual({ $or: [{ title: { $regex: "acme", $options: "i" } }] });
        expect(buildReferenceSearchFilter({ term, searchFields: derived["Entity.customers"] })?.fields)
            .toEqual({ $or: [{ name: { $regex: "acme", $options: "i" } }] });
    });
});

// ── server-side search filter (portable $regex/$options) ──────────────────

describe("buildReferenceSearchFilter", () => {
    it("returns the base filter unchanged without a term", () => {
        const base: IFilter = { _hid: "", fields: { bundle: { $eq: "Bundle.000000000000000000000001" } } };
        expect(buildReferenceSearchFilter({ base, term: "" })).toBe(base);
        expect(buildReferenceSearchFilter({ term: "" })).toBeUndefined();
    });

    it("returns the base filter unchanged without searchable label fields", () => {
        expect(buildReferenceSearchFilter({ term: "ord" })).toBeUndefined();
        // nested/populated label paths cannot be matched server-side
        expect(buildReferenceSearchFilter({ term: "ord", searchFields: "bundle.name" })).toBeUndefined();
    });

    it("builds the PORTABLE { $regex, $options } form — no inline (?i) flag", () => {
        const filter = buildReferenceSearchFilter({ term: "ord", searchFields: "name" });
        expect(filter).toEqual({
            _hid: "",
            fields: { $or: [{ name: { $regex: "ord", $options: "i" } }] },
        });
        expect(JSON.stringify(filter)).not.toContain("(?i)");
    });

    it("escapes regex metacharacters so raw input matches literally", () => {
        expect(escapeRegexTerm("a.b(c)")).toBe("a\\.b\\(c\\)");
        const filter = buildReferenceSearchFilter({ term: "a.b", searchFields: "name" });
        expect(filter?.fields).toEqual({ $or: [{ name: { $regex: "a\\.b", $options: "i" } }] });
    });

    it("splits comma-separated label fields into $or branches", () => {
        expect(searchableLabelFields("name, label , bundle.name, ")).toEqual(["name", "label"]);
        const filter = buildReferenceSearchFilter({ term: "his", searchFields: "name,label" });
        expect(filter?.fields).toEqual({ $or: [
            { name: { $regex: "his", $options: "i" } },
            { label: { $regex: "his", $options: "i" } },
        ] });
    });

    it("merges an existing base filter via $and", () => {
        const base: IFilter = { _hid: "", fields: { deleted: { $ne: true } } };
        const filter = buildReferenceSearchFilter({ base, term: "ord", searchFields: "name" });
        expect(filter?.fields).toEqual({ $and: [
            { deleted: { $ne: true } },
            { $or: [{ name: { $regex: "ord", $options: "i" } }] },
        ] });
    });

    it("matches case-insensitively on mingo (the engine behind the /bundles and /entities lists)", () => {
        const filter = buildReferenceSearchFilter({ term: "ord", searchFields: "name" });
        const docs = [{ name: "Orders" }, { name: "articles" }];
        expect(new Query(filter?.fields ?? {}).find(docs).count()).toBe(1);

        // The previous inline-(?i) form is PCRE-only: JS RegExp construction
        // rejects it, which is exactly why the portable form exists.
        expect(() => new Query({ name: { $regex: "(?i)ord" } }).find(docs).count()).toThrow();
    });

    it("carries a starts-with condition from the reference field's `filter` config through the merge", () => {
        // The filter builder's virtual "starts with" operator stores the
        // portable anchored `{ $regex: "^<escaped>" }` — resolved into the
        // base filter of the picker's list request, it must merge with the
        // label search untouched and keep its literal prefix semantics.
        const base: IFilter = { _hid: "", fields: { name: { $regex: "^a\\.b" } } };
        const filter = buildReferenceSearchFilter({ base, term: "print", searchFields: "label" });
        expect(filter?.fields).toEqual({ $and: [
            { name: { $regex: "^a\\.b" } },
            { $or: [{ label: { $regex: "print", $options: "i" } }] },
        ] });

        const docs = [
            { name: "a.b one", label: "Print file" },
            { name: "aXb two", label: "Print file" },
            { name: "a.b three", label: "Layout" },
        ];
        expect(new Query(filter?.fields ?? {}).find(docs).count()).toBe(1);
    });
});

// ── withoutFallbackConditions (unresolved pills drop their condition) ───────

describe("withoutFallbackConditions", () => {
    it("drops the condition whose pill fell back to an empty value and lifts the filter entirely when nothing is left", () => {
        // No product picked yet: `product == ""` would match nothing — the
        // picker must list every variant instead.
        const filter = { fields: { product: { $eq: "" } } };
        expect(withoutFallbackConditions(filter, [["fields", "product", "$eq"]])).toBeUndefined();
    });

    it("keeps the other conditions and the resolved ones", () => {
        const filter = { fields: { product: { $eq: "" }, lifecycle: { $eq: "active" } } };
        expect(withoutFallbackConditions(filter, [["fields", "product", "$eq"]])).toEqual({ fields: { lifecycle: { $eq: "active" } } });
    });

    it("leaves a fallback that resolved to a real default in place", () => {
        const filter = { fields: { lifecycle: { $eq: "active" } } };
        expect(withoutFallbackConditions(filter, [["fields", "lifecycle", "$eq"]])).toEqual(filter);
    });

    it("prunes an emptied $or branch and does not mutate the input", () => {
        const filter = { fields: { $or: [{ product: { $eq: "" } }, { customer: { $eq: "c1" } }] } };
        const before = JSON.stringify(filter);
        expect(withoutFallbackConditions(filter, [["fields", "$or", "0", "product", "$eq"]])).toEqual({ fields: { $or: [{ customer: { $eq: "c1" } }] } });
        expect(JSON.stringify(filter)).toBe(before);
    });

    it("passes the filter through untouched without fallback paths", () => {
        const filter = { fields: { product: { $eq: "p1" } } };
        expect(withoutFallbackConditions(filter, undefined)).toBe(filter);
        expect(withoutFallbackConditions(undefined, [])).toBeUndefined();
    });
});

// ── fillFields (sibling fields from the selected item) ─────────────────────

describe("parseFillFields", () => {
    it("parses target=source pairs separated by lines or commas, source defaulting to the target", () => {
        expect(parseFillFields("product=product\n customer = owner.customer ,, title")).toEqual([
            { target: ["product"], source: "product" },
            { target: ["customer"], source: "owner.customer" },
            { target: ["title"], source: "title" },
        ]);
    });
    it("is empty for a missing configuration", () => {
        expect(parseFillFields(undefined)).toEqual([]);
        expect(parseFillFields("  ")).toEqual([]);
    });
});

describe("fillValuesFromItem", () => {
    const mappings = parseFillFields("product=product,note=notes.text");

    it("writes the item's values to the sibling paths of the reference field", () => {
        const item: IValues = { _hid: "Content__masterdata__productVariant.1", product: "Content__masterdata__product.9", notes: { text: "hi" } };
        expect(fillValuesFromItem(item, mappings, ["productPositions", "0", "variant"])).toEqual([
            { fieldPath: ["productPositions", "0", "product"], value: "Content__masterdata__product.9" },
            { fieldPath: ["productPositions", "0", "note"], value: "hi" },
        ]);
    });

    it("skips values the item does not carry (the target keeps what it has)", () => {
        const item: IValues = { _hid: "Content__masterdata__productVariant.1", notes: {} };
        expect(fillValuesFromItem(item, mappings, ["variant"])).toEqual([]);
    });

    it("reduces a populated reference to its hid", () => {
        const item: IValues = { _hid: "Content__masterdata__productVariant.1", product: { _hid: "Content__masterdata__product.9", title: "P" } };
        expect(fillValuesFromItem(item, parseFillFields("product"), ["variant"])).toEqual([
            { fieldPath: ["product"], value: "Content__masterdata__product.9" },
        ]);
    });
});

// ── matchesReferenceFilter (the filter check of the selected record) ─────────

describe("withReferencesAsHids", () => {
    it("gives the hid for every loaded reference on the top level, also in lists", () => {
        const loaded = {
            _hid: "Display.6b053bbb0d071572f2e73dbf",
            name: "jobCard",
            entity: { _hid: "Entity.6b053bb75b0ea4786938e0cb", name: "job" },
            menus: [{ _hid: "Menu.6b053bbc8f086491108ec4a0" }, "Menu.6b053bbcf781f1d6fef2ff3a", 3],
            layout: { columns: 2 },
        } as unknown as IValues;

        expect(withReferencesAsHids(loaded)).toEqual({
            _hid: "Display.6b053bbb0d071572f2e73dbf",
            name: "jobCard",
            entity: "Entity.6b053bb75b0ea4786938e0cb",
            menus: ["Menu.6b053bbc8f086491108ec4a0", "Menu.6b053bbcf781f1d6fef2ff3a", 3],
            layout: { columns: 2 },
        });
    });
});

describe("matchesReferenceFilter", () => {
    const loaded = {
        _hid: "Display.6b053bbb0d071572f2e73dbf",
        name: "jobCard",
        entity: { _hid: "Entity.6b053bb75b0ea4786938e0cb", name: "job" },
    } as unknown as IValues;

    it("matches a filter on the hid of a reference that came loaded as an object", () => {
        expect(matchesReferenceFilter({ entity: { $eq: "Entity.6b053bb75b0ea4786938e0cb" } }, loaded)).toBe(true);
        expect(matchesReferenceFilter({ entity: { $in: ["Entity.6b053bb75b0ea4786938e0cb"] } }, loaded)).toBe(true);
    });

    it("does not match the hid of another record", () => {
        expect(matchesReferenceFilter({ entity: { $eq: "Entity.6b053bb8c5a337c75a5198ce" } }, loaded)).toBe(false);
    });

    it("still matches a filter on a path inside the loaded reference", () => {
        expect(matchesReferenceFilter({ "entity.name": { $eq: "job" } }, loaded)).toBe(true);
        expect(matchesReferenceFilter({ "entity.name": { $eq: "day" } }, loaded)).toBe(false);
    });

    it("matches without a filter", () => {
        expect(matchesReferenceFilter(undefined, loaded)).toBe(true);
        expect(matchesReferenceFilter({}, loaded)).toBe(true);
    });
});
