import { describe, expect, it } from "@jest/globals";
import { contextHash } from "./contextHash.js";
import { resolvePrice, type ResolutionContext } from "./resolve.js";
import { applicableRules, applyRules, ruleConflicts } from "./rules.js";
import { lookupTaxRate, taxDocument } from "./tax.js";
import { chooseTable, deviationPercent, effectiveTiers, selectTier, tierOfDraft } from "./tiers.js";
import { eur, type PriceRule, type PriceTier, type TableLevel, type TaxRate } from "./types.js";

const tiers: Array<PriceTier> = [
    { qty: 100, price: eur(1.95) },
    { qty: 1, price: eur(2.3) },
    { qty: 500, price: eur(1.5) },
];

const TODAY = new Date("2026-09-12T10:00:00Z");

function rule(overrides: Partial<PriceRule> & { _hid: string; label: string }): PriceRule {
    return { operation: "percent", value: 0, active: true, mode: "automatic", priority: 100, ...overrides };
}

function context(overrides: Partial<ResolutionContext> = {}): ResolutionContext {
    return {
        variant: "Content__masterdata__productVariant.v1",
        product: "Content__masterdata__product.p1",
        customer: "Content__masterdata__customers.c1",
        qty: 120,
        documentDate: TODAY,
        today: TODAY,
        levels: [
            { source: "customerVariantTable", ref: "cai-v", table: undefined },
            { source: "customerProductTable", ref: "cai-p", table: { tiers: [{ qty: 1, price: eur(2.0) }] } },
            { source: "variantTable", ref: "v1", table: { tiers } },
            { source: "productTable", ref: "p1", table: { tiers: [{ qty: 1, price: eur(3.0) }] } },
        ],
        rules: [],
        filterContext: { qty: { amount: 120 }, order: { customer: { _hid: "Content__masterdata__customers.c1", name: "Daimler" } } },
        taxRates: [],
        warnings: [],
        ...overrides,
    };
}

describe("tiers", () => {
    it("selects the largest tier not above the quantity, the smallest below it", () => {
        expect(selectTier(tiers, 120)?.qty).toBe(100);
        expect(selectTier(tiers, 100)?.qty).toBe(100);
        expect(selectTier(tiers, 99)?.qty).toBe(1);
        expect(selectTier(tiers, 0)?.qty).toBe(1);
        expect(selectTier(tiers, 10_000)?.qty).toBe(500);
        expect(selectTier([], 5)).toBeUndefined();
    });

    it("the most specific non-empty table wins and replaces the others completely", () => {
        const { chosen, candidates } = chooseTable(context().levels, 120);
        expect(chosen?.source).toBe("customerProductTable");
        expect(chosen?.listUnitPrice).toBe(2.0);
        expect(candidates.map((candidate) => candidate.source)).toEqual(["customerProductTable", "variantTable", "productTable"]);
        expect(candidates[1].reason).toBe("replaced by customerProductTable");
        expect(candidates[1].tierQty).toBe(100);
        // Every candidate carries its table's tiers, so the widget can show where a price comes from.
        expect(candidates[1].tiers?.map((tier) => tier.qty)).toEqual(context().levels[2].table?.tiers?.map((tier) => tier.qty));
    });

    it("an article shows its set tiers, else its calculated ones; the position's resolution keeps them apart", () => {
        const calculated = { tiers: [{ qty: 1, price: eur(9.5) }], provider: "calc", basis: { level: "variant" as const, ref: "calc-v", label: "K-1" } };
        // The calculated price is a field of its own next to the price table.
        expect(effectiveTiers({}, calculated)).toEqual(calculated.tiers);
        expect(effectiveTiers({ tiers }, calculated)).toBe(tiers);
        expect(effectiveTiers({ tiers: [] }, { tiers: [] })).toBeUndefined();
        expect(effectiveTiers(undefined)).toBeUndefined();

        // A table level counts with its set tiers only: the calculated part is a level of its own
        // (the loader builds it), ranked behind the set tiers.
        const levels: Array<TableLevel> = [
            { source: "variantTable", ref: "v1", table: { calculated } },
            { source: "variantCalculated", ref: "calc-v", table: { tiers: calculated.tiers, origin: "calculated" }, basis: calculated.basis },
            { source: "productTable", ref: "p1", table: { tiers: [{ qty: 1, price: eur(3.0) }] } },
        ];
        const { chosen, candidates } = chooseTable(levels, 5);
        expect(candidates.map((candidate) => candidate.source)).toEqual(["variantCalculated", "productTable"]);
        expect(chosen?.source).toBe("variantCalculated");
        expect(chosen?.listUnitPrice).toBe(9.5);
        expect(chosen?.basis).toEqual(calculated.basis);
        const resolved = resolvePrice(context({ levels }));
        expect(resolved.price?.listUnitPrice.amount).toBe(9.5);
        expect(resolved.price?.basis).toEqual(calculated.basis);
    });
});

