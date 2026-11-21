import InMemorySearchAdapter from "./InMemorySearchAdapter.js";
import type { SearchDocument } from "../../system/search/SearchEngine.js";
import type { IFilterFields, IValuesFilter } from "herp-types";

/**
 * @file Unit tests of the in-memory search engine: structured filters, free text per query word
 * (all values, searchable attributes or search-on paths), relevance score and minimum score,
 * sort, pagination, facets, highlights and federated search.
 */

const docs: SearchDocument[] = [
    { _hid: "Content__order.1", _type: "order", _tenant: "t1", status: "open", total: 100, customer: { name: "Acme GmbH", city: "Berlin" }, tags: ["urgent", "vip"] },
    { _hid: "Content__order.2", _type: "order", _tenant: "t1", status: "closed", total: 250, customer: { name: "Globex", city: "Munich" }, tags: ["vip"] },
    { _hid: "Content__order.3", _type: "order", _tenant: "t2", status: "open", total: 50, customer: { name: "Acme Inc", city: "Berlin" }, tags: [] },
];

const schema = {
    searchableAttributes: ["status", "customer.name"],
    filterableAttributes: ["status", "total", "_tenant", "customer.city"],
    sortableAttributes: ["total"],
};

async function seed(): Promise<InMemorySearchAdapter> {
    const engine = new InMemorySearchAdapter();
    await engine.defineIndex("content__order", schema);
    await engine.upsert("content__order", docs);
    return engine;
}

