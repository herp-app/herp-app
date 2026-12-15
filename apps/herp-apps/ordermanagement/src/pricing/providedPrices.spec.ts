import { describe, expect, it } from "@jest/globals";
import {
    articleTiers, comparisonArticle, entryLevel, entryRef, followedEntry, isOffered, keepsProvidedPrices, linkableEntries, linkedEntry, perTierLinks,
    pricelessEntries, providedPricesOf, providerStates, rankEntries, rankingOfStates, rankProviders, referenceEntry, resolveTiers,
    setProvidedPrice, tableDeviation, withTierLinks, type ProviderRanking,
} from "./providedPrices.js";
import { conditionMatches } from "./conditions.js";
import { eur, type PriceTable, type ProvidedPrice } from "./types.js";

/**
 * @file Specs of the provided price helpers: the identity of an entry, which entries are offered and
 * in which order providers win a tie, the level an entry ranks on, the tiers an article shows, the
 * deviation of a table from the provided price it is compared with, whose provided prices a record
 * without any of its own is compared with (its article's), the tiers that follow a provided price
 * (a link per tier) and the upsert and removal behind the node "Set provided price".
 */

const SUPPLIER = "App.6100000000000000000000a1";
const CONTRACTS = "App.6a00000000000000000000b2";
const SHOP = "App.6900000000000000000000c3";

const entry = (provider: string, key: string, extra: Partial<ProvidedPrice> = {}): ProvidedPrice => ({
    provider, key, tiers: [{ qty: 1, price: eur(1) }], ...extra,
});

describe("entry identity", () => {
    it("is provider and key", () => {
        expect(entryRef({ provider: SUPPLIER, key: "offer-1" })).toBe(`${SUPPLIER}:offer-1`);
    });

    it("reads a stored list and drops what is no entry", () => {
        const list = providedPricesOf([
            entry(SUPPLIER, "a"),
            { provider: SUPPLIER },
            { key: "b" },
            null,
            "text",
            { ...entry(CONTRACTS, "c"), customers: ["Content__masterdata__customers.c1", { _hid: "Content__masterdata__customers.c2", name: "Populated" }] },
        ]);
        expect(list.map(entryRef)).toEqual([`${SUPPLIER}:a`, `${CONTRACTS}:c`]);
        // A populated customer counts by its hid.
        expect(list[1].customers).toEqual(["Content__masterdata__customers.c1", "Content__masterdata__customers.c2"]);
        expect(providedPricesOf(undefined)).toEqual([]);
        expect(providedPricesOf({ provider: SUPPLIER, key: "a" })).toEqual([]);
    });
});

describe("rankProviders", () => {
    const installed = [
        { hid: SHOP, name: "shop.example.com", label: "Shop" },
        { hid: CONTRACTS, name: "contracts.example.com", label: "Contracts" },
        { hid: SUPPLIER, name: "supplier.example.com", label: "Supplier prices" },
    ];

    it("without the setting ranks the apps by their hid, the older app first", () => {
        expect(rankProviders(installed, undefined).order).toEqual([SUPPLIER, SHOP, CONTRACTS]);
        expect(rankProviders(installed, []).order).toEqual([SUPPLIER, SHOP, CONTRACTS]);
    });

    it("puts the apps the setting names first, by hid or by name, then the others", () => {
        expect(rankProviders(installed, ["contracts.example.com"]).order).toEqual([CONTRACTS, SUPPLIER, SHOP]);
        expect(rankProviders(installed, [SHOP, " contracts.example.com "]).order).toEqual([SHOP, CONTRACTS, SUPPLIER]);
    });

    it("ignores names of apps that are not installed, blanks and repeats", () => {
        const ranking = rankProviders(installed, ["gone.example.com", "", CONTRACTS, CONTRACTS, "App.000000000000000000000000"]);
        expect(ranking.order).toEqual([CONTRACTS, SUPPLIER, SHOP]);
        expect(ranking.labels).toEqual({ [SHOP]: "Shop", [CONTRACTS]: "Contracts", [SUPPLIER]: "Supplier prices" });
    });
});