describe("rules", () => {
    const daimler = rule({ _hid: "r-daimler", label: "Daimler +10 %", value: 10, priority: 10, category: "customer", allowPromotions: false,
        filter: JSON.stringify({ _hid: "", fields: { "order.customer._hid": { $eq: "Content__masterdata__customers.c1" } } }) });
    const promo = rule({ _hid: "r-promo", label: "Summer -5 %", value: -5, priority: 50, category: "promotion" });
    const express = rule({ _hid: "r-express", label: "Express +2 EUR", operation: "amount", value: 2, priority: 90, mode: "optional" });
    const other = rule({ _hid: "r-other", label: "Other customer", value: 99, filter: JSON.stringify({ fields: { "order.customer.name": { $eq: "BMW" } } }) });
    const expired = rule({ _hid: "r-old", label: "Old", value: -50, validTo: "2025-12-31" });
    const inactive = rule({ _hid: "r-off", label: "Off", value: -50, active: false });

    it("keeps active, valid rules whose filter matches the populated position, in priority order", () => {
        const applicable = applicableRules([express, promo, other, daimler, expired, inactive], context().filterContext, TODAY);
        expect(applicable.map((entry) => entry._hid)).toEqual(["r-daimler", "r-promo", "r-express"]);
    });

    it("stacks percent and amount, fixedPrice replaces, stop ends the chain", () => {
        const fixed = rule({ _hid: "r-fixed", label: "Fixed 1.00", operation: "fixedPrice", value: 1, priority: 1, stop: true });
        expect(applyRules(2, [rule({ _hid: "a", label: "a", value: 10 }), rule({ _hid: "b", label: "b", operation: "amount", value: 0.5 })]))
            .toEqual({ unitPrice: 2.7, applied: [
                { rule: "a", label: "a", operation: "percent", value: 10, amount: eur(0.2) },
                { rule: "b", label: "b", operation: "amount", value: 0.5, amount: eur(0.5) },
            ] });
        const stopped = applyRules(2, [fixed, promo]);
        expect(stopped.unitPrice).toBe(1);
        expect(stopped.applied.map((entry) => entry.rule)).toEqual(["r-fixed"]);
    });

    it("a customer rule without promotions keeps later promotions out", () => {
        const { unitPrice, applied } = applyRules(2, [daimler, promo]);
        expect(unitPrice).toBe(2.2);
        expect(applied.map((entry) => entry.rule)).toEqual(["r-daimler"]);
    });

    it("reports conflicting fixed-price and stop rules", () => {
        const a = rule({ _hid: "a", label: "A", operation: "fixedPrice", value: 1, stop: true });
        const b = rule({ _hid: "b", label: "B", operation: "fixedPrice", value: 2, stop: true });
        expect(ruleConflicts([a, b])).toEqual(["2 fixed-price rules apply: A, B", "2 stop rules apply: A, B"]);
        expect(ruleConflicts([a])).toEqual([]);
    });
});

