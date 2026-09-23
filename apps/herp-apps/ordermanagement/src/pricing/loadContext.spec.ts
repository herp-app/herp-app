import { describe, expect, it } from "@jest/globals";
import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import { loadContext, type PricingClient } from "./loadContext.js";
import { resolvePrice } from "./resolve.js";
import { eur } from "./types.js";

const CUSTOMER = "Content__masterdata__customers.c1";
const OTHER_CUSTOMER = "Content__masterdata__customers.c2";
const PRODUCT = "Content__masterdata__product.p1";
const VARIANT = "Content__masterdata__productVariant.v1";
const ORDER = "Content__ordermanagement__order.o1";
const POSITION = "Content__ordermanagement__orderPosition.pos1";
const TAX_CLASS = "Content__masterdata__taxes.t1";

const records: Record<string, IValues> = {
    [PRODUCT]: { _hid: PRODUCT, title: "Sign", tax: TAX_CLASS, productType: "Content__masterdata__productType.pt1", priceTable: { tiers: [{ qty: 1, price: eur(3) }] } },
    [VARIANT]: { _hid: VARIANT, product: PRODUCT, priceTable: { tiers: [{ qty: 1, price: eur(2.3) }, { qty: 100, price: eur(1.95) }] } },
    [CUSTOMER]: { _hid: CUSTOMER, name: "Daimler", taxScheme: "euB2b" },
    [ORDER]: { _hid: ORDER, customer: CUSTOMER, status: "created", createdAt: "2026-09-01T08:00:00.000Z" },
    [POSITION]: { _hid: POSITION, order: ORDER, variant: VARIANT, qty: { amount: 120, unit: "piece" }, price: null },
    "Content__masterdata__productType.pt1": { _hid: "Content__masterdata__productType.pt1", code: "SG" },
};

const lists: Record<string, Array<IValues>> = {
    "masterdata/customerArticleInfo": [
        { _hid: "cai-other", product: PRODUCT, customer: OTHER_CUSTOMER, priceTable: { tiers: [{ qty: 1, price: eur(0.5) }] } },
        { _hid: "cai-product", product: PRODUCT, customer: CUSTOMER, priceTable: { tiers: [{ qty: 1, price: eur(2.0) }] } },
        { _hid: "cai-default", product: PRODUCT, endText: "default record, no customer" },
    ],
    "ordermanagement/priceRule": [
        { _hid: "rule-daimler", label: "Daimler +10 %", operation: "percent", value: 10, priority: 10, active: true,
            filter: JSON.stringify({ _hid: "", fields: { "order.customer.name": { $eq: "Daimler" } } }) },
    ],
    "masterdata/taxRate": [
        // No class: applies to every article, the way an EU business is tax-free whatever it buys.
        { _hid: "rate-eu", taxScheme: "euB2b", validFrom: "2021-01-01", rate: 0, taxKey: "EU0" },
        { _hid: "rate-dom", taxClass: TAX_CLASS, taxScheme: "domestic", validFrom: "2021-01-01", rate: 0.19, taxKey: "19%" },
    ],
};

/** A client that answers like the core: hid strings for references, populated on request. */
function fakeClient(): PricingClient & { calls: Array<string> } {
    const calls: Array<string> = [];
    const populate = (value: IValues, level: number): IValues => {
        if (level <= 0) return value;
        const out: IValues = { ...value };
        for (const [key, entry] of Object.entries(value)) {
            if (key !== "_hid" && typeof entry === "string" && records[entry]) {
                out[key] = populate(records[entry], level - 1);
            }
        }
        return out;
    };
    return {
        calls,
        async labelize(text: string) { return text; },
        async getRaw<T extends IValues>(id: string, params?: RestApiQueryString): Promise<T> {
            calls.push(`get ${id}`);
            const record = records[id];
            if (!record) throw new Error(`unknown ${id}`);
            return populate(record, params?.populateLevel ?? 0) as T;
        },
        async listRaw<T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString): Promise<IListResponse<T>> {
            calls.push(`list ${bundle}/${entity} ${params?.filter ?? ""}`);
            const filter = params?.filter ? (JSON.parse(params.filter) as { fields: Record<string, { $eq?: unknown }> }) : { fields: {} };
            const data = (lists[`${bundle}/${entity}`] ?? []).filter((entry) =>
                Object.entries(filter.fields).every(([key, condition]) => condition.$eq === undefined || entry[key] === condition.$eq));
            return { data: data as Array<T>, length: data.length };
        },
    };
}