describe("offered entries", () => {
    const ranking: ProviderRanking = { order: [CONTRACTS, SUPPLIER] };

    it("offers the entries of installed apps only, and every entry while nothing is known about the apps", () => {
        expect(isOffered(entry(SUPPLIER, "a"), ranking)).toBe(true);
        expect(isOffered(entry(SHOP, "a"), ranking)).toBe(false);
        expect(isOffered(entry(SHOP, "a"), undefined)).toBe(true);
    });

    it("ranks by the record first, then by the provider order, then by the list order", () => {
        const position = [entry(SUPPLIER, "p1"), entry(CONTRACTS, "p2")];
        const variant = [entry(SUPPLIER, "v1"), entry(CONTRACTS, "v2"), entry(CONTRACTS, "v3")];
        expect(rankEntries([position, variant], ranking).map((item) => item.key)).toEqual(["p2", "p1", "v2", "v3", "v1"]);
        // Unknown apps: by hid, the older app first.
        expect(rankEntries([variant], undefined).map((item) => item.key)).toEqual(["v1", "v2", "v3"]);
    });
});

describe("entryLevel", () => {
    it("takes the variant and product level of the basis, else the level of the record the entry sits on", () => {
        expect(entryLevel(entry(SUPPLIER, "a", { basis: { level: "variant", ref: "x" } }), "position")).toBe("variant");
        expect(entryLevel(entry(SUPPLIER, "a", { basis: { level: "product", ref: "x" } }), "variant")).toBe("product");
        expect(entryLevel(entry(SUPPLIER, "a", { basis: { level: "position", ref: "x" } }), "position")).toBe("position");
        // An older provider's own record counts as the position's own.
        expect(entryLevel(entry(SUPPLIER, "a", { basis: { level: "calculation", ref: "x" } }), "position")).toBe("position");
        expect(entryLevel(entry(SUPPLIER, "a"), "position")).toBe("position");
        expect(entryLevel(entry(SUPPLIER, "a"), "variant")).toBe("variant");
        expect(entryLevel(entry(SUPPLIER, "a", { basis: { level: "position" } }), "product")).toBe("product");
    });
});

describe("the tiers an article shows", () => {
    const set = [{ qty: 1, price: eur(5) }];
    const supplier = entry(SUPPLIER, "k1", { tiers: [{ qty: 1, price: eur(4) }] });
    const contract = entry(CONTRACTS, "c1", { tiers: [{ qty: 1, price: eur(3) }], customers: ["Content__masterdata__customers.c1"] });
    const other = entry(CONTRACTS, "k2", { tiers: [{ qty: 1, price: eur(4.5) }] });

    it("are the set tiers first", () => {
        expect(articleTiers({ tiers: set }, [supplier])).toBe(set);
    });

    it("of a linked table are the tiers of its entry while it is there and offered, else the kept ones", () => {
        const linked = { origin: "provided" as const, sourceRef: entryRef(other), tiers: [{ qty: 1, price: eur(9) }] };
        expect(linkedEntry(linked, [supplier, other])).toBe(other);
        expect(articleTiers(linked, [supplier, other])).toEqual(other.tiers);
        expect(linkedEntry(linked, [supplier, other], { order: [SUPPLIER] })).toBeUndefined();
        expect(articleTiers(linked, [supplier, other], { order: [SUPPLIER] })).toEqual(linked.tiers);
        expect(linkedEntry({ origin: "manual", sourceRef: entryRef(other) }, [other])).toBeUndefined();
    });

    it("without set tiers are those of the first offered entry for every customer", () => {
        expect(articleTiers({}, [contract, other, supplier])).toEqual(supplier.tiers);
        expect(articleTiers({}, [contract, other, supplier], { order: [CONTRACTS, SUPPLIER] })).toEqual(other.tiers);
        expect(articleTiers({}, [contract])).toBeUndefined();
        expect(articleTiers(undefined, [])).toBeUndefined();
    });
});

