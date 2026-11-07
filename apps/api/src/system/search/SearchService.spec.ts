import { jest } from "@jest/globals";
import SearchService from "./SearchService.js";
import IndexerService from "./IndexerService.js";
import { setSearchEngine } from "./SearchEngineFactory.js";
import { indexNameFor } from "./searchDocument.js";
import { UnsupportedSearchFilterError } from "../../adapters/search/MeilisearchAdapter.js";
import type { SearchEngine, SearchQuery, SearchResult, SearchTarget } from "./SearchEngine.js";
import type { IFilter, ISchemaSearchConfig } from "herp-types";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";
import EntityService from "../entities/EntityService.js";

/**
 * @file Unit tests of SearchService against a fake engine: single, federated and per-type
 * searches, merging, failure handling, and the forwarding of the free-text options with the
 * compact twins of a type's exact paths added to its search-on paths.
 */

class FakeEngine implements SearchEngine {
    public readonly calls: Array<{ name: string | string[]; query: SearchQuery }> = [];
    constructor(private readonly responses: Record<string, SearchResult | Error>) {}
    async defineIndex(): Promise<void> {}
    async dropIndex(): Promise<void> {}
    async upsert(): Promise<void> {}
    async delete(): Promise<void> {}
    async listIds(): Promise<string[]> { return []; }
    async health(): Promise<boolean> { return true; }
    async search(name: string | string[], query: SearchQuery): Promise<SearchResult> {
        this.calls.push({ name, query });
        const r = this.responses[name as string];
        if (r instanceof Error) {
            throw r;
        }
        return r ?? { hits: [], total: 0, page: query.page ?? 1 };
    }
    async multiSearch(targets: SearchTarget[], query: SearchQuery): Promise<SearchResult> {
        // Federated: all-or-nothing — throw if any target errors.
        const results: SearchResult[] = [];
        for (const t of targets) {
            const r = this.responses[t.index];
            if (r instanceof Error) {
                throw r;
            }
            results.push(r ?? { hits: [], total: 0, page: query.page ?? 1 });
        }
        const facets: Record<string, Record<string, number>> = {};
        for (const r of results) {
            for (const [field, counts] of Object.entries(r.facets ?? {})) {
                facets[field] = facets[field] ?? {};
                for (const [v, c] of Object.entries(counts)) {
                    facets[field][v] = (facets[field][v] ?? 0) + c;
                }
            }
        }
        const merged: SearchResult = {
            hits: results.flatMap((r) => r.hits),
            total: results.reduce((s, r) => s + r.total, 0),
            page: query.page ?? 1,
        };
        if (Object.keys(facets).length > 0) {
            merged.facets = facets;
        }
        return merged;
    }
}

afterEach(() => {
    setSearchEngine(undefined);
    jest.restoreAllMocks();
});

const hit = (h: string, t: string) => ({ _hid: h, _type: t });

/** Pretend the indexer knows the index of every given `bundle__entity` (default: all). */
function indexesKnown(...known: string[]): void {
    jest.spyOn(IndexerService.getInstance(), "ensureIndexFor").mockImplementation(
        async (bundle: string, entity: string) => known.length === 0 || known.includes(`${bundle}__${entity}`),
    );
}