describe("loadContext", () => {
    it("loads a saved position with its tables, rules and tax rows", async () => {
        const client = fakeClient();
        const context = await loadContext(client, { positionHid: POSITION }, new Date("2026-09-12T00:00:00Z"));

        expect(context.qty).toBe(120);
        expect(context.customer).toBe(CUSTOMER);
        expect(context.variant).toBe(VARIANT);
        expect(context.product).toBe(PRODUCT);
        expect(context.documentDate.toISOString()).toBe("2026-09-01T08:00:00.000Z");
        expect(context.levels.map((level) => [level.source, level.ref, level.table !== undefined])).toEqual([
            ["customerVariantTable", "", false],
            ["customerProductTable", "cai-product", true],
            ["variantTable", VARIANT, true],
            ["variantCalculated", VARIANT, false],
            ["productTable", PRODUCT, true],
            ["productCalculated", PRODUCT, false],
        ]);
        expect(context.rules.map((rule) => rule._hid)).toEqual(["rule-daimler"]);
        expect(context.taxClass).toBe(TAX_CLASS);
        expect(context.taxScheme).toBe("euB2b");
        expect(context.taxRates).toHaveLength(2);
        expect((context.filterContext.order as { customer: { name: string } }).customer.name).toBe("Daimler");
        expect((context.filterContext.variant as { product: { productType: { code: string } } }).product.productType.code).toBe("SG");
        expect(context.warnings).toEqual([]);

        const result = resolvePrice(context);
        expect(result.price?.source).toBe("customerProductTable");
        expect(result.price?.unitPrice).toEqual(eur(2.2));
        expect(result.tax?.taxKey).toBe("EU0");
    });

    it("builds the context of an unsaved position from the inline shape", async () => {
        const client = fakeClient();
        const context = await loadContext(client, { position: { order: ORDER, variant: VARIANT, qty: 5 } }, new Date("2026-09-12T00:00:00Z"));

        expect(context.qty).toBe(5);
        expect(context.product).toBe(PRODUCT);
        expect(context.customer).toBe(CUSTOMER);
        expect(context.existing).toBeUndefined();
        expect(resolvePrice(context).price?.listUnitPrice).toEqual(eur(2.0));
    });

    it("falls back to the article tables without a customer and warns without a tax class", async () => {
        const client = fakeClient();
        records["Content__masterdata__product.p2"] = { _hid: "Content__masterdata__product.p2", priceTable: { tiers: [{ qty: 1, price: eur(9) }] } };
        const context = await loadContext(client, { position: { product: "Content__masterdata__product.p2", qty: 1 } });
        expect(context.levels.filter((level) => level.table).map((level) => level.source)).toEqual(["productTable"]);
        expect(context.warnings).toContain("article has no tax class");
        expect(resolvePrice(context).price?.unitPrice).toEqual(eur(9));
    });
});