describe("the deviation of a table from the provided price it is compared with", () => {
    const supplier = entry(SUPPLIER, "k1", { tiers: [{ qty: 10, price: eur(2) }, { qty: 50, price: eur(1.8) }] });
    const other = entry(CONTRACTS, "k2", { tiers: [{ qty: 10, price: eur(2.5) }] });
    const contract = entry(CONTRACTS, "c1", { tiers: [{ qty: 10, price: eur(1) }], customers: ["Content__masterdata__customers.c1"] });
    const empty = entry(SHOP, "e1", { tiers: [] });
    const manual: PriceTable = { origin: "manual", tiers: [{ qty: 10, price: eur(1.5) }, { qty: 50, price: eur(1.8) }] };

    it("links to and compares with offered entries that have tiers and apply to every customer, in rank order", () => {
        expect(linkableEntries([contract, empty, other, supplier]).map(entryRef)).toEqual([entryRef(supplier), entryRef(other)]);
        expect(linkableEntries([contract, other, supplier], { order: [CONTRACTS, SUPPLIER] }).map(entryRef)).toEqual([entryRef(other), entryRef(supplier)]);
        expect(linkableEntries([other, supplier], { order: [CONTRACTS] }).map(entryRef)).toEqual([entryRef(other)]);
    });

    it("compares with the linked entry, else with the first entry the table can link to", () => {
        expect(referenceEntry({ origin: "provided", sourceRef: entryRef(other) }, [supplier, other])).toBe(other);
        expect(referenceEntry(manual, [contract, other, supplier])).toBe(supplier);
        expect(referenceEntry(manual, [contract, other, supplier], { order: [CONTRACTS, SUPPLIER] })).toBe(other);
        expect(referenceEntry(manual, [contract, empty])).toBeUndefined();
    });

    it("is the worst tier of the set tiers against that entry, read live from the entry", () => {
        expect(tableDeviation(manual, [contract, supplier])).toBe(-25);
        // The provider recalculated its entry: the deviation follows it.
        const recalculated = { ...supplier, tiers: [{ qty: 10, price: eur(1.5) }, { qty: 50, price: eur(1.5) }] };
        expect(tableDeviation(manual, [contract, recalculated])).toBe(20);
        expect(tableDeviation(manual, [contract, other, supplier], { order: [CONTRACTS, SUPPLIER] })).toBe(-40);
    });

    it("compares a set tier the entry has no tier of with the entry's tier that applies at that quantity", () => {
        // 500 at 1.20 against the supplier's tier of 50 (1.80): the article is sold a third below it.
        const contractTable: PriceTable = { origin: "manual", tiers: [{ qty: 500, price: eur(1.2) }] };
        expect(tableDeviation(contractTable, [supplier])).toBe(-33.33);
    });

    it("never reads a stored deviation", () => {
        expect(tableDeviation({ ...manual, deviationPercent: 7 }, [supplier])).toBe(-25);
        expect(tableDeviation({ ...manual, deviationPercent: 7 }, [])).toBeUndefined();
        expect(tableDeviation({ origin: "provided", sourceRef: entryRef(supplier), tiers: manual.tiers, deviationPercent: 7 }, [supplier])).toBeUndefined();
    });

    it("is undefined for a linked table, which sells at the tiers of its entry, also when the entry is gone", () => {
        const linked: PriceTable = { origin: "provided", sourceRef: entryRef(other), tiers: [{ qty: 10, price: eur(9) }] };
        expect(tableDeviation(linked, [supplier, other])).toBeUndefined();
        expect(tableDeviation(linked, [supplier])).toBeUndefined();
    });

    it("is undefined without set tiers and without an entry to compare with", () => {
        expect(tableDeviation({ origin: "manual", tiers: [] }, [supplier])).toBeUndefined();
        expect(tableDeviation({ origin: "product", tiers: [] }, [supplier])).toBeUndefined();
        expect(tableDeviation(undefined, [supplier])).toBeUndefined();
        expect(tableDeviation(manual, [contract])).toBeUndefined();
        expect(tableDeviation(manual, [supplier], { order: [CONTRACTS] })).toBeUndefined();
    });

    it("compares a quantity below the entry's smallest tier with that smallest tier", () => {
        // 7 at 1.00 against the supplier's tier of 10 (2.00).
        expect(tableDeviation({ origin: "manual", tiers: [{ qty: 7, price: eur(1) }] }, [supplier])).toBe(-50);
    });
});

