import { describe, expect, it } from "@jest/globals";
import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import { asStored, loadContext, type PricingClient } from "./loadContext.js";
import type { ProviderRanking } from "./providedPrices.js";
import { resolvePrice } from "./resolve.js";
import { eur, type ProvidedPrice, type ResolveResult } from "./types.js";

/**
 * @file Specs of the pricing loader against a client that answers like the core: references as
 * hids, an order's and an inquiry's `positions` filled in from the positions naming them, and on
 * request populated `populateLevel` hops deep the way SchemaUtils.populateByLevel does (schema
 * driven, in schema order). Covers saved and inline positions, inquiry positions, provided prices,
 * that one position is loaded with a request per record whatever the size of its order, and that
 * the loader hands the resolution the stored shape — so a populated shape reaching it neither moves
 * the context hash nor the frozen tax or chosen rules, and rule filters keep their contract.
 */

const CUSTOMER = "Content__masterdata__customers.c1";
const OTHER_CUSTOMER = "Content__masterdata__customers.c2";
const PRODUCT = "Content__masterdata__product.p1";
const PRODUCT_TYPE = "Content__masterdata__productType.pt1";
const VARIANT = "Content__masterdata__productVariant.v1";
const ORDER = "Content__ordermanagement__order.o1";
const POSITION = "Content__ordermanagement__orderPosition.pos1";
const TAX_CLASS = "Content__masterdata__taxes.t1";
const NOW = new Date("2026-09-12T00:00:00Z");

const records: Record<string, IValues> = {
    [PRODUCT]: { _hid: PRODUCT, title: "Sign", tax: TAX_CLASS, productType: PRODUCT_TYPE, priceTable: { tiers: [{ qty: 1, price: eur(3) }] } },
    [VARIANT]: { _hid: VARIANT, product: PRODUCT, priceTable: { tiers: [{ qty: 1, price: eur(2.3) }, { qty: 100, price: eur(1.95) }] } },
    [CUSTOMER]: { _hid: CUSTOMER, name: "Daimler", taxScheme: "euB2b" },
    [ORDER]: { _hid: ORDER, customer: CUSTOMER, status: "created", createdAt: "2026-09-01T08:00:00.000Z" },
    // A variant position names its product too, as every stored one does.
    [POSITION]: { _hid: POSITION, order: ORDER, product: PRODUCT, variant: VARIANT, qty: { amount: 120, unit: "piece" }, price: null },
    [PRODUCT_TYPE]: { _hid: PRODUCT_TYPE, code: "SG" },
    [TAX_CLASS]: { _hid: TAX_CLASS, name: "Standard" },
};

/**
 * How the fake core treats a field: a plain value, a reference, a list of references, the virtual
 * list of the records of one entity whose `key` names this one (referenceBackwards), or a document
 * or list of documents with fields of their own.
 */
type FakeField = "value" | "reference" | "references" | { backwards: string; key: string } | { document: FakeSchema } | { list: FakeSchema };
/** A type's fields in schema order (the order the core builds a record's values in). */
type FakeSchema = Record<string, FakeField>;

const PRICE: FakeField = { document: { rulesApplied: { list: { rule: "reference" } } } };
const TAX: FakeField = { document: { taxClass: "reference" } };
/** The schemas of the entities in play, cut to the fields the specs use, in the configuration's order. */
const schemas: Record<string, FakeSchema> = {
    orderPosition: { order: "reference", product: "reference", variant: "reference", qty: "value", unitPrice: "value", totalPrice: "value", price: PRICE, providedPrices: "value", tax: TAX, notes: "value" },
    inquiryPosition: { inquiry: "reference", product: "reference", variant: "reference", qty: "value", price: PRICE, providedPrices: "value", tax: TAX },
    order: { status: "value", customer: "reference", positions: { backwards: "orderPosition", key: "order" }, createdAt: "value" },
    inquiry: { customer: { document: { existingCustomer: "reference", customerDetails: "value" } }, positions: { backwards: "inquiryPosition", key: "inquiry" }, createdAt: "value" },
    customers: { name: "value", taxScheme: "value" },
    product: { title: "value", priceTable: "value", providedPrices: "value", tax: "reference", productType: "reference" },
    productVariant: { tax: "reference", priceTable: "value", providedPrices: "value", product: "reference" },
    productType: { code: "value" },
    taxes: { name: "value" },
    priceRule: { label: "value", operation: "value", value: "value", priority: "value", mode: "value", active: "value", filter: "value" },
};