describe("tax", () => {
    const rates: Array<TaxRate> = [
        { _hid: "t1", taxClass: "class-std", taxScheme: "domestic", validFrom: "2020-01-01", rate: 0.16, taxKey: "16%" },
        { _hid: "t2", taxClass: "class-std", taxScheme: "domestic", validFrom: "2021-01-01", rate: 0.19, taxKey: "19%" },
        { _hid: "t3", taxClass: "class-std", taxScheme: "euB2b", validFrom: "2021-01-01", rate: 0, taxKey: "EU0" },
        { _hid: "t4", taxClass: "class-std", taxScheme: "domestic", validFrom: "2030-01-01", rate: 0.2, taxKey: "20%" },
    ];

    it("picks the latest row valid on the document date for class and scheme", () => {
        expect(lookupTaxRate(rates, "class-std", "domestic", TODAY)?._hid).toBe("t2");
        expect(lookupTaxRate(rates, "class-std", "domestic", new Date("2020-06-01"))?._hid).toBe("t1");
        expect(lookupTaxRate(rates, "class-std", "euB2b", TODAY)?._hid).toBe("t3");
        expect(lookupTaxRate(rates, "class-red", "domestic", TODAY)).toBeUndefined();
    });

    it("freezes rate, key and the rounded amount", () => {
        expect(taxDocument(rates[1], 234.5)).toEqual({ taxClass: "class-std", taxScheme: "domestic", rate: 0.19, taxKey: "19%", amount: eur(44.56) });
    });
});

describe("contextHash", () => {
    const base = { variant: "v", product: "p", customer: "c", qty: 10, documentDate: "2026-09-12", rules: [{ _hid: "b", updatedAt: "1" }, { _hid: "a", updatedAt: "1" }] };

    it("is stable across rule order and changes with quantity, rule revision or choice", () => {
        expect(contextHash(base)).toBe(contextHash({ ...base, rules: [...base.rules].reverse() }));
        expect(contextHash(base)).not.toBe(contextHash({ ...base, qty: 11 }));
        expect(contextHash(base)).not.toBe(contextHash({ ...base, rules: [{ _hid: "a", updatedAt: "2" }, { _hid: "b", updatedAt: "1" }] }));
        expect(contextHash(base)).not.toBe(contextHash({ ...base, choice: { source: "productTable" } }));
    });

    it("changes with the position's computed price, so a recomputation re-prices", () => {
        expect(contextHash({ ...base, calculated: "hash-1" })).not.toBe(contextHash({ ...base, calculated: "hash-2" }));
        expect(contextHash({ ...base, calculated: null })).toBe(contextHash(base));
    });
});