describe("setProvidedPrice", () => {
    const kept = { ...entry(SUPPLIER, "k1"), _hid: "Item.6b15d6b751566c409ad74500" };
    const contract = { ...entry(CONTRACTS, "c1"), _hid: "Item.6b15d6b751566c409ad74501" };

    it("appends a new entry, without an item id of its own: the core gives it one", () => {
        const result = setProvidedPrice([kept], { ...entry(CONTRACTS, "c9"), _hid: "Item.000000000000000000000009" });
        expect(result.changed).toBe(true);
        expect(result.providedPrices).toEqual([kept, entry(CONTRACTS, "c9")]);
    });

    it("rewrites the entry of the same provider and key in place and keeps its item id", () => {
        const next = entry(SUPPLIER, "k1", { tiers: [{ qty: 10, price: eur(0.9) }], inputHash: "h2" });
        const result = setProvidedPrice([kept, contract], next);
        expect(result.changed).toBe(true);
        expect(result.providedPrices).toEqual([{ ...next, _hid: kept._hid }, contract]);
    });

    it("answers unchanged when the entry is the stored one, a populated customer counting by its hid", () => {
        const stored = { ...contract, customers: ["Content__masterdata__customers.c1"] };
        const same = { ...entry(CONTRACTS, "c1"), customers: [{ _hid: "Content__masterdata__customers.c1", name: "Daimler" }] };
        const result = setProvidedPrice([kept, stored], same);
        expect(result.changed).toBe(false);
        expect(result.providedPrices).toEqual([kept, stored]);
    });

    it("removes an entry, and a removal of a missing one changes nothing", () => {
        expect(setProvidedPrice([kept, contract], { provider: SUPPLIER, key: "k1" }, true)).toEqual({ providedPrices: [contract], changed: true });
        expect(setProvidedPrice([contract], { provider: SUPPLIER, key: "k1" }, true)).toEqual({ providedPrices: [contract], changed: false });
    });

    it("takes a missing list as empty and refuses an entry without provider or key", () => {
        expect(setProvidedPrice(null, entry(SUPPLIER, "k1")).providedPrices).toEqual([entry(SUPPLIER, "k1")]);
        expect(() => setProvidedPrice([], { provider: SUPPLIER })).toThrow("provider and key");
        expect(() => setProvidedPrice([], { key: "k1" })).toThrow("provider and key");
        expect(() => setProvidedPrice([], "nothing")).toThrow("provider and key");
    });
});

describe("the provider states the widgets ask for", () => {
    const ranking: ProviderRanking = { order: [CONTRACTS, SUPPLIER], labels: { [CONTRACTS]: "Contracts", [SUPPLIER]: "Supplier prices" } };

    it("say for each named app whether it is installed, its label and its rank", () => {
        expect(providerStates([SUPPLIER, SHOP, SUPPLIER, 7, ""], ranking)).toEqual({
            known: true,
            providers: [
                { app: SUPPLIER, label: "Supplier prices", installed: true, rank: 1 },
                { app: SHOP, installed: false },
            ],
        });
        expect(providerStates("nothing", ranking)).toEqual({ known: true, providers: [] });
    });

    it("say nothing is known when the core did not list the apps", () => {
        expect(providerStates([SUPPLIER], undefined)).toEqual({ known: false, providers: [{ app: SUPPLIER, installed: true }] });
    });

    it("give the widget back a ranking of the apps it asked for", () => {
        const answer = providerStates([SUPPLIER, CONTRACTS, SHOP], ranking);
        expect(rankingOfStates(answer)).toEqual({ order: [CONTRACTS, SUPPLIER], labels: { [CONTRACTS]: "Contracts", [SUPPLIER]: "Supplier prices" } });
        expect(rankingOfStates(providerStates([SUPPLIER], undefined))).toBeUndefined();
        expect(rankingOfStates(undefined)).toBeUndefined();
    });
});