describe("InMemorySearchAdapter", () => {
    it("returns all documents for an empty query", async () => {
        const engine = await seed();
        const res = await engine.search("content__order", {});
        expect(res.total).toBe(3);
        expect(res.page).toBe(1);
        expect(res.hits.map((h) => h._hid).sort()).toEqual([
            "Content__order.1",
            "Content__order.2",
            "Content__order.3",
        ]);
        expect(res.hits[0]._type).toBe("order");
    });

    it("applies a structured filter via mingo ($eq)", async () => {
        const engine = await seed();
        const res = await engine.search("content__order", { filter: { _hid: "", fields: { status: { $eq: "open" } } } });
        expect(res.total).toBe(2);
        expect(res.hits.map((h) => h._hid).sort()).toEqual(["Content__order.1", "Content__order.3"]);
    });

    it("supports comparison and membership operators", async () => {
        const engine = await seed();
        const gt = await engine.search("content__order", { filter: { _hid: "", fields: { total: { $gt: 80 } } } });
        expect(gt.total).toBe(2);
        const inq = await engine.search("content__order", { filter: { _hid: "", fields: { _tenant: { $in: ["t2"] } } } });
        expect(inq.hits.map((h) => h._hid)).toEqual(["Content__order.3"]);
    });

    it("filters on a nested inlined reference path", async () => {
        const engine = await seed();
        const res = await engine.search("content__order", { filter: { _hid: "", fields: { "customer.city": { $eq: "Berlin" } } } });
        expect(res.total).toBe(2);
    });

    it("matches free-text q across searchable attributes (case-insensitive)", async () => {
        const engine = await seed();
        const res = await engine.search("content__order", { q: "acme" });
        expect(res.total).toBe(2);
        expect(res.hits.map((h) => h._hid).sort()).toEqual(["Content__order.1", "Content__order.3"]);
    });

    it("does not match q against non-searchable attributes", async () => {
        const engine = await seed();
        // "Munich" lives in customer.city, which is not a searchableAttribute.
        const res = await engine.search("content__order", { q: "Munich" });
        expect(res.total).toBe(0);
    });

    it("combines q and structured filter (AND)", async () => {
        const engine = await seed();
        const res = await engine.search("content__order", {
            q: "acme",
            filter: { _hid: "", fields: { status: { $eq: "open" } } },
        });
        expect(res.total).toBe(2);
    });

    it("folds a filter $text operator into the free-text match", async () => {
        const engine = await seed();
        const res = await engine.search("content__order", { filter: { _hid: "", fields: { $text: { $search: "globex" } } as unknown as IFilterFields<IValuesFilter> } });
        expect(res.hits.map((h) => h._hid)).toEqual(["Content__order.2"]);
    });

    it("paginates and reports the full total", async () => {
        const engine = await seed();
        const res = await engine.search("content__order", { sort: [{ field: "total", dir: "asc" }], page: 1, limit: 2 });
        expect(res.total).toBe(3);
        expect(res.hits).toHaveLength(2);
        const page2 = await engine.search("content__order", { sort: [{ field: "total", dir: "asc" }], page: 2, limit: 2 });
        expect(page2.hits).toHaveLength(1);
        expect(page2.page).toBe(2);
    });

    it("sorts ascending and descending", async () => {
        const engine = await seed();
        const asc = await engine.search("content__order", { sort: [{ field: "total", dir: "asc" }] });
        expect(asc.hits.map((h) => h._hid)).toEqual(["Content__order.3", "Content__order.1", "Content__order.2"]);
        const desc = await engine.search("content__order", { sort: [{ field: "total", dir: "desc" }] });
        expect(desc.hits.map((h) => h._hid)).toEqual(["Content__order.2", "Content__order.1", "Content__order.3"]);
    });

    it("computes facet counts including array values", async () => {
        const engine = await seed();
        const res = await engine.search("content__order", { facets: ["status", "tags"] });
        expect(res.facets).toEqual({
            status: { open: 2, closed: 1 },
            tags: { urgent: 1, vip: 2 },
        });
    });

    it("returns highlighted snippets for requested fields", async () => {
        const engine = await seed();
        const res = await engine.search("content__order", { q: "acme", highlight: ["customer.name"] });
        const hit = res.hits.find((h) => h._hid === "Content__order.1");
        expect(hit?._highlight?.["customer.name"]).toBe("<em>Acme</em> GmbH");
    });

    it("upserts (replaces) and deletes documents", async () => {
        const engine = await seed();
        await engine.upsert("content__order", [{ _hid: "Content__order.1", _type: "order", status: "closed", total: 100, customer: { name: "Acme GmbH" } }]);
        const afterUpsert = await engine.search("content__order", { filter: { _hid: "", fields: { status: { $eq: "open" } } } });
        expect(afterUpsert.total).toBe(1);

        await engine.delete("content__order", ["Content__order.2"]);
        const afterDelete = await engine.search("content__order", {});
        expect(afterDelete.total).toBe(2);
    });

    it("searches across multiple indexes", async () => {
        const engine = await seed();
        await engine.defineIndex("content__customer", { searchableAttributes: ["name"] });
        await engine.upsert("content__customer", [{ _hid: "Content__customer.9", _type: "customer", name: "Acme GmbH" }]);
        const res = await engine.search(["content__order", "content__customer"], { q: "acme" });
        expect(res.total).toBe(3);
        expect(res.hits.some((h) => h._type === "customer")).toBe(true);
    });

    it("federates multiple indexes with per-target filters", async () => {
        const engine = await seed();
        await engine.defineIndex("content__customer", { searchableAttributes: ["name"] });
        await engine.upsert("content__customer", [{ _hid: "Content__customer.9", _type: "customer", name: "Acme GmbH" }]);
        const res = await engine.multiSearch(
            [
                { index: "content__order", filter: { _hid: "", fields: { status: { $eq: "open" } } } },
                { index: "content__customer" },
            ],
            { q: "" },
        );
        // 2 open orders + 1 customer = 3, each target's filter applied independently.
        expect(res.total).toBe(3);
        expect(res.hits.map((h) => h._hid).sort()).toEqual([
            "Content__customer.9", "Content__order.1", "Content__order.3",
        ]);
    });

    describe("free text per word", () => {
        /** The same documents in an index with the default searchable attributes (`*`). */
        async function seedAll(): Promise<InMemorySearchAdapter> {
            const engine = new InMemorySearchAdapter();
            await engine.defineIndex("content__all", { searchableAttributes: ["*"] });
            await engine.upsert("content__all", docs);
            return engine;
        }

        it("matches every value of the document with the default searchable attributes (*)", async () => {
            const engine = await seedAll();
            // customer.city is nested — "*" covers it.
            expect((await engine.search("content__all", { q: "munich" })).hits.map((h) => h._hid)).toEqual(["Content__order.2"]);
            // Array values count too.
            expect((await engine.search("content__all", { q: "urgent" })).hits.map((h) => h._hid)).toEqual(["Content__order.1"]);
        });

        it("leaves the meta attributes out of the default match", async () => {
            const engine = await seedAll();
            expect((await engine.search("content__all", { q: "t2" })).total).toBe(0);
        });

        it("matches a document when at least one word matches, by default", async () => {
            const engine = await seed();
            const res = await engine.search("content__order", { q: "globex nowhere" });
            expect(res.hits.map((h) => h._hid)).toEqual(["Content__order.2"]);
            const both = await engine.search("content__order", { q: "acme globex" });
            expect(both.total).toBe(3);
        });

        it("ranks a document matching more of the words first, without a sort or scores", async () => {
            const engine = await seed();
            // Stored first, Acme GmbH matches one word; Acme Inc matches both.
            const res = await engine.search("content__order", { q: "acme inc" });
            expect(res.hits.map((h) => h._hid)).toEqual(["Content__order.3", "Content__order.1"]);
            expect(res.hits[0]._score).toBeUndefined();
        });

        it("requires every word with matchAllWords", async () => {
            const engine = await seed();
            const res = await engine.search("content__order", { q: "acme gmbh", matchAllWords: true });
            expect(res.hits.map((h) => h._hid)).toEqual(["Content__order.1"]);
            expect((await engine.search("content__order", { q: "acme globex", matchAllWords: true })).total).toBe(0);
        });

        it("matches the words across the searched paths", async () => {
            const engine = await seed();
            // "open" lives in status, "acme" in customer.name.
            const res = await engine.search("content__order", { q: "open acme", matchAllWords: true });
            expect(res.hits.map((h) => h._hid).sort()).toEqual(["Content__order.1", "Content__order.3"]);
        });

        it("restricts the free text to the searchOn paths", async () => {
            const engine = await seed();
            // customer.city is no searchable attribute, but searchOn names it.
            expect((await engine.search("content__order", { q: "berlin", searchOn: ["customer.city"] })).total).toBe(2);
            // customer.name is searchable, but searchOn leaves it out.
            expect((await engine.search("content__order", { q: "acme", searchOn: ["status"] })).total).toBe(0);
            expect((await engine.search("content__order", { q: "acme", searchOn: [] })).total).toBe(0);
        });

        it("recurses into an object value of a searchOn path", async () => {
            const engine = await seed();
            const res = await engine.search("content__order", { q: "munich", searchOn: ["customer"] });
            expect(res.hits.map((h) => h._hid)).toEqual(["Content__order.2"]);
        });

        it("returns the share of matched words as the score, best first", async () => {
            const engine = await seed();
            const res = await engine.search("content__order", { q: "acme gmbh", withScore: true });
            expect(res.hits.map((h) => [h._hid, h._score])).toEqual([["Content__order.1", 1], ["Content__order.3", 0.5]]);
        });

        it("leaves the score out unless asked for", async () => {
            const engine = await seed();
            const res = await engine.search("content__order", { q: "acme gmbh" });
            expect(res.hits.every((h) => !("_score" in h))).toBe(true);
        });

        it("drops hits below minScore", async () => {
            const engine = await seed();
            const res = await engine.search("content__order", { q: "acme gmbh", minScore: 0.6 });
            expect(res.hits.map((h) => h._hid)).toEqual(["Content__order.1"]);
            expect(res.total).toBe(1);
        });

        it("scores every document 1 without a query", async () => {
            const engine = await seed();
            const res = await engine.search("content__order", { withScore: true, minScore: 0.5, sort: [{ field: "total", dir: "asc" }] });
            expect(res.hits.map((h) => [h._hid, h._score])).toEqual([["Content__order.3", 1], ["Content__order.1", 1], ["Content__order.2", 1]]);
        });

        it("keeps the explicit sort among hits of the same score", async () => {
            const engine = await seed();
            const res = await engine.search("content__order", { q: "acme vip", searchOn: ["customer.name", "tags"], withScore: true, sort: [{ field: "total", dir: "desc" }] });
            // order 1: acme + vip; order 2: vip; order 3: acme — the two halves by total, descending.
            expect(res.hits.map((h) => [h._hid, h._score])).toEqual([
                ["Content__order.1", 1], ["Content__order.2", 0.5], ["Content__order.3", 0.5],
            ]);
        });

        it("federates with each target's own searchOn and orders by score", async () => {
            const engine = await seed();
            await engine.defineIndex("content__customer", { searchableAttributes: ["name"] });
            await engine.upsert("content__customer", [{ _hid: "Content__customer.9", _type: "customer", name: "Acme GmbH", number: "A-2644001" }]);
            const res = await engine.multiSearch(
                [{ index: "content__order", searchOn: ["customer.name"] }, { index: "content__customer", searchOn: ["number"] }],
                { q: "a-2644001 acme", withScore: true },
            );
            // The customer is searched on its number only, the orders on the customer's name.
            expect(res.hits.map((h) => [h._hid, h._score])).toEqual([
                ["Content__order.1", 0.5], ["Content__order.3", 0.5], ["Content__customer.9", 0.5],
            ]);
            const scored = await engine.multiSearch(
                [{ index: "content__order", searchOn: ["customer.name"] }, { index: "content__customer" }],
                { q: "acme gmbh", withScore: true },
            );
            expect(scored.hits.map((h) => [h._hid, h._score])).toEqual([
                ["Content__order.1", 1], ["Content__customer.9", 1], ["Content__order.3", 0.5],
            ]);
        });
    });

    it("drops an index and rejects queries against unknown indexes", async () => {
        const engine = await seed();
        await engine.dropIndex("content__order");
        await expect(engine.search("content__order", {})).rejects.toThrow(/not defined/);
    });

    it("lists all stored ids and returns [] for an unknown index", async () => {
        const engine = await seed();
        expect((await engine.listIds("content__order")).sort()).toEqual([
            "Content__order.1", "Content__order.2", "Content__order.3",
        ]);
        expect(await engine.listIds("content__unknown")).toEqual([]);
    });

    it("listIds reflects deletes — the primitive drift repair reconciles against", async () => {
        const engine = await seed();
        await engine.delete("content__order", ["Content__order.2"]);
        expect((await engine.listIds("content__order")).sort()).toEqual([
            "Content__order.1", "Content__order.3",
        ]);
    });
});