describe("resolvePrice", () => {
    it("freezes the most specific table, the tier, the rules and the tax", () => {
        const daimler = rule({ _hid: "r-daimler", label: "Daimler +10 %", value: 10, priority: 10 });
        const result = resolvePrice(context({
            rules: [daimler, rule({ _hid: "r-express", label: "Express", operation: "amount", value: 2, mode: "optional" })],
            taxClass: "class-std",
            taxScheme: "domestic",
            taxRates: [{ _hid: "t2", taxClass: "class-std", taxScheme: "domestic", validFrom: "2021-01-01", rate: 0.19, taxKey: "19%" }],
        }));

        expect(result.changed).toBe(true);
        expect(result.price?.source).toBe("customerProductTable");
        expect(result.price?.sourceRef).toBe("cai-p");
        expect(result.price?.tierQty).toBe(1);
        expect(result.price?.listUnitPrice).toEqual(eur(2));
        expect(result.price?.rulesApplied.map((entry) => entry.rule)).toEqual(["r-daimler"]);
        expect(result.price?.unitPrice).toEqual(eur(2.2));
        expect(result.price?.totalPrice).toEqual(eur(264));
        expect(result.price?.manual).toBe(false);
        expect(result.tax).toEqual({ taxClass: "class-std", taxScheme: "domestic", rate: 0.19, taxKey: "19%", amount: eur(50.16) });
        expect(result.offers).toEqual([{ _hid: "r-express", label: "Express", operation: "amount", value: 2 }]);
        expect(result.candidates).toHaveLength(3);
        expect(result.unitPrice).toBe(2.2);
        expect(result.totalPrice).toBe(264);
    });

    describe("a tax that came out different is a change", () => {
        const withTax = () => context({
            taxClass: "class-std",
            taxScheme: "domestic",
            taxRates: [{ _hid: "t2", taxClass: "class-std", taxScheme: "domestic", validFrom: "2021-01-01", rate: 0.19, taxKey: "19%" }],
        });

        it("writes the tax a position frozen WITHOUT one now resolves", () => {
            const frozen = resolvePrice(context());
            // Same price context, but the article meanwhile has a tax class and the matrix a row.
            const again = resolvePrice({ ...withTax(), existing: frozen.price, existingTax: null });

            expect(again.price?.contextHash).toBe(frozen.price?.contextHash);
            expect(again.tax?.rate).toBe(0.19);
            expect(again.changed).toBe(true);
        });

        it("stays unchanged when the frozen tax is the resolved one", () => {
            const first = resolvePrice(withTax());
            const again = resolvePrice({ ...withTax(), existing: first.price, existingTax: first.tax });

            expect(again.changed).toBe(false);
        });

        it("writes a new rate from the matrix", () => {
            const first = resolvePrice(withTax());
            const raised = resolvePrice({
                ...withTax(),
                taxRates: [{ _hid: "t9", taxClass: "class-std", taxScheme: "domestic", validFrom: "2021-01-01", rate: 0.2, taxKey: "20%" }],
                existing: first.price,
                existingTax: first.tax,
            });

            expect(raised.changed).toBe(true);
            expect(raised.tax?.rate).toBe(0.2);
        });

        it("stays unchanged while neither a frozen nor a resolved tax exists", () => {
            const first = resolvePrice(context());
            const again = resolvePrice(context({ existing: first.price, existingTax: null }));

            expect(again.changed).toBe(false);
        });
    });

    it("reports no change while the context hash is the existing one", () => {
        const first = resolvePrice(context());
        const again = resolvePrice(context({ existing: first.price }));
        expect(again.changed).toBe(false);
        expect(again.price?.contextHash).toBe(first.price?.contextHash);
        const moved = resolvePrice(context({ existing: first.price, qty: 600 }));
        expect(moved.changed).toBe(true);
        expect(moved.price?.totalPrice).toEqual(eur(1200));
    });

    it("applies a chosen source and optional rules and marks the price manual", () => {
        const express = rule({ _hid: "r-express", label: "Express", operation: "amount", value: 2, mode: "optional" });
        const result = resolvePrice(context({ rules: [express] }), { source: "variantTable", sourceRef: "v1", optionalRules: ["r-express"], note: "customer asked" });
        expect(result.price?.source).toBe("variantTable");
        expect(result.price?.tierQty).toBe(100);
        expect(result.price?.listUnitPrice).toEqual(eur(1.95));
        expect(result.price?.unitPrice).toEqual(eur(3.95));
        expect(result.price?.manual).toBe(true);
        expect(result.price?.note).toBe("customer asked");
    });

    it("keeps a manual choice on re-resolution while its source is a candidate, drops it on force", () => {
        const chosen = resolvePrice(context(), { source: "variantTable", sourceRef: "v1" });
        const kept = resolvePrice(context({ existing: chosen.price, qty: 600 }));
        expect(kept.price?.source).toBe("variantTable");
        expect(kept.price?.tierQty).toBe(500);
        expect(kept.price?.manual).toBe(true);

        const forced = resolvePrice(context({ existing: chosen.price }), undefined, true);
        expect(forced.changed).toBe(true);
        expect(forced.price?.source).toBe("customerProductTable");
        expect(forced.price?.manual).toBe(false);
    });

    it("falls back to the automatic source with a warning when the manual source disappeared", () => {
        const chosen = resolvePrice(context(), { source: "variantTable", sourceRef: "v1" });
        const levels = context().levels.filter((level) => level.source !== "variantTable");
        const warnings: Array<string> = [];
        const result = resolvePrice(context({ existing: chosen.price, levels, warnings }));
        expect(result.price?.source).toBe("customerProductTable");
        expect(warnings[0]).toMatch(/no longer a candidate/);
    });

    it("takes a typed manual unit price without applying rules and asks for a note", () => {
        const warnings: Array<string> = [];
        const result = resolvePrice(context({ rules: [rule({ _hid: "r", label: "R", value: 10 })], warnings }), { source: "manual", manualUnitPrice: 5 });
        expect(result.price?.source).toBe("manual");
        expect(result.price?.unitPrice).toEqual(eur(5));
        expect(result.price?.rulesApplied).toEqual([]);
        expect(result.price?.totalPrice).toEqual(eur(600));
        expect(warnings).toContain("manual price without a note");
    });

    it("explains an empty result", () => {
        const empty: Array<TableLevel> = context().levels.map((level) => ({ ...level, table: undefined }));
        const result = resolvePrice(context({ levels: empty }));
        expect(result.price).toBeNull();
        expect(result.reason).toBe("no price table on any level");
        expect(result.candidates).toEqual([]);
    });
});