describe("the provided prices a table is compared with", () => {
    const VARIANT = "Content__masterdata__productVariant.6adf1e32a2b7756bf91aa111";
    const PRODUCT = "Content__masterdata__product.6adf1e311a3e0d29e846c989";
    const calculated = entry(SUPPLIER, "calculation");

    it("are the record's own when its type has the field or the record carries the list", () => {
        expect(keepsProvidedPrices({ priceTable: {}, providedPrices: {} }, undefined)).toBe(true);
        expect(keepsProvidedPrices({ priceTable: {} }, [])).toBe(true);
        expect(keepsProvidedPrices(undefined, [calculated])).toBe(true);
    });

    it("are a customer price's own when it has entries, else those of its article", () => {
        const customerPrice = { variant: {}, customer: {}, priceTable: {}, providedPrices: {} };
        expect(keepsProvidedPrices(customerPrice, [calculated])).toBe(true);
        expect(keepsProvidedPrices(customerPrice, [])).toBe(false);
        expect(keepsProvidedPrices(customerPrice, undefined)).toBe(false);
        // Told by the record's customer when the schema at hand does not name it (a form that places the list).
        expect(keepsProvidedPrices({ providedPrices: {} }, [], { customer: "Content__masterdata__customers.1" })).toBe(false);
        expect(keepsProvidedPrices({ providedPrices: {} }, [calculated], { customer: "Content__masterdata__customers.1" })).toBe(true);
        // An article and a position stay with their own list, also an empty one.
        expect(keepsProvidedPrices({ product: {}, priceTable: {}, providedPrices: {} }, [])).toBe(true);
    });

    it("are not the record's own when its type has no such field and the record carries no list", () => {
        expect(keepsProvidedPrices({ variant: {}, prices: {}, customers: {} }, undefined)).toBe(false);
        expect(keepsProvidedPrices({ variant: {}, prices: {} }, null)).toBe(false);
        expect(keepsProvidedPrices(undefined, undefined)).toBe(false);
    });

    it("are those of the record's variant, else of its product, read from the core", () => {
        expect(comparisonArticle({ variant: VARIANT, product: PRODUCT })).toEqual({ path: `/content/masterdata/productVariant/${VARIANT}` });
        expect(comparisonArticle({ variant: null, product: PRODUCT })).toEqual({ path: `/content/masterdata/product/${PRODUCT}` });
        // A reference that is only its hid, as a string or as an object, is read too.
        expect(comparisonArticle({ product: { _hid: PRODUCT } })).toEqual({ path: `/content/masterdata/product/${PRODUCT}` });
    });

    it("are taken from a populated article without a read, so a list of records asks for no article each", () => {
        expect(comparisonArticle({ variant: { _hid: VARIANT, sku: "A-1", providedPrices: [calculated] }, product: PRODUCT }))
            .toEqual({ path: `/content/masterdata/productVariant/${VARIANT}`, provided: [calculated] });
        // A populated article that carries no list has no provided prices.
        expect(comparisonArticle({ product: { _hid: PRODUCT, title: "Flyer" } })).toEqual({ path: `/content/masterdata/product/${PRODUCT}`, provided: [] });
        expect(comparisonArticle({ product: { _hid: PRODUCT, title: "Flyer", providedPrices: null } })).toEqual({ path: `/content/masterdata/product/${PRODUCT}`, provided: [] });
    });

    it("are none for a record that names no article", () => {
        expect(comparisonArticle({})).toBeUndefined();
        expect(comparisonArticle({ variant: "", product: null })).toBeUndefined();
        expect(comparisonArticle(undefined)).toBeUndefined();
    });
});

