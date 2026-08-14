import InMemorySearchAdapter from "./InMemorySearchAdapter.js";
import type { SearchDocument } from "../../system/search/SearchEngine.js";
import type { IFilterFields, IValuesFilter } from "herp-types";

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