function entityOf(hid: string): string {
    return hid.split(".")[0].split("__")[2] ?? "";
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

const lists: Record<string, Array<IValues>> = {
    "ordermanagement/customerArticleInfo": [
        { _hid: "cai-other", product: PRODUCT, customer: OTHER_CUSTOMER, priceTable: { tiers: [{ qty: 1, price: eur(0.5) }] } },
        { _hid: "cai-product", product: PRODUCT, customer: CUSTOMER, priceTable: { tiers: [{ qty: 1, price: eur(2.0) }] } },
        { _hid: "cai-default", product: PRODUCT, endText: "default record, no customer" },
    ],
    "ordermanagement/priceRule": [
        { _hid: "rule-daimler", label: "Daimler +10 %", operation: "percent", value: 10, priority: 10, active: true,
            filter: JSON.stringify({ _hid: "", fields: { "order.customer.name": { $eq: "Daimler" } } }) },
    ],
    "ordermanagement/taxRate": [
        // No class: applies to every article, the way an EU business is tax-free whatever it buys.
        { _hid: "rate-eu", taxScheme: "euB2b", validFrom: "2021-01-01", rate: 0, taxKey: "EU0" },
        { _hid: "rate-dom", taxClass: TAX_CLASS, taxScheme: "domestic", validFrom: "2021-01-01", rate: 0.19, taxKey: "19%" },
    ],
};

interface FakeClientOptions {
    /**
     * Answers every read populated this many hops deep, asked or not: stands for a populated shape
     * reaching the loader. Without it the fake populates only on request, like the core.
     */
    populateLevel?: number;
    /** Lists replacing the shared ones of the same `bundle/entity`. */
    lists?: Record<string, Array<IValues>>;
    /** Entities (`bundle/entity`) the instance does not have: the core fails their listing with a 500. */
    missing?: Array<string>;
}

interface FakeClient extends PricingClient {
    /** `get <hid>` per read, `list <bundle>/<entity> <filter>` per listing. */
    calls: Array<string>;
    /** The parameters of every read, in order. */
    reads: Array<RestApiQueryString | undefined>;
    /** Every record the fake loaded to populate a reference (the core's Resolver.resolve). */
    populated: Array<string>;
}

/** The label the core attaches to a read record and to every populated one (title, label or name). */
function labelled(values: IValues): IValues {
    const label = values.title ?? values.label ?? values.name;
    return typeof label === "string" ? { ...values, _label: label } : values;
}

/**
 * A record as the core loads it: its values in schema order, and its virtual backwards lists (an
 * order's `positions`) filled in with the hids of the records naming it.
 */
function load(hid: string): IValues {
    const stored = structuredClone(records[hid]);
    const schema = schemas[entityOf(hid)] ?? {};
    const out: IValues = { _hid: hid };
    for (const [key, field] of Object.entries(schema)) {
        if (typeof field === "object" && "backwards" in field) {
            out[key] = Object.values(records).filter((entry) => entityOf(String(entry._hid)) === field.backwards && entry[field.key] === hid).map((entry) => entry._hid);
        } else if (key in stored) {
            out[key] = stored[key];
        }
    }
    for (const [key, value] of Object.entries(stored)) {
        if (!(key in out)) out[key] = value;
    }
    return out;
}

/**
 * A client that answers like the core (SchemaUtils.populateByLevel): references are hid strings;
 * with `populateLevel: n` the fields the schema names as references — top-level and inside
 * documents and lists alike, backwards lists included — are replaced by the referenced records,
 * walked in schema order. Levels count from 0; a reference is expanded while `level + 1 < n`, and a
 * record already expanded on the read is populated again but not expanded again. Lists come
 * unpopulated.
 */
function fakeClient(options: FakeClientOptions = {}): FakeClient {
    const calls: Array<string> = [];
    const reads: Array<RestApiQueryString | undefined> = [];
    const populated: Array<string> = [];

    const populate = (rootHid: string, maxLevel: number): IValues => {
        const visited = new Set<string>([rootHid]);
        const reference = (value: unknown, level: number): unknown => {
            if (typeof value !== "string" || !records[value]) return value;
            populated.push(value);
            const values = labelled(load(value));
            if (visited.has(value) || level + 1 >= maxLevel) return values;
            visited.add(value);
            return walk(values, schemas[entityOf(value)] ?? {}, level + 1);
        };
        const field = (value: unknown, kind: FakeField, level: number): unknown => {
            if (kind === "value") return value;
            if (kind === "reference") return reference(value, level);
            if (kind === "references" || "backwards" in kind) return Array.isArray(value) ? value.map((entry) => reference(entry, level)) : value;
            if ("document" in kind) return isObject(value) ? walk(value, kind.document, level) : value;
            return Array.isArray(value) ? value.map((entry) => (isObject(entry) ? walk(entry, kind.list, level) : entry)) : value;
        };
        const walk = <T extends Record<string, unknown>>(values: T, schema: FakeSchema, level: number): T => {
            const out: Record<string, unknown> = { ...values };
            for (const [key, value] of Object.entries(values)) {
                const kind = schema[key];
                if (kind) out[key] = field(value, kind, level);
            }
            return out as T;
        };
        return walk(load(rootHid), schemas[entityOf(rootHid)] ?? {}, 0);
    };

    return {
        calls,
        reads,
        populated,
        async labelize(text: string) { return text; },
        async getRaw<T extends IValues>(id: string, params?: RestApiQueryString): Promise<T> {
            calls.push(`get ${id}`);
            reads.push(params);
            if (!records[id]) throw new Error(`unknown ${id}`);
            const level = options.populateLevel ?? params?.populateLevel ?? 0;
            return labelled(level > 0 ? populate(id, level) : load(id)) as T;
        },
        async listRaw<T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString): Promise<IListResponse<T>> {
            calls.push(`list ${bundle}/${entity} ${params?.filter ?? ""}`);
            if (options.missing?.includes(`${bundle}/${entity}`)) throw new Error("Request failed with status code 500");
            const filter = params?.filter ? (JSON.parse(params.filter) as { fields: Record<string, { $eq?: unknown }> }) : { fields: {} };
            const all = { ...lists, ...options.lists };
            const data = (all[`${bundle}/${entity}`] ?? []).filter((entry) =>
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
            ["productTable", PRODUCT, true],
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

describe("an instance without customer article infos", () => {
    const WITHOUT = { missing: ["ordermanagement/customerArticleInfo"] };

    it("resolves from the article tables, with the same levels as an instance that has no such record", async () => {
        const without = await loadContext(fakeClient(WITHOUT), { positionHid: POSITION }, NOW);
        const empty = await loadContext(fakeClient({ lists: { "ordermanagement/customerArticleInfo": [] } }), { positionHid: POSITION }, NOW);

        expect(without.levels).toEqual(empty.levels);
        expect(without.levels.filter((level) => level.table).map((level) => level.source)).toEqual(["variantTable", "productTable"]);
        expect(without.warnings).toEqual([]);
        expect(resolvePrice(without).price?.source).toBe("variantTable");
    });

    it("still fails when the price rules cannot be read", async () => {
        const client = fakeClient({ missing: ["ordermanagement/priceRule"] });
        await expect(loadContext(client, { positionHid: POSITION }, NOW)).rejects.toThrow("status code 500");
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

const SUPPLIER = "App.6100000000000000000000a1";
const CONTRACTS = "App.6a00000000000000000000b2";
/** Both providers installed, the supplier app first (the older app). */
const BOTH: ProviderRanking = { order: [SUPPLIER, CONTRACTS] };

const provided = (provider: string, key: string, amount: number, extra: Partial<ProvidedPrice> = {}): ProvidedPrice => ({
    provider, key, tiers: [{ qty: 1, price: eur(amount) }], ...extra,
});

/** Sets values on stored records for one spec and puts the records back afterwards. */
async function withRecords(changes: Record<string, Record<string, unknown>>, run: () => Promise<void>): Promise<void> {
    const before = Object.fromEntries(Object.keys(changes).map((hid) => [hid, records[hid]]));
    for (const [hid, values] of Object.entries(changes)) records[hid] = { ...records[hid], ...values } as IValues;
    try {
        await run();
    } finally {
        for (const [hid, values] of Object.entries(before)) records[hid] = values;
    }
}

describe("provided prices of a position", () => {
    it("takes the form's provided prices as the most specific level of an unsaved position", async () => {
        const client = fakeClient();
        const entry = provided(SUPPLIER, "k1", 7.5, { label: "Offer 1", providerRef: "Content__supplier__offer.o1" });
        const context = await loadContext(client, { position: { order: ORDER, variant: VARIANT, qty: 5, providedPrices: [entry] } }, NOW, BOTH);
        expect(context.levels[0]).toEqual({ source: "provided", ref: `${SUPPLIER}:k1`, table: { tiers: entry.tiers }, label: "Offer 1", providerRef: "Content__supplier__offer.o1" });
        const result = resolvePrice(context);
        expect(result.price?.source).toBe("provided");
        expect(result.price?.sourceRef).toBe(`${SUPPLIER}:k1`);
        expect(result.price?.sourceLabel).toBe("Offer 1");
        expect(result.price?.listUnitPrice).toEqual(eur(7.5));
        expect(result.candidates[0]).toMatchObject({ source: "provided", label: "Offer 1", providerRef: "Content__supplier__offer.o1", tiers: entry.tiers });

        // A new computation with other tiers or another input hash is a new price, even with the same quantity.
        const recomputed = await loadContext(client, { position: { order: ORDER, variant: VARIANT, qty: 5, providedPrices: [{ ...entry, inputHash: "h2" }] } }, NOW, BOTH);
        expect(resolvePrice(recomputed).price?.contextHash).not.toBe(result.price?.contextHash);
        const other = await loadContext(client, { position: { order: ORDER, variant: VARIANT, qty: 5, providedPrices: [provided(SUPPLIER, "k1", 6.1)] } }, NOW, BOTH);
        expect(resolvePrice(other).price?.contextHash).not.toBe(result.price?.contextHash);
    });

    it("ranks an entry by its basis: the position's own first, an article's behind that article's set tiers", async () => {
        const client = fakeClient();
        const at = async (level: "position" | "variant" | "product" | "calculation") => {
            const entry = provided(SUPPLIER, "k", 1.11, { basis: { level, ref: "offer-x" } });
            const context = await loadContext(client, { position: { order: ORDER, variant: VARIANT, qty: 5, providedPrices: [entry] } }, NOW, BOTH);
            return context.levels.map((entryLevel) => entryLevel.source);
        };
        expect(await at("position")).toEqual(["provided", "customerVariantTable", "customerProductTable", "variantTable", "productTable"]);
        // An older provider's own record counts as the position's own.
        expect(await at("calculation")).toEqual(["provided", "customerVariantTable", "customerProductTable", "variantTable", "productTable"]);
        expect(await at("variant")).toEqual(["customerVariantTable", "customerProductTable", "variantTable", "provided", "productTable"]);
        expect(await at("product")).toEqual(["customerVariantTable", "customerProductTable", "variantTable", "productTable", "provided"]);

        // The entry is addressed by provider and key, so a choice survives a new computation.
        const entry = provided(SUPPLIER, "offer-v", 1.11, { label: "Supplier offer 7", mode: "exact", basis: { level: "variant", ref: "offer-v", label: "Offer 7" } });
        const context = await loadContext(client, { position: { order: ORDER, variant: VARIANT, qty: 5, providedPrices: [entry] } }, NOW, BOTH);
        const automatic = resolvePrice(context);
        expect(automatic.price?.source).toBe("customerProductTable");
        expect(automatic.candidates.map((candidate) => candidate.source)).toEqual(["customerProductTable", "variantTable", "provided", "productTable"]);
        const picked = resolvePrice(context, { source: "provided", sourceRef: `${SUPPLIER}:offer-v` });
        expect(picked.price?.listUnitPrice).toEqual(eur(1.11));
        expect(picked.price?.manual).toBe(true);
        // The frozen basis carries the quantity mode of the entry.
        expect(picked.price?.basis).toEqual({ level: "variant", ref: "offer-v", label: "Offer 7", mode: "exact" });
    });

    it("offers the entries stored at an article behind the article's set tiers", async () => {
        const entry = provided(SUPPLIER, "p", 2.22, { label: "Product offer", basis: { level: "product", ref: "offer-p" } });
        await withRecords({ [PRODUCT]: { priceTable: {}, providedPrices: [entry] } }, async () => {
            const client = fakeClient();
            const context = await loadContext(client, { position: { order: ORDER, variant: VARIANT, qty: 5 } }, NOW, BOTH);
            expect(context.levels.map((level) => level.source)).toEqual(["customerVariantTable", "customerProductTable", "variantTable", "productTable", "provided"]);
            expect(context.levels.find((level) => level.source === "productTable")?.table?.tiers).toBeUndefined();
            expect(resolvePrice(context).candidates.map((candidate) => candidate.source)).toEqual(["customerProductTable", "variantTable", "provided"]);
            // Without set tiers the product is priced by its provided price.
            const noVariant = await loadContext(client, { position: { order: ORDER, product: PRODUCT, qty: 5 } }, NOW, BOTH);
            const onlyProduct = resolvePrice({ ...noVariant, levels: noVariant.levels.filter((level) => !level.source.startsWith("customer")) });
            expect(onlyProduct.price?.source).toBe("provided");
            expect(onlyProduct.price?.sourceRef).toBe(`${SUPPLIER}:p`);
            // An article's entries are not part of the context hash: like its tables they price later positions.
            const before = resolvePrice(context).price?.contextHash;
            records[PRODUCT] = { ...records[PRODUCT], providedPrices: [{ ...entry, inputHash: "new" }] };
            expect(resolvePrice(await loadContext(client, { position: { order: ORDER, variant: VARIANT, qty: 5 } }, NOW, BOTH)).price?.contextHash).toBe(before);
        });
    });

    it("ranks an entry with customers on the customer level of its article and offers it to those customers only", async () => {
        const contract = provided(CONTRACTS, "contract-1", 1.5, { label: "Contract 4711", customers: [CUSTOMER] });
        const foreign = provided(CONTRACTS, "contract-2", 0.1, { label: "Contract of another customer", customers: [OTHER_CUSTOMER] });
        const productContract = provided(CONTRACTS, "contract-3", 1.7, { basis: { level: "product" }, customers: [CUSTOMER] });
        await withRecords({ [VARIANT]: { providedPrices: [contract, foreign] }, [PRODUCT]: { providedPrices: [productContract] } }, async () => {
            const context = await loadContext(fakeClient(), { positionHid: POSITION }, NOW, BOTH);
            expect(context.levels.map((level) => [level.source, level.ref])).toEqual([
                ["customerVariantTable", ""],
                ["provided", `${CONTRACTS}:contract-1`],
                ["customerProductTable", "cai-product"],
                ["provided", `${CONTRACTS}:contract-3`],
                ["variantTable", VARIANT],
                ["productTable", PRODUCT],
            ]);
            // The contract of the variant beats the customer's product table.
            const result = resolvePrice(context);
            expect(result.price?.source).toBe("provided");
            expect(result.price?.sourceLabel).toBe("Contract 4711");
            expect(result.price?.listUnitPrice).toEqual(eur(1.5));
            // A position without a customer is offered no customer entry.
            const anonymous = await loadContext(fakeClient(), { position: { variant: VARIANT, qty: 5 } }, NOW, BOTH);
            expect(anonymous.levels.filter((level) => level.source === "provided")).toEqual([]);
        });
    });

    it("takes a provided price with a condition by itself only where the position meets it, and offers it for a choice otherwise", async () => {
        const condition = JSON.stringify({ _hid: "", fields: { category: { $eq: "contract" } } });
        const contract = provided(CONTRACTS, "contract-1", 1.5, { label: "Contract 4711", customers: [CUSTOMER], filter: condition });
        await withRecords({ [VARIANT]: { providedPrices: [contract] } }, async () => {
            const client = () => fakeClient({ lists: { "ordermanagement/customerArticleInfo": [] } });
            // A standard position: the contract is a candidate, but the variant's table prices it.
            const standard = await loadContext(client(), { positionHid: POSITION }, NOW, BOTH);
            expect(standard.levels.find((level) => level.source === "provided")).toMatchObject({ ref: `${CONTRACTS}:contract-1`, byChoice: true });
            const standardPrice = resolvePrice(standard);
            expect(standardPrice.price?.source).toBe("variantTable");
            expect(standardPrice.candidates.find((candidate) => candidate.source === "provided")).toMatchObject({ byChoice: true, label: "Contract 4711" });
            // Chosen by hand it prices the position, also without meeting the condition.
            expect(resolvePrice(standard, { source: "provided", sourceRef: `${CONTRACTS}:contract-1` }).price).toMatchObject({ source: "provided", manual: true, listUnitPrice: eur(1.5) });

            // The position of a contract order: the contract prices it by itself.
            await withRecords({ [POSITION]: { category: "contract" } }, async () => {
                const matching = await loadContext(client(), { positionHid: POSITION }, NOW, BOTH);
                expect(matching.levels.find((level) => level.source === "provided")?.byChoice).toBeUndefined();
                const matchingPrice = resolvePrice(matching);
                expect(matchingPrice.price).toMatchObject({ source: "provided", manual: false, listUnitPrice: eur(1.5) });
                // Meeting the condition is part of what the price depends on: the position is priced again when it changes.
                expect(matchingPrice.price?.contextHash).not.toBe(standardPrice.price?.contextHash);
            });
        });
        // Without any condition in play the hash is the one a position had before.
        await withRecords({ [VARIANT]: { providedPrices: [provided(CONTRACTS, "contract-1", 1.5, { customers: [CUSTOMER] })] } }, async () => {
            const plain = resolvePrice(await loadContext(fakeClient({ lists: { "ordermanagement/customerArticleInfo": [] } }), { positionHid: POSITION }, NOW, BOTH));
            const none = resolvePrice(await loadContext(fakeClient({ lists: { "ordermanagement/customerArticleInfo": [] } }), { positionHid: POSITION }, NOW, { order: [] }));
            expect(plain.price?.source).toBe("provided");
            expect(plain.price?.contextHash).toBe(none.price?.contextHash);
        });
    });

    it("prices an article by the entry its table is linked to, and keeps the table's tiers when the entry is gone", async () => {
        const entry = provided(SUPPLIER, "k1", 4, { label: "Supplier offer 1" });
        const linked = { origin: "provided", sourceRef: `${SUPPLIER}:k1`, tiers: [{ qty: 1, price: eur(9) }] };
        await withRecords({ [VARIANT]: { priceTable: linked, providedPrices: [entry] } }, async () => {
            const context = await loadContext(fakeClient(), { position: { variant: VARIANT, qty: 5 } }, NOW, BOTH);
            expect(context.levels.find((level) => level.source === "variantTable")?.table).toEqual({ ...linked, tiers: entry.tiers });
            expect(context.warnings).toEqual([]);
            expect(resolvePrice(context).price).toMatchObject({ source: "variantTable", listUnitPrice: eur(4) });

            // The supplier app is gone: the table keeps the tiers it was linked with, and says so.
            const gone = await loadContext(fakeClient(), { position: { variant: VARIANT, qty: 5 } }, NOW, { order: [CONTRACTS] });
            expect(gone.levels.find((level) => level.source === "variantTable")?.table).toEqual(linked);
            expect(gone.warnings).toContain(`the price table of ${VARIANT} is linked to the provided price ${SUPPLIER}:k1, which is not there`);
        });
    });

    it("prices a linked tier with the provided tier that applies at its quantity, and keeps the tiers set by hand", async () => {
        const entry = provided(SUPPLIER, "k1", 4, { label: "Supplier offer 1", tiers: [{ qty: 1, price: eur(4) }, { qty: 10, price: eur(3) }] });
        const table = { tiers: [{ qty: 1, price: eur(9), linked: true }, { qty: 5, price: eur(8) }, { qty: 20, price: eur(7), linked: true }] };
        await withRecords({ [VARIANT]: { priceTable: table, providedPrices: [entry] } }, async () => {
            const context = await loadContext(fakeClient({ lists: { "ordermanagement/customerArticleInfo": [] } }), { position: { variant: VARIANT, qty: 20 } }, NOW, BOTH);
            expect(context.levels.find((level) => level.source === "variantTable")?.table?.tiers).toEqual([
                { qty: 1, price: eur(4), linked: true }, { qty: 5, price: eur(8) }, { qty: 20, price: eur(3), linked: true },
            ]);
            expect(context.warnings).toEqual([]);
            expect(resolvePrice(context).price).toMatchObject({ source: "variantTable", listUnitPrice: eur(3) });

            // The supplier app is gone: the linked tiers keep the price they were linked with, and the loader says so.
            const gone = await loadContext(fakeClient({ lists: { "ordermanagement/customerArticleInfo": [] } }), { position: { variant: VARIANT, qty: 20 } }, NOW, { order: [CONTRACTS] });
            expect(gone.levels.find((level) => level.source === "variantTable")?.table?.tiers).toEqual(table.tiers);
            expect(gone.warnings).toContain(`2 linked tiers of the price table of ${VARIANT} follow a provided price that is not there and keep the price they were linked with`);
        });
    });

    it("lets a customer's price table follow the provided price of its article", async () => {
        const entry = provided(SUPPLIER, "k1", 4);
        const infos = [
            { _hid: "cai-variant", product: PRODUCT, variant: VARIANT, customer: CUSTOMER, priceTable: { tiers: [{ qty: 1, price: eur(9), linked: true }] } },
            { _hid: "cai-product", product: PRODUCT, customer: CUSTOMER, priceTable: { tiers: [{ qty: 1, price: eur(9), linked: true }] } },
        ];
        // The customer's table of the variant follows the variant's entry, the one of the product has no entry to follow.
        await withRecords({ [VARIANT]: { providedPrices: [entry] } }, async () => {
            const context = await loadContext(fakeClient({ lists: { "ordermanagement/customerArticleInfo": infos } }), { position: { order: ORDER, variant: VARIANT, qty: 5 } }, NOW, BOTH);
            expect(context.levels.find((level) => level.source === "customerVariantTable")?.table?.tiers).toEqual([{ qty: 1, price: eur(4), linked: true }]);
            expect(context.levels.find((level) => level.source === "customerProductTable")?.table?.tiers).toEqual([{ qty: 1, price: eur(9), linked: true }]);
            expect(context.warnings).toContain("1 linked tier of the price table of cai-product follows a provided price that is not there and keeps the price it was linked with");
            expect(resolvePrice(context).price).toMatchObject({ source: "customerVariantTable", listUnitPrice: eur(4) });
        });
    });

    it("lets a customer's price table with provided prices of its own follow those, one without follow its article's", async () => {
        const article = provided(SUPPLIER, "k1", 4);
        const own = provided(SUPPLIER, "k1", 5.5);
        const linked = { tiers: [{ qty: 1, price: eur(9), linked: true }] };
        const infos = [
            { _hid: "cai-variant", product: PRODUCT, variant: VARIANT, customer: CUSTOMER, priceTable: linked, providedPrices: [own] },
            { _hid: "cai-product", product: PRODUCT, customer: CUSTOMER, priceTable: linked, providedPrices: [] },
        ];
        await withRecords({ [VARIANT]: { providedPrices: [article] }, [PRODUCT]: { providedPrices: [provided(SUPPLIER, "k1", 6)] } }, async () => {
            const context = await loadContext(fakeClient({ lists: { "ordermanagement/customerArticleInfo": infos } }), { position: { order: ORDER, variant: VARIANT, qty: 5 } }, NOW, BOTH);
            expect(context.levels.find((level) => level.source === "customerVariantTable")?.table?.tiers).toEqual([{ qty: 1, price: eur(5.5), linked: true }]);
            expect(context.levels.find((level) => level.source === "customerProductTable")?.table?.tiers).toEqual([{ qty: 1, price: eur(6), linked: true }]);
        });
    });

    it("ignores an empty list, a cleared one (null) and the calculated price an older version stored", async () => {
        await withRecords({ [POSITION]: { providedPrices: [provided(SUPPLIER, "k1", 9.9)], calculatedPrice: { tiers: [{ qty: 1, price: eur(8.8) }], provider: "old" } } }, async () => {
            const client = fakeClient();
            const saved = await loadContext(client, { positionHid: POSITION }, NOW, BOTH);
            expect(saved.levels[0].source).toBe("provided");
            expect(saved.levels.filter((level) => level.source === "provided")).toHaveLength(1);
            const cleared = await loadContext(client, { positionHid: POSITION, position: { providedPrices: null } }, NOW, BOTH);
            expect(cleared.levels.map((level) => level.source)).not.toContain("provided");
            const empty = await loadContext(client, { positionHid: POSITION, position: { providedPrices: [] } }, NOW, BOTH);
            expect(empty.levels.map((level) => level.source)).not.toContain("provided");
        });
    });

    it("drops a manual choice of a source an older version froze, with a warning", async () => {
        const legacy = { source: "calculated", sourceRef: "Content__supplier__offer.o1", manual: true, contextHash: "old", unitPrice: eur(3) };
        await withRecords({ [POSITION]: { price: legacy } }, async () => {
            const context = await loadContext(fakeClient(), { positionHid: POSITION }, NOW, BOTH);
            const result = resolvePrice(context);
            expect(result.price?.source).toBe("customerProductTable");
            expect(result.changed).toBe(true);
            expect(context.warnings).toContain("manual source calculated is no longer a candidate, fell back to customerProductTable");
        });
    });
});

describe("two providers", () => {
    const supplierAtVariant = provided(SUPPLIER, "k1", 2.5, { label: "Supplier price", basis: { level: "variant" } });
    const contractAtVariant = provided(CONTRACTS, "c1", 2.4, { label: "Frame contract" });
    const supplierAtPosition = provided(SUPPLIER, "k2", 2.9, { label: "Position offer" });
    /** The variant has no set tiers: its provided prices price it. */
    const variantValues = { priceTable: {}, providedPrices: [contractAtVariant] };

    const sourcesOf = async (ranking: ProviderRanking, positionEntries: Array<ProvidedPrice>): Promise<{ labels: Array<string | undefined>; chosen?: string }> => {
        const context = await loadContext(fakeClient({ lists: { "ordermanagement/customerArticleInfo": [] } }), { position: { variant: VARIANT, qty: 5, providedPrices: positionEntries } }, NOW, ranking);
        const result = resolvePrice(context);
        return { labels: result.candidates.map((candidate) => candidate.label ?? candidate.source), chosen: result.price?.sourceLabel ?? result.price?.source };
    };

    it("on the same level: the provider order decides, the older app without the setting", async () => {
        // Both entries were made for the position, at the variant level; the list order does not count.
        const contractForPosition = { ...contractAtVariant, basis: { level: "variant" as const } };
        await withRecords({ [VARIANT]: { priceTable: {} } }, async () => {
            expect(await sourcesOf(BOTH, [contractForPosition, supplierAtVariant])).toEqual({ labels: ["Supplier price", "Frame contract", "productTable"], chosen: "Supplier price" });
        });
    });

    it("on the same level: the record the entry sits on comes before the provider order", async () => {
        await withRecords({ [VARIANT]: variantValues }, async () => {
            // The supplier app's entry made for the position beats the contract stored at the variant.
            expect(await sourcesOf({ order: [CONTRACTS, SUPPLIER] }, [supplierAtVariant])).toEqual({ labels: ["Supplier price", "Frame contract", "productTable"], chosen: "Supplier price" });
        });
    });

    it("on the same level: the setting puts the other provider first", async () => {
        await withRecords({ [VARIANT]: { priceTable: {}, providedPrices: [contractAtVariant, { ...supplierAtVariant, key: "k3", label: "Stored supplier price" }] } }, async () => {
            expect(await sourcesOf({ order: [CONTRACTS, SUPPLIER] }, [])).toEqual({ labels: ["Frame contract", "Stored supplier price", "productTable"], chosen: "Frame contract" });
            expect(await sourcesOf({ order: [SUPPLIER, CONTRACTS] }, [])).toEqual({ labels: ["Stored supplier price", "Frame contract", "productTable"], chosen: "Stored supplier price" });
        });
    });

    it("on different levels: the level decides, whatever the provider order", async () => {
        await withRecords({ [VARIANT]: variantValues }, async () => {
            expect(await sourcesOf({ order: [CONTRACTS, SUPPLIER] }, [supplierAtPosition])).toEqual({ labels: ["Position offer", "Frame contract", "productTable"], chosen: "Position offer" });
        });
    });

    it("does not offer the entries of an app that is no longer installed, and says so", async () => {
        await withRecords({ [VARIANT]: variantValues }, async () => {
            expect(await sourcesOf({ order: [SUPPLIER] }, [supplierAtVariant])).toEqual({ labels: ["Supplier price", "productTable"], chosen: "Supplier price" });
            expect(await sourcesOf({ order: [CONTRACTS] }, [supplierAtPosition])).toEqual({ labels: ["Frame contract", "productTable"], chosen: "Frame contract" });
            const context = await loadContext(fakeClient(), { position: { variant: VARIANT, qty: 5, providedPrices: [supplierAtPosition] } }, NOW, { order: [CONTRACTS] });
            expect(context.warnings).toContain(`the provided price "Position offer" of ${SUPPLIER} is not offered: the app is not installed`);
        });
    });

    it("offers the customer entries of both providers on the customer level, ranked by the provider order", async () => {
        const supplierContract = provided(SUPPLIER, "k9", 2.0, { label: "Supplier contract", customers: [CUSTOMER] });
        const frame = provided(CONTRACTS, "c9", 1.9, { label: "Contract 4711", customers: [CUSTOMER] });
        await withRecords({ [VARIANT]: { priceTable: {}, providedPrices: [supplierContract, frame] } }, async () => {
            const at = async (ranking: ProviderRanking) => resolvePrice(await loadContext(fakeClient({ lists: { "ordermanagement/customerArticleInfo": [] } }), { positionHid: POSITION }, NOW, ranking));
            expect((await at(BOTH)).candidates.map((candidate) => candidate.label ?? candidate.source)).toEqual(["Supplier contract", "Contract 4711", "productTable"]);
            expect((await at({ order: [CONTRACTS, SUPPLIER] })).price?.sourceLabel).toBe("Contract 4711");
        });
    });
});

describe("the plain unit and total numbers of an order position", () => {
    it("are a change of their own when they differ from the frozen price, and only for an order position", async () => {
        await withRecords({ [POSITION]: {} }, async () => {
            const client = fakeClient();
            const first = resolvePrice(await loadContext(client, { positionHid: POSITION }, NOW, BOTH));
            records[POSITION] = { ...records[POSITION], price: first.price, tax: first.tax, unitPrice: first.unitPrice, totalPrice: first.totalPrice };
            expect(resolvePrice(await loadContext(client, { positionHid: POSITION }, NOW, BOTH)).changed).toBe(false);

            // A form saved the new price but not the numbers (the tax stays 0 for this customer).
            records[POSITION] = { ...records[POSITION], unitPrice: 1.23 };
            const stale = resolvePrice(await loadContext(client, { positionHid: POSITION }, NOW, BOTH));
            expect(stale.changed).toBe(true);
            expect(stale.unitPrice).toBe(first.unitPrice);
        });
        // An inquiry position has no such numbers.
        records["Content__ordermanagement__inquiry.i9"] = { _hid: "Content__ordermanagement__inquiry.i9", customer: { existingCustomer: CUSTOMER } };
        records["Content__ordermanagement__inquiryPosition.ip9"] = { _hid: "Content__ordermanagement__inquiryPosition.ip9", inquiry: "Content__ordermanagement__inquiry.i9", variant: VARIANT, qty: { amount: 120, unit: "piece" } };
        const client = fakeClient();
        const first = resolvePrice(await loadContext(client, { positionHid: "Content__ordermanagement__inquiryPosition.ip9" }, NOW, BOTH));
        records["Content__ordermanagement__inquiryPosition.ip9"] = { ...records["Content__ordermanagement__inquiryPosition.ip9"], price: first.price, tax: first.tax };
        expect(resolvePrice(await loadContext(client, { positionHid: "Content__ordermanagement__inquiryPosition.ip9" }, NOW, BOTH)).changed).toBe(false);
    });
});

describe("read cost", () => {
    it("loads one position with a request per record it needs, none populated, however many positions its order holds", async () => {
        /** One position of an order of `size` positions: what loading it reads and populates. */
        const cost = async (size: number): Promise<{ gets: Array<string>; populated: number; reads: Array<RestApiQueryString | undefined> }> => {
            const order = `Content__ordermanagement__order.size${size}`;
            const positions = Array.from({ length: size }, (_, index) => `Content__ordermanagement__orderPosition.size${size}p${index}`);
            records[order] = { ...records[ORDER], _hid: order };
            for (const hid of positions) records[hid] = { _hid: hid, order, product: PRODUCT, variant: VARIANT, qty: { amount: 10, unit: "piece" } };
            try {
                const client = fakeClient();
                await loadContext(client, { positionHid: positions[0] }, NOW);
                return {
                    gets: client.calls.filter((call) => call.startsWith("get ")).map((call) => call.replace(order, "<order>").replace(positions[0], "<position>")),
                    populated: client.populated.length,
                    reads: client.reads,
                };
            } finally {
                delete records[order];
                for (const hid of positions) delete records[hid];
            }
        };
        const small = await cost(2);
        const large = await cost(40);

        // A populated read would also expand the order's positions (a virtual backwards list), and
        // each of them its own references: its cost would grow with the order.
        expect(large).toEqual(small);
        expect(small.populated).toBe(0);
        expect(small.reads.every((params) => !params?.populateLevel && !params?.populate)).toBe(true);
        expect(small.gets).toEqual(["get <position>", "get <order>", `get ${CUSTOMER}`, `get ${VARIANT}`, `get ${PRODUCT}`, `get ${PRODUCT_TYPE}`]);
    });
});

describe("a populated shape reaching the loader", () => {
    const SAVED = "Content__ordermanagement__orderPosition.saved";
    const EXPRESS = "Content__ordermanagement__priceRule.express";
    const express: IValues = { _hid: EXPRESS, label: "Express +2 EUR", operation: "amount", value: 2, priority: 90, mode: "optional", active: true };
    const withExpress = { "ordermanagement/priceRule": [...lists["ordermanagement/priceRule"], express] };
    /** The read as stored, and the same read populated three hops deep the way the core would answer it. */
    const shapes: Array<FakeClientOptions> = [{}, { populateLevel: 3 }];

    /** Saves a position (and the rules it may name) for one spec and removes them afterwards. */
    async function withPosition(values: Record<string, unknown>, run: () => Promise<void>, extra: Array<IValues> = [express]): Promise<void> {
        records[SAVED] = { _hid: SAVED, order: ORDER, product: PRODUCT, variant: VARIANT, qty: { amount: 120, unit: "piece" }, ...values };
        for (const record of extra) records[String(record._hid)] = record;
        try {
            await run();
        } finally {
            delete records[SAVED];
            for (const record of extra) delete records[String(record._hid)];
        }
    }

    /** What the workflow writes when the node answers changed. */
    function freeze(result: ResolveResult): void {
        if (result.changed) records[SAVED] = { ...records[SAVED], price: result.price, tax: result.tax, unitPrice: result.unitPrice, totalPrice: result.totalPrice };
    }

    /** The context without the labels the core attaches to records it reads or populates. */
    function withoutLabels(value: unknown): unknown {
        return JSON.parse(JSON.stringify(value, (key, entry: unknown) => (key === "_label" ? undefined : entry))) as unknown;
    }

    it("the fake populates like the core: schema driven, in schema order, backwards lists filled in", async () => {
        await withPosition({ tax: { taxClass: TAX_CLASS, taxScheme: "euB2b", rate: 0 }, price: { rulesApplied: [{ rule: EXPRESS, label: "Express" }] }, notes: CUSTOMER }, async () => {
            const client = fakeClient();
            const read = await client.getRaw<IValues>(SAVED, { populateLevel: 3 });
            const at = (path: string): unknown => path.split(".").reduce<unknown>((value, key) => (Array.isArray(value) ? value[Number(key)] : isObject(value) ? value[key] : undefined), read);
            expect(at("order.customer.name")).toBe("Daimler");
            expect(at("tax.taxClass._hid")).toBe(TAX_CLASS);
            expect(at("price.rulesApplied.0.rule._hid")).toBe(EXPRESS);
            // Only reference fields: a hid in a text field stays text.
            expect(at("notes")).toBe(CUSTOMER);
            // The order brings its positions, the read one among them — populated, not expanded again.
            expect((at("order.positions") as Array<IValues>).map((position) => position._hid)).toEqual([POSITION, SAVED]);
            expect(at("order.positions.1.order")).toBe(ORDER);
            // The product comes before the variant: expanded there, so the variant's product is
            // populated but no longer expanded.
            expect(at("product.productType.code")).toBe("SG");
            expect(at("variant.product._hid")).toBe(PRODUCT);
            expect(at("variant.product.productType")).toBe(PRODUCT_TYPE);
            // One hop: the variant as a record, its own references as hids.
            const oneHop = await client.getRaw<IValues>(SAVED, { populateLevel: 1 });
            expect((oneHop.variant as IValues).product).toBe(PRODUCT);
            // Unasked, nothing is populated, but the backwards list is there as hids.
            const plain = await client.getRaw<IValues>(ORDER);
            expect(plain.customer).toBe(CUSTOMER);
            expect(plain.positions).toEqual([POSITION, SAVED]);
            // Forced, a read comes populated without being asked.
            expect((await fakeClient({ populateLevel: 3 }).getRaw<IValues>(SAVED)).order).toMatchObject({ _hid: ORDER, customer: { name: "Daimler" } });
        });
    });

    it("answers changed=false when the frozen position is resolved again", async () => {
        for (const shape of shapes) {
            await withPosition({}, async () => {
                const client = fakeClient(shape);
                const first = resolvePrice(await loadContext(client, { positionHid: SAVED }, NOW));
                expect(first.changed).toBe(true);
                expect(first.tax?.taxClass).toBe(TAX_CLASS);
                freeze(first);

                // A populated read hands the frozen tax class back as the tax record; the loader keeps its hid.
                const context = await loadContext(client, { positionHid: SAVED }, NOW);
                expect(context.existingTax?.taxClass).toBe(TAX_CLASS);
                const second = resolvePrice(context);
                expect(second.changed).toBe(false);
                expect(second.price?.contextHash).toBe(first.price?.contextHash);
            });
        }
    });

    it("keeps an optional rule the user chose when the position is resolved again", async () => {
        for (const shape of shapes) {
            await withPosition({}, async () => {
                const client = fakeClient({ ...shape, lists: withExpress });
                freeze(resolvePrice(await loadContext(client, { positionHid: SAVED }, NOW), { optionalRules: [EXPRESS] }));

                const settled = resolvePrice(await loadContext(client, { positionHid: SAVED }, NOW));
                expect(settled.price?.manual).toBe(true);
                expect(settled.price?.rulesApplied.map((applied) => applied.rule)).toEqual(["rule-daimler", EXPRESS]);
                expect(settled.price?.unitPrice).toEqual(eur(4.2));
                freeze(settled);

                const again = resolvePrice(await loadContext(client, { positionHid: SAVED }, NOW));
                expect(again.changed).toBe(false);
                expect(again.price?.rulesApplied.map((applied) => applied.rule)).toEqual(["rule-daimler", EXPRESS]);
                expect(again.price?.unitPrice).toEqual(eur(4.2));
            });
        }
    });

    it("matches rule filters against the stored hids and the records the filter contract populates", async () => {
        const rule = (hid: string, priority: number, fields: Record<string, unknown>): IValues => ({
            _hid: hid, label: hid, operation: "percent", value: 0, priority, active: true, filter: JSON.stringify({ _hid: "", fields }),
        });
        const rules = [
            // Records by the contract: the order's customer, the variant's product and its type.
            rule("Content__ordermanagement__priceRule.byCustomer", 1, { "order.customer._hid": { $eq: CUSTOMER } }),
            rule("Content__ordermanagement__priceRule.byScheme", 2, { "order.customer.taxScheme": { $eq: "euB2b" } }),
            rule("Content__ordermanagement__priceRule.byType", 3, { "variant.product.productType.code": { $eq: "SG" } }),
            // Hids as stored: a reference of one of those records, a reference in the position's own document.
            rule("Content__ordermanagement__priceRule.byClass", 4, { "variant.product.tax": { $eq: TAX_CLASS } }),
            rule("Content__ordermanagement__priceRule.byFrozenClass", 5, { "tax.taxClass": { $in: [TAX_CLASS] } }),
        ];
        await withPosition({ tax: { taxClass: TAX_CLASS, taxScheme: "euB2b", rate: 0, amount: eur(0) } }, async () => {
            for (const shape of shapes) {
                const context = await loadContext(fakeClient({ ...shape, lists: { "ordermanagement/priceRule": rules } }), { positionHid: SAVED }, NOW);
                expect(resolvePrice(context).price?.rulesApplied.map((applied) => applied.rule)).toEqual(rules.map((entry) => entry._hid));
            }
        }, rules);
    });

    it("loads the same context — and so the same context hash — whether the read came populated or not", async () => {
        await withPosition({}, async () => {
            freeze(resolvePrice(await loadContext(fakeClient({ lists: withExpress }), { positionHid: SAVED }, NOW), { optionalRules: [EXPRESS] }));

            const populated = await loadContext(fakeClient({ populateLevel: 3, lists: withExpress }), { positionHid: SAVED }, NOW);
            const unpopulated = await loadContext(fakeClient({ lists: withExpress }), { positionHid: SAVED }, NOW);

            expect(populated.existing).toEqual(unpopulated.existing);
            expect(populated.existingTax).toEqual(unpopulated.existingTax);
            expect(withoutLabels(populated.filterContext)).toEqual(withoutLabels(unpopulated.filterContext));
            expect(populated.levels).toEqual(unpopulated.levels);
            expect(resolvePrice(populated).price?.contextHash).toBe(resolvePrice(unpopulated).price?.contextHash);
        });
    });
});

describe("asStored", () => {
    it("turns populated content records back into their hids and keeps embedded values as they are", () => {
        const block = { _hid: "Field_block_61f7fce3db983375bd8a4a68_customerDetails.63e3bab862db890337597e75", existingCustomer: { _hid: CUSTOMER, name: "Daimler", _label: "Daimler" } };
        const attribute = { _hid: "Field__reference.6aa547f7c426ba76ce490974", fieldType: "reference", reference: { type: "Content__masterdata__material" } };
        const stored = asStored({
            _hid: POSITION,
            _label: "10 · Sign",
            order: { _hid: ORDER, customer: { _hid: CUSTOMER, name: "Daimler" } },
            customer: block,
            variationAttributes: { material: attribute },
            price: { rulesApplied: [{ rule: { _hid: "Content__ordermanagement__priceRule.r1", label: "R1" }, label: "R1" }] },
            tax: { taxClass: { _hid: TAX_CLASS, name: "Standard" }, rate: 0.19 },
            qty: { amount: 1, unit: "piece" },
            notes: null,
        });
        expect(stored).toEqual({
            _hid: POSITION,
            _label: "10 · Sign",
            order: ORDER,
            customer: { _hid: block._hid, existingCustomer: CUSTOMER },
            variationAttributes: { material: attribute },
            price: { rulesApplied: [{ rule: "Content__ordermanagement__priceRule.r1", label: "R1" }] },
            tax: { taxClass: TAX_CLASS, rate: 0.19 },
            qty: { amount: 1, unit: "piece" },
            notes: null,
        });
        expect(asStored(undefined)).toBeUndefined();
    });
});