describe("tiers that follow a provided price", () => {
    const calculation = entry(SUPPLIER, "calculation", { tiers: [{ qty: 1, price: eur(10) }, { qty: 100, price: eur(8) }] });
    const other = entry(SHOP, "list", { tiers: [{ qty: 1, price: eur(20) }] });
    const forCustomer = entry(CONTRACTS, "contract", { customers: ["Content__masterdata__customers.c1"], tiers: [{ qty: 1, price: eur(5) }] });

    it("prices a linked tier with the provided tier that applies at its quantity and leaves the others as set", () => {
        const table: PriceTable = { tiers: [{ qty: 1, price: eur(12) }, { qty: 50, price: eur(7), linked: true }, { qty: 250, price: eur(7), linked: true }] };
        const resolved = resolveTiers(table, [calculation]);
        expect(resolved.tiers).toEqual([{ qty: 1, price: eur(12) }, { qty: 50, price: eur(10), linked: true }, { qty: 250, price: eur(8), linked: true }]);
        expect(resolved.unresolved).toBe(0);
    });

    it("keeps the price a tier was linked with while its provided price is gone, and says how many", () => {
        const table: PriceTable = { sourceRef: `${SUPPLIER}:calculation`, tiers: [{ qty: 1, price: eur(12), linked: true }, { qty: 5, price: eur(9) }] };
        expect(resolveTiers(table, [])).toEqual({ tiers: table.tiers, unresolved: 1 });
        // An entry without tiers (a calculation that prices nothing) is as good as gone.
        expect(resolveTiers(table, [entry(SUPPLIER, "calculation", { tiers: [] })]).unresolved).toBe(1);
    });

    it("answers a table without linked tiers as it is, and no tiers for none", () => {
        const table: PriceTable = { tiers: [{ qty: 1, price: eur(12) }] };
        expect(resolveTiers(table, [calculation])).toEqual({ tiers: table.tiers, unresolved: 0 });
        expect(resolveTiers({}, [calculation])).toEqual({ tiers: undefined, unresolved: 0 });
        expect(resolveTiers(undefined, [calculation])).toEqual({ tiers: undefined, unresolved: 0 });
    });

    it("follows the entry the table names, else the first it can link to, never one for customers only", () => {
        expect(followedEntry({ sourceRef: `${SHOP}:list` }, [calculation, other])).toBe(other);
        expect(followedEntry({}, [forCustomer, calculation, other])).toBe(calculation);
        expect(followedEntry({ sourceRef: `${CONTRACTS}:contract` }, [forCustomer, calculation])).toBeUndefined();
        // The named entry is gone: no other one stands in.
        expect(followedEntry({ sourceRef: `${SHOP}:list` }, [calculation])).toBeUndefined();
        // An entry of an app that is not installed is not followed.
        expect(followedEntry({}, [calculation], { order: [SHOP] })).toBeUndefined();
    });

    it("shows an article the tiers it sells at: the linked ones with the price they follow", () => {
        const table: PriceTable = { tiers: [{ qty: 1, price: eur(12), linked: true }, { qty: 5, price: eur(9) }] };
        expect(articleTiers(table, [calculation])).toEqual([{ qty: 1, price: eur(10), linked: true }, { qty: 5, price: eur(9) }]);
    });

    it("compares only the tiers that are set by hand: a linked tier never deviates", () => {
        const table: PriceTable = { tiers: [{ qty: 1, price: eur(5), linked: true }, { qty: 100, price: eur(6) }] };
        expect(tableDeviation(table, [calculation])).toBe(-25);
        expect(tableDeviation({ tiers: [{ qty: 1, price: eur(5), linked: true }] }, [calculation])).toBeUndefined();
    });

    it("turns a table linked as a whole into one linked tier by tier, with the entry's tiers", () => {
        const table: PriceTable = { origin: "provided", sourceRef: `${SUPPLIER}:calculation`, tiers: [{ qty: 1, price: eur(9) }], note: "n" };
        expect(perTierLinks(table, [calculation])).toEqual({
            origin: "manual", sourceRef: `${SUPPLIER}:calculation`, note: "n",
            tiers: [{ qty: 1, price: eur(10), linked: true }, { qty: 100, price: eur(8), linked: true }],
        });
        // The entry is gone: the tiers it was linked with stay, still linked, so they follow again when it is back.
        expect(perTierLinks(table, [])).toEqual({ origin: "manual", sourceRef: `${SUPPLIER}:calculation`, note: "n", tiers: [{ qty: 1, price: eur(9), linked: true }] });
        // Any other table is answered as it is.
        const manual: PriceTable = { origin: "manual", tiers: [{ qty: 1, price: eur(9) }] };
        expect(perTierLinks(manual, [calculation])).toBe(manual);
    });
});

describe("linking and unlinking tiers", () => {
    const calculation = entry(SUPPLIER, "calculation", { tiers: [{ qty: 1, price: eur(10) }, { qty: 100, price: eur(8) }] });
    const table: PriceTable = { origin: "manual", note: "n", tiers: [{ qty: 1, price: eur(12) }, { qty: 250, price: eur(7) }] };

    it("links one tier: it takes the price it follows now, and the table names the entry", () => {
        expect(withTierLinks(table, [1], true, calculation)).toEqual({
            origin: "manual", note: "n", sourceRef: `${SUPPLIER}:calculation`,
            tiers: [{ qty: 1, price: eur(12) }, { qty: 250, price: eur(8), linked: true }],
        });
    });

    it("links all tiers at once", () => {
        expect(withTierLinks(table, "all", true, calculation).tiers).toEqual([{ qty: 1, price: eur(10), linked: true }, { qty: 250, price: eur(8), linked: true }]);
    });

    it("unlinks a tier with the price it followed last, so the price does not jump back", () => {
        const linked: PriceTable = { sourceRef: `${SUPPLIER}:calculation`, tiers: [{ qty: 1, price: eur(3), linked: true }, { qty: 250, price: eur(3), linked: true }] };
        expect(withTierLinks(linked, [0], false, calculation).tiers).toEqual([{ qty: 1, price: eur(10) }, { qty: 250, price: eur(3), linked: true }]);
        // Without the entry the tier keeps the price it was linked with.
        expect(withTierLinks(linked, "all", false, undefined).tiers).toEqual([{ qty: 1, price: eur(3) }, { qty: 250, price: eur(3) }]);
    });

    it("links nothing without a provided price to follow", () => {
        expect(withTierLinks(table, "all", true, undefined)).toBe(table);
    });

    it("makes a table priced by the product's table the article's own when a tier is linked", () => {
        expect(withTierLinks({ origin: "product", tiers: [{ qty: 1, price: eur(1) }] }, "all", true, calculation).origin).toBe("manual");
    });

    it("drops the deviation an older version stored", () => {
        expect(withTierLinks({ ...table, deviationPercent: -3 }, [0], true, calculation)).not.toHaveProperty("deviationPercent");
    });
});