describe("calculated source", () => {
    it("a provider's tiers for the position are the most specific source, the tables stay candidates", () => {
        const levels: Array<TableLevel> = [
            { source: "calculated", ref: "Content__ordermanagement__calculationResult.r1", table: { tiers: [{ qty: 1, price: eur(4.2) }, { qty: 100, price: eur(3.1) }], origin: "calculated" } },
            ...context().levels,
        ];
        const result = resolvePrice(context({ levels }));
        expect(result.price?.source).toBe("calculated");
        expect(result.price?.sourceRef).toBe("Content__ordermanagement__calculationResult.r1");
        expect(result.price?.tierQty).toBe(100);
        expect(result.price?.listUnitPrice.amount).toBe(3.1);
        expect(result.candidates.map((candidate) => candidate.source)).toEqual(["calculated", "customerProductTable", "variantTable", "productTable"]);
        expect(result.candidates[1].reason).toBe("replaced by calculated");
    });

    it("a manual choice of a table still wins over the calculated price", () => {
        const levels: Array<TableLevel> = [
            { source: "calculated", ref: "r1", table: { tiers: [{ qty: 1, price: eur(4.2) }], origin: "calculated" } },
            ...context().levels,
        ];
        const result = resolvePrice(context({ levels }), { source: "variantTable", sourceRef: "v1" });
        expect(result.price?.source).toBe("variantTable");
        expect(result.price?.manual).toBe(true);
    });
});

describe("deviation of the set tiers", () => {
    it("measures the signed deviation of the set tiers from the calculated ones, the worst tier counting", () => {
        const set = [{ qty: 10, price: eur(2.2) }, { qty: 50, price: eur(1.5) }, { qty: 500, price: eur(1) }];
        const calculated = [{ qty: 10, price: eur(2) }, { qty: 50, price: eur(2) }];
        // 10 → +10 %, 50 → -25 %: a loss beats a margin.
        expect(deviationPercent(set, calculated)).toBe(-25);
        // Only margins: the largest one.
        expect(deviationPercent([{ qty: 10, price: eur(2.2) }, { qty: 50, price: eur(2.1) }], calculated)).toBe(10);
        expect(deviationPercent([{ qty: 10, price: eur(2) }], calculated)).toBe(0);
        expect(deviationPercent(set, [])).toBeUndefined();
        expect(deviationPercent(set, [{ qty: 7, price: eur(1) }])).toBeUndefined();
    });
});

describe("draft row of the tier editor", () => {
    it("is a tier once quantity and price are valid, with a comma or a point as decimal sign", () => {
        expect(tierOfDraft({ qty: "1", price: "9" })).toEqual({ qty: 1, price: eur(9) });
        expect(tierOfDraft({ qty: "10", price: "4,50" })).toEqual({ qty: 10, price: eur(4.5) });
        expect(tierOfDraft({ qty: " 5 ", price: "0.75" })).toEqual({ qty: 5, price: eur(0.75) });
    });

    it("is no tier while a value is missing or not a number", () => {
        expect(tierOfDraft({ qty: "", price: "9" })).toBeUndefined();
        expect(tierOfDraft({ qty: "1", price: "" })).toBeUndefined();
        expect(tierOfDraft({ qty: "0", price: "9" })).toBeUndefined();
        expect(tierOfDraft({ qty: "-2", price: "9" })).toBeUndefined();
        expect(tierOfDraft({ qty: "1", price: "abc" })).toBeUndefined();
        expect(tierOfDraft({ qty: "1", price: "-1" })).toBeUndefined();
    });
});