describe("inquiry positions", () => {
    it("takes the customer and the document date from the inquiry", async () => {
        const client = fakeClient();
        records["Content__ordermanagement__inquiry.i1"] = { _hid: "Content__ordermanagement__inquiry.i1", customer: { existingCustomer: CUSTOMER }, createdAt: "2026-08-15T08:00:00.000Z" };
        records["Content__ordermanagement__inquiryPosition.ip1"] = { _hid: "Content__ordermanagement__inquiryPosition.ip1", inquiry: "Content__ordermanagement__inquiry.i1", variant: VARIANT, qty: { amount: 120, unit: "piece" } };
        const context = await loadContext(client, { positionHid: "Content__ordermanagement__inquiryPosition.ip1" }, new Date("2026-09-12T00:00:00Z"));
        expect(context.customer).toBe(CUSTOMER);
        expect(context.documentDate.toISOString()).toBe("2026-08-15T08:00:00.000Z");
        expect(resolvePrice(context).price?.source).toBe("customerProductTable");
    });

    it("derives the tax scheme of an unsaved customer from its details", async () => {
        const client = fakeClient();
        records["Content__ordermanagement__inquiry.i3"] = { _hid: "Content__ordermanagement__inquiry.i3", customer: { customerDetails: { name: "Nuevo", type: "business", country: "ES", vatId: "ESB12345678" } } };
        const context = await loadContext(client, { position: { inquiry: "Content__ordermanagement__inquiry.i3", variant: VARIANT, qty: 120 } });
        expect(context.customer).toBeUndefined();
        expect(context.taxScheme).toBe("euB2b");
        expect(resolvePrice(context).tax?.taxKey).toBe("EU0");
    });

    it("resolves an inquiry with a new, unsaved customer from the article tables", async () => {
        const client = fakeClient();
        records["Content__ordermanagement__inquiry.i2"] = { _hid: "Content__ordermanagement__inquiry.i2", customer: { customerDetails: { name: "Neu" } } };
        const context = await loadContext(client, { position: { inquiry: "Content__ordermanagement__inquiry.i2", variant: VARIANT, qty: 120 } });
        expect(context.customer).toBeUndefined();
        expect(resolvePrice(context).price?.source).toBe("variantTable");
    });
});