describe("SearchService", () => {
    it("passes a single type through with its filter", async () => {
        const engine = new FakeEngine({
            [indexNameFor("crm", "customer")]: { hits: [hit("Content__crm__customer.1", "crm__customer")], total: 1, page: 1 },
        });
        setSearchEngine(engine);
        const res = await SearchService.getInstance().search(
            [{ bundle: "crm", entity: "customer", filter: { fields: { status: { $eq: "active" } } } as unknown as IFilter }],
            { q: "acme", page: 1, limit: 10 },
        );
        expect(res.total).toBe(1);
        expect(engine.calls[0].name).toBe("content__crm__customer");
        expect(engine.calls[0].query.filter).toEqual({ fields: { status: { $eq: "active" } } });
        expect(engine.calls[0].query.q).toBe("acme");
    });

    it("merges hits, totals and facets across types", async () => {
        indexesKnown();
        const engine = new FakeEngine({
            [indexNameFor("crm", "customer")]: { hits: [hit("Content__crm__customer.1", "crm__customer")], total: 3, page: 1, facets: { city: { Berlin: 2 } } },
            [indexNameFor("sales", "order")]: { hits: [hit("Content__sales__order.7", "sales__order")], total: 5, page: 1, facets: { city: { Berlin: 1, Munich: 4 } } },
        });
        setSearchEngine(engine);
        const res = await SearchService.getInstance().search(
            [{ bundle: "crm", entity: "customer" }, { bundle: "sales", entity: "order" }],
            {},
        );
        expect(res.hits.map((h) => h._hid)).toEqual(["Content__crm__customer.1", "Content__sales__order.7"]);
        expect(res.total).toBe(8);
        expect(res.facets).toEqual({ city: { Berlin: 3, Munich: 4 } });
    });

    it("keeps the search alive when one type errors (non-filter error)", async () => {
        indexesKnown();
        const engine = new FakeEngine({
            [indexNameFor("crm", "customer")]: { hits: [hit("Content__crm__customer.1", "crm__customer")], total: 1, page: 1 },
            [indexNameFor("sales", "order")]: new Error("index not found"),
        });
        setSearchEngine(engine);
        const res = await SearchService.getInstance().search(
            [{ bundle: "crm", entity: "customer" }, { bundle: "sales", entity: "order" }],
            {},
        );
        expect(res.total).toBe(1);
        expect(res.hits).toHaveLength(1);
    });

    it("puts the cause of a failing type in the system log, once per type and message", async () => {
        const log = jest.spyOn(SystemLogMessageService.getInstance(), "log");
        const engine = new FakeEngine({
            [indexNameFor("crm", "notes")]: new Error("Attribute `state` is not filterable"),
        });
        setSearchEngine(engine);
        const filter: IFilter = { _hid: "", fields: { state: { $eq: "open" } } };
        const query = [{ bundle: "crm", entity: "notes", filter }];

        expect((await SearchService.getInstance().search(query, {})).hits).toEqual([]);
        expect((await SearchService.getInstance().search(query, {})).hits).toEqual([]);

        const warnings = log.mock.calls.filter(([entry]) => entry.message.includes("crm/notes"));
        expect(warnings).toHaveLength(1);
        expect(warnings[0][0]).toEqual(expect.objectContaining({ variant: "warning", category: "administration" }));
        expect(warnings[0][0].message).toContain("Attribute `state` is not filterable");
    });

    it("leaves a type without an index out of the federated search", async () => {
        indexesKnown("crm__customer", "sales__order");
        const engine = new FakeEngine({
            [indexNameFor("crm", "customer")]: { hits: [hit("Content__crm__customer.1", "crm__customer")], total: 1, page: 1 },
            [indexNameFor("sales", "order")]: { hits: [hit("Content__sales__order.7", "sales__order")], total: 1, page: 1 },
            // Would fail the whole federated request if it were queried.
            [indexNameFor("masterdata", "machine")]: new Error("Index content__masterdata__machine not found"),
        });
        const multiSearch = jest.spyOn(engine, "multiSearch");
        setSearchEngine(engine);
        const res = await SearchService.getInstance().search(
            [{ bundle: "crm", entity: "customer" }, { bundle: "masterdata", entity: "machine" }, { bundle: "sales", entity: "order" }],
            {},
        );
        expect(res.hits.map((h) => h._hid)).toEqual(["Content__crm__customer.1", "Content__sales__order.7"]);
        expect(multiSearch).toHaveBeenCalledTimes(1);
        expect(multiSearch.mock.calls[0][0].map((t) => t.index)).toEqual([indexNameFor("crm", "customer"), indexNameFor("sales", "order")]);
        // No per-type fallback needed — the missing index never reached the engine.
        expect(engine.calls).toHaveLength(0);
    });

    it("searches the one remaining type directly when the others have no index", async () => {
        indexesKnown("crm__customer");
        const engine = new FakeEngine({
            [indexNameFor("crm", "customer")]: { hits: [hit("Content__crm__customer.1", "crm__customer")], total: 1, page: 1 },
        });
        setSearchEngine(engine);
        const res = await SearchService.getInstance().search(
            [{ bundle: "crm", entity: "customer" }, { bundle: "masterdata", entity: "machine" }],
            { q: "acme" },
        );
        expect(res.total).toBe(1);
        expect(engine.calls.map((c) => c.name)).toEqual([indexNameFor("crm", "customer")]);
    });

    it("returns empty when no searched type has an index", async () => {
        indexesKnown("nothing__here");
        const engine = new FakeEngine({});
        setSearchEngine(engine);
        const res = await SearchService.getInstance().search(
            [{ bundle: "crm", entity: "customer" }, { bundle: "masterdata", entity: "machine" }],
            { page: 3 },
        );
        expect(res).toEqual({ hits: [], total: 0, page: 3 });
        expect(engine.calls).toHaveLength(0);
    });

    it("propagates an unsupported-filter error", async () => {
        const engine = new FakeEngine({
            [indexNameFor("crm", "customer")]: new UnsupportedSearchFilterError("$regex not supported"),
        });
        setSearchEngine(engine);
        await expect(
            SearchService.getInstance().search([{ bundle: "crm", entity: "customer" }], {}),
        ).rejects.toThrow(UnsupportedSearchFilterError);
    });

    describe("per-type mode", () => {
        const customers = (n: number) => Array.from({ length: n }, (_, i) => hit(`Content__crm__customer.${i + 1}`, "crm__customer"));
        const orders = (n: number) => Array.from({ length: n }, (_, i) => hit(`Content__sales__order.${i + 1}`, "sales__order"));

        it("queries every type with the per-type limit instead of the federated search", async () => {
            indexesKnown();
            const engine = new FakeEngine({
                [indexNameFor("crm", "customer")]: { hits: customers(3), total: 3, page: 1 },
                [indexNameFor("sales", "order")]: { hits: orders(2), total: 85, page: 1 },
            });
            const multiSearch = jest.spyOn(engine, "multiSearch");
            setSearchEngine(engine);
            const res = await SearchService.getInstance().search(
                [{ bundle: "crm", entity: "customer" }, { bundle: "sales", entity: "order" }],
                { q: "acme", perType: 2, limit: 50 },
            );
            expect(multiSearch).not.toHaveBeenCalled();
            expect(engine.calls.map((c) => c.query.limit)).toEqual([2, 2]);
            expect(engine.calls.every((c) => c.query.q === "acme")).toBe(true);
            // Interleaved: best of each type first, per-type order kept.
            expect(res.hits.map((h) => h._hid)).toEqual([
                "Content__crm__customer.1", "Content__sales__order.1",
                "Content__crm__customer.2", "Content__sales__order.2",
                "Content__crm__customer.3",
            ]);
            expect(res.total).toBe(88);
            expect(res.totals).toEqual({ crm__customer: 3, sales__order: 85 });
        });

        it("caps the interleaved list at the common limit", async () => {
            indexesKnown();
            const engine = new FakeEngine({
                [indexNameFor("crm", "customer")]: { hits: customers(4), total: 4, page: 1 },
                [indexNameFor("sales", "order")]: { hits: orders(4), total: 4, page: 1 },
            });
            setSearchEngine(engine);
            const res = await SearchService.getInstance().search(
                [{ bundle: "crm", entity: "customer" }, { bundle: "sales", entity: "order" }],
                { perType: 4, limit: 3 },
            );
            expect(res.hits.map((h) => h._hid)).toEqual(["Content__crm__customer.1", "Content__sales__order.1", "Content__crm__customer.2"]);
            expect(res.total).toBe(8);
        });

        it("reports 0 for a failing type and a type without an index, keeping the others", async () => {
            indexesKnown("crm__customer", "sales__order");
            const engine = new FakeEngine({
                [indexNameFor("crm", "customer")]: { hits: customers(1), total: 1, page: 1 },
                [indexNameFor("sales", "order")]: new Error("engine hiccup"),
            });
            setSearchEngine(engine);
            const res = await SearchService.getInstance().search(
                [{ bundle: "crm", entity: "customer" }, { bundle: "sales", entity: "order" }, { bundle: "masterdata", entity: "machine" }],
                { perType: 5 },
            );
            expect(res.hits.map((h) => h._hid)).toEqual(["Content__crm__customer.1"]);
            expect(res.total).toBe(1);
            expect(res.totals).toEqual({ crm__customer: 1, sales__order: 0, masterdata__machine: 0 });
            expect(engine.calls.map((c) => c.name)).toEqual([indexNameFor("crm", "customer"), indexNameFor("sales", "order")]);
        });

        it("adds the total of a single type under its key", async () => {
            const engine = new FakeEngine({
                [indexNameFor("crm", "customer")]: { hits: customers(2), total: 2, page: 1 },
            });
            setSearchEngine(engine);
            const res = await SearchService.getInstance().search([{ bundle: "crm", entity: "customer" }], { perType: 8, limit: 50 });
            expect(res.totals).toEqual({ crm__customer: 2 });
            // A single type keeps its exact pagination — the cap, not the per-type size.
            expect(engine.calls[0].query.limit).toBe(50);
        });

        it("propagates an unsupported-filter error in per-type mode", async () => {
            indexesKnown();
            const engine = new FakeEngine({
                [indexNameFor("crm", "customer")]: new UnsupportedSearchFilterError("$regex not supported"),
                [indexNameFor("sales", "order")]: { hits: [], total: 0, page: 1 },
            });
            setSearchEngine(engine);
            await expect(
                SearchService.getInstance().search([{ bundle: "crm", entity: "customer" }, { bundle: "sales", entity: "order" }], { perType: 3 }),
            ).rejects.toThrow(UnsupportedSearchFilterError);
        });
    });

    describe("free-text options", () => {
        /** Give each `bundle__entity` the search config of its entity definition (none for others). */
        function searchConfigs(configs: Record<string, ISchemaSearchConfig>): void {
            const getEntityByName = (bundle: string, name: string): ReturnType<EntityService["getEntityByName"]> => {
                const search = configs[`${bundle}__${name}`];
                return search ? ({ values: { search } } as unknown as ReturnType<EntityService["getEntityByName"]>) : undefined;
            };
            jest.spyOn(EntityService, "getInstance").mockReturnValue({ getEntityByName } as unknown as EntityService);
        }

        const options = { q: "A2644001", searchOn: ["number", "name"], matchAllWords: true, minScore: 0.4, withScore: true };

        beforeEach(() => {
            searchConfigs({
                sales__order: { enabled: true, fields: [{ path: "number", as: "exact" }, { path: "legacy", as: "exact", indexed: false }] },
                crm__customer: { enabled: true, fields: [{ path: "name", searchable: true }] },
            });
        });

        it("forwards the options to a single type and adds the compact twin of an exact path", async () => {
            const engine = new FakeEngine({});
            setSearchEngine(engine);
            await SearchService.getInstance().search([{ bundle: "sales", entity: "order" }], options);
            expect(engine.calls[0].query).toEqual(expect.objectContaining({
                q: "A2644001",
                searchOn: ["number", "number__compact", "name"],
                matchAllWords: true,
                minScore: 0.4,
                withScore: true,
            }));
        });

        it("leaves searchOn out when the caller gave none", async () => {
            const engine = new FakeEngine({});
            setSearchEngine(engine);
            await SearchService.getInstance().search([{ bundle: "sales", entity: "order" }], { q: "acme" });
            expect(engine.calls[0].query.searchOn).toBeUndefined();
        });

        it("does not add a twin for an exact path that is not indexed", async () => {
            const engine = new FakeEngine({});
            setSearchEngine(engine);
            await SearchService.getInstance().search([{ bundle: "sales", entity: "order" }], { q: "x", searchOn: ["legacy"] });
            expect(engine.calls[0].query.searchOn).toEqual(["legacy"]);
        });

        it("puts each type's own searchOn on its federated target and forwards the rest", async () => {
            indexesKnown();
            const engine = new FakeEngine({
                [indexNameFor("sales", "order")]: { hits: [{ ...hit("Content__sales__order.1", "sales__order"), _score: 0.9 }], total: 1, page: 1 },
                [indexNameFor("crm", "customer")]: { hits: [{ ...hit("Content__crm__customer.1", "crm__customer"), _score: 0.5 }], total: 1, page: 1 },
            });
            const multiSearch = jest.spyOn(engine, "multiSearch");
            setSearchEngine(engine);
            const res = await SearchService.getInstance().search(
                [{ bundle: "sales", entity: "order" }, { bundle: "crm", entity: "customer" }],
                options,
            );
            const [targets, query] = multiSearch.mock.calls[0];
            expect(targets.map((target) => [target.index, target.searchOn])).toEqual([
                [indexNameFor("sales", "order"), ["number", "number__compact", "name"]],
                [indexNameFor("crm", "customer"), ["number", "name"]],
            ]);
            expect(query).toEqual(expect.objectContaining({ q: "A2644001", searchOn: ["number", "name"], matchAllWords: true, minScore: 0.4, withScore: true }));
            expect(res.hits.map((h) => h._score)).toEqual([0.9, 0.5]);
        });

        it("gives the federated targets no searchOn when the caller gave none", async () => {
            indexesKnown();
            const engine = new FakeEngine({});
            const multiSearch = jest.spyOn(engine, "multiSearch");
            setSearchEngine(engine);
            await SearchService.getInstance().search([{ bundle: "sales", entity: "order" }, { bundle: "crm", entity: "customer" }], { q: "acme" });
            expect(multiSearch.mock.calls[0][0].every((target) => !("searchOn" in target))).toBe(true);
        });

        it("forwards the options to every per-type query and keeps the scores when interleaving", async () => {
            indexesKnown();
            const engine = new FakeEngine({
                [indexNameFor("sales", "order")]: { hits: [{ ...hit("Content__sales__order.1", "sales__order"), _score: 1 }], total: 1, page: 1 },
                [indexNameFor("crm", "customer")]: { hits: [{ ...hit("Content__crm__customer.1", "crm__customer"), _score: 0.5 }], total: 1, page: 1 },
            });
            setSearchEngine(engine);
            const res = await SearchService.getInstance().search(
                [{ bundle: "sales", entity: "order" }, { bundle: "crm", entity: "customer" }],
                { ...options, perType: 3 },
            );
            expect(engine.calls.map((c) => c.query.searchOn)).toEqual([["number", "number__compact", "name"], ["number", "name"]]);
            expect(engine.calls.every((c) => c.query.matchAllWords === true && c.query.minScore === 0.4 && c.query.withScore === true)).toBe(true);
            expect(res.hits.map((h) => [h._hid, h._score])).toEqual([["Content__sales__order.1", 1], ["Content__crm__customer.1", 0.5]]);
        });

        it("forwards the options to the per-type fallback of a failed federated search", async () => {
            indexesKnown();
            const engine = new FakeEngine({
                [indexNameFor("sales", "order")]: { hits: [{ ...hit("Content__sales__order.1", "sales__order"), _score: 0.7 }], total: 1, page: 1 },
            });
            jest.spyOn(engine, "multiSearch").mockRejectedValue(new Error("engine hiccup"));
            setSearchEngine(engine);
            const res = await SearchService.getInstance().search(
                [{ bundle: "sales", entity: "order" }, { bundle: "crm", entity: "customer" }],
                options,
            );
            expect(engine.calls.map((c) => c.query.searchOn)).toEqual([["number", "number__compact", "name"], ["number", "name"]]);
            expect(engine.calls.every((c) => c.query.matchAllWords === true && c.query.minScore === 0.4 && c.query.withScore === true)).toBe(true);
            expect(res.hits).toEqual([{ ...hit("Content__sales__order.1", "sales__order"), _score: 0.7 }]);
        });
    });

    it("returns empty for no types", async () => {
        setSearchEngine(new FakeEngine({}));
        const res = await SearchService.getInstance().search([], { page: 2 });
        expect(res).toEqual({ hits: [], total: 0, page: 2 });
    });
});