describe("provided prices that price nothing", () => {
    it("are the offered entries for every customer without tiers: a calculation that says why it has no price", () => {
        const broken = entry(SUPPLIER, "calculation", { tiers: [], messages: ["width has no value"] });
        const priced = entry(SHOP, "list");
        const forCustomer = entry(CONTRACTS, "contract", { tiers: [], customers: ["Content__masterdata__customers.c1"] });
        expect(pricelessEntries([broken, priced, forCustomer])).toEqual([broken]);
        expect(pricelessEntries([broken], { order: [SHOP] })).toEqual([]);
    });
});

describe("the condition of a provided price", () => {
    const filter = (fields: Record<string, unknown>): string => JSON.stringify({ _hid: "", fields });
    const position = { category: "contract", qty: { amount: 5 }, order: { customer: { name: "Daimler" } } };

    it("matches every position when the entry has none", () => {
        expect(conditionMatches(entry(CONTRACTS, "c1"), position)).toBe(true);
        expect(conditionMatches(entry(CONTRACTS, "c1", { filter: "" }), position)).toBe(true);
        expect(conditionMatches(entry(CONTRACTS, "c1", { filter: filter({}) }), position)).toBe(true);
    });

    it("is the filter of a price rule over the position: fields, deep paths and alternatives", () => {
        expect(conditionMatches(entry(CONTRACTS, "c1", { filter: filter({ category: { $eq: "contract" } }) }), position)).toBe(true);
        expect(conditionMatches(entry(CONTRACTS, "c1", { filter: filter({ category: { $eq: "contract" } }) }), { ...position, category: "standard" })).toBe(false);
        expect(conditionMatches(entry(CONTRACTS, "c1", { filter: filter({ "order.customer.name": { $eq: "Daimler" } }) }), position)).toBe(true);
        const either = filter({ $or: [{ category: { $eq: "contract" } }, { category: { $eq: "call-off" } }] });
        expect(conditionMatches(entry(CONTRACTS, "c1", { filter: either }), { category: "call-off" })).toBe(true);
        expect(conditionMatches(entry(CONTRACTS, "c1", { filter: either }), { category: "standard" })).toBe(false);
        // Parsed already (a populated shape): the same.
        expect(conditionMatches(entry(CONTRACTS, "c1", { filter: { fields: { category: { $eq: "contract" } } } }), position)).toBe(true);
    });

    it("never matches with a condition no position meets, so the price is taken by choice only", () => {
        expect(conditionMatches(entry(CONTRACTS, "c1", { filter: filter({ deleted: true }) }), position)).toBe(false);
    });

    it("does not match when the condition cannot be read: a broken one never lets a price in by itself", () => {
        expect(conditionMatches(entry(CONTRACTS, "c1", { filter: "{not json" }), position)).toBe(false);
    });

    it("keeps a price with a condition out of what a table links to and is compared with", () => {
        const conditional = entry(SUPPLIER, "offer", { filter: filter({ category: { $eq: "contract" } }) });
        const plain = entry(SHOP, "list");
        expect(linkableEntries([conditional, plain])).toEqual([plain]);
        expect(referenceEntry({ tiers: [{ qty: 1, price: eur(1) }] }, [conditional])).toBeUndefined();
    });
});