describe("calculated price of a position", () => {
    it("takes the form's calculated tiers as the most specific level of an unsaved position", async () => {
        const client = fakeClient();
        const context = await loadContext(client, {
            position: { order: ORDER, variant: VARIANT, qty: 5, calculatedPrice: { tiers: [{ qty: 1, price: eur(7.5) }], providerRef: "Content__ordermanagement__calculationResult.r1", provider: "calculator" } },
        }, new Date("2026-09-12T00:00:00Z"));
        expect(context.levels[0]).toEqual({ source: "calculated", ref: "Content__ordermanagement__calculationResult.r1", table: { tiers: [{ qty: 1, price: eur(7.5) }], origin: "calculated" } });
        // Without a provider hash the tiers themselves identify the computed price.
        expect(context.calculatedHash).toBe(JSON.stringify([{ qty: 1, price: eur(7.5) }]));
        const result = resolvePrice(context);
        expect(result.price?.source).toBe("calculated");
        expect(result.price?.listUnitPrice).toEqual(eur(7.5));

        // A recomputation with other tiers is a new price, even with the same quantity.
        const recomputed = await loadContext(client, {
            position: { order: ORDER, variant: VARIANT, qty: 5, calculatedPrice: { tiers: [{ qty: 5, price: eur(6.1) }], provider: "calculator", inputHash: "h2" } },
        }, new Date("2026-09-12T00:00:00Z"));
        expect(recomputed.calculatedHash).toBe("h2");
        expect(resolvePrice(recomputed).price?.contextHash).not.toBe(result.price?.contextHash);
    });

    it("ranks the computed price by its basis: the position's own first, an article's behind that article's set tiers", async () => {
        const client = fakeClient();
        const tiers = [{ qty: 1, price: eur(1.11) }];
        const at = async (basis: { level: "position" | "variant" | "product"; ref: string }) => {
            const context = await loadContext(client, { position: { order: ORDER, variant: VARIANT, qty: 5, calculatedPrice: { tiers, provider: "calculator", basis } } });
            return context.levels.map((level) => level.source);
        };
        expect(await at({ level: "position", ref: "calc-pos" })).toEqual(["calculated", "customerVariantTable", "customerProductTable", "variantTable", "variantCalculated", "productTable", "productCalculated"]);
        expect(await at({ level: "variant", ref: "calc-v" })).toEqual(["customerVariantTable", "customerProductTable", "variantTable", "calculated", "variantCalculated", "productTable", "productCalculated"]);
        expect(await at({ level: "product", ref: "calc-p" })).toEqual(["customerVariantTable", "customerProductTable", "variantTable", "variantCalculated", "productTable", "calculated", "productCalculated"]);

        // The computed level is addressed by its calculation, so a choice survives a recomputation.
        const context = await loadContext(client, { position: { order: ORDER, variant: VARIANT, qty: 5, calculatedPrice: { tiers, provider: "calculator", providerRef: "result-1", basis: { level: "variant", ref: "calc-v", label: "K-7" } } } });
        const computed = context.levels.find((level) => level.source === "calculated");
        expect(computed?.ref).toBe("calc-v");
        expect(computed?.basis?.label).toBe("K-7");
        // The variant's set tiers win over its calculation computed for the position; the choice can still pick it.
        const automatic = resolvePrice(context);
        expect(automatic.price?.source).toBe("customerProductTable");
        expect(automatic.candidates.map((candidate) => candidate.source)).toEqual(["customerProductTable", "variantTable", "calculated", "productTable"]);
        const picked = resolvePrice(context, { source: "calculated", sourceRef: "calc-v" });
        expect(picked.price?.listUnitPrice).toEqual(eur(1.11));
        expect(picked.price?.basis).toEqual({ level: "variant", ref: "calc-v", label: "K-7" });
    });

    it("offers the calculation stored at an article as a source of its own, behind the article's set tiers", async () => {
        const client = fakeClient();
        const stored = { tiers: [{ qty: 1, price: eur(2.22) }], provider: "calculator", basis: { level: "product" as const, ref: "calc-p", label: "K-2" } };
        records[PRODUCT] = { ...records[PRODUCT], priceTable: { calculated: stored } };
        try {
            const context = await loadContext(client, { position: { order: ORDER, variant: VARIANT, qty: 5 } });
            const level = context.levels.find((entry) => entry.source === "productCalculated");
            expect(level).toEqual({ source: "productCalculated", ref: "calc-p", table: { tiers: stored.tiers, origin: "calculated" }, basis: stored.basis });
            expect(context.levels.find((entry) => entry.source === "productTable")?.table?.tiers).toBeUndefined();
            expect(context.levels.find((entry) => entry.source === "variantCalculated")?.table).toBeUndefined();
            const result = resolvePrice(context);
            expect(result.candidates.map((candidate) => candidate.source)).toEqual(["customerProductTable", "variantTable", "productCalculated"]);
            // Without set tiers the product is priced by its stored calculation.
            const noVariant = await loadContext(client, { position: { order: ORDER, product: PRODUCT, qty: 5 } });
            const onlyProduct = resolvePrice({ ...noVariant, levels: noVariant.levels.filter((entry) => !entry.source.startsWith("customer")) });
            expect(onlyProduct.price?.source).toBe("productCalculated");
            expect(onlyProduct.price?.sourceRef).toBe("calc-p");
        } finally {
            records[PRODUCT] = { ...records[PRODUCT], priceTable: { tiers: [{ qty: 1, price: eur(3) }] } };
        }
    });

    it("ignores an empty calculated price and a cleared one (null) on a saved position", async () => {
        const client = fakeClient();
        records[POSITION] = { ...records[POSITION], calculatedPrice: { tiers: [{ qty: 1, price: eur(9.9) }], provider: "calculator" } };
        const saved = await loadContext(client, { positionHid: POSITION });
        expect(saved.levels[0].source).toBe("calculated");
        const cleared = await loadContext(client, { positionHid: POSITION, position: { calculatedPrice: null } });
        expect(cleared.levels.map((level) => level.source)).not.toContain("calculated");
        delete records[POSITION].calculatedPrice;
    });
});
