import { jest } from "@jest/globals";
import { Meilisearch } from "meilisearch";
import type { SearchParams } from "meilisearch";
import MeilisearchAdapter, { buildMeiliFilter, UnsupportedSearchFilterError } from "./MeilisearchAdapter.js";
import type { IFilter } from "herp-types";

/**
 * @file Unit tests of the Meilisearch adapter: the IFilter translation, and — against a mocked
 * client — the wait time of creating an index and the mapping of the free-text options onto the search parameters of a single, a
 * multi-index and a federated search, and of the ranking score onto each hit's `_score`.
 */

const f = (fields: Record<string, unknown>): IFilter => ({ fields } as unknown as IFilter);

describe("buildMeiliFilter", () => {
    it("returns undefined for empty / absent filters", () => {
        expect(buildMeiliFilter(undefined)).toBeUndefined();
        expect(buildMeiliFilter(f({}))).toBeUndefined();
    });

    it("translates equality with proper value formatting", () => {
        expect(buildMeiliFilter(f({ status: { $eq: "open" } }))).toBe('status = "open"');
        expect(buildMeiliFilter(f({ total: { $eq: 100 } }))).toBe("total = 100");
        expect(buildMeiliFilter(f({ active: { $eq: true } }))).toBe("active = true");
        expect(buildMeiliFilter(f({ archivedAt: { $eq: null } }))).toBe("archivedAt IS NULL");
    });

    it("translates inequality including null", () => {
        expect(buildMeiliFilter(f({ status: { $ne: "open" } }))).toBe('status != "open"');
        expect(buildMeiliFilter(f({ archivedAt: { $ne: null } }))).toBe("archivedAt IS NOT NULL");
    });

    it("translates membership and comparisons", () => {
        expect(buildMeiliFilter(f({ _tenant: { $in: ["t1", "t2"] } }))).toBe('_tenant IN ["t1", "t2"]');
        expect(buildMeiliFilter(f({ total: { $gt: 80 } }))).toBe("total > 80");
        expect(buildMeiliFilter(f({ total: { $gte: 80 } }))).toBe("total >= 80");
        expect(buildMeiliFilter(f({ total: { $lt: 80 } }))).toBe("total < 80");
        expect(buildMeiliFilter(f({ total: { $lte: 80 } }))).toBe("total <= 80");
    });

    it("translates existence", () => {
        expect(buildMeiliFilter(f({ note: { $exists: true } }))).toBe("note EXISTS");
        expect(buildMeiliFilter(f({ note: { $exists: false } }))).toBe("note NOT EXISTS");
    });

    it("ANDs multiple operators on one field and multiple fields", () => {
        expect(buildMeiliFilter(f({ total: { $gte: 10, $lte: 100 } }))).toBe("(total >= 10 AND total <= 100)");
        expect(buildMeiliFilter(f({ status: { $eq: "open" }, total: { $gt: 50 } }))).toBe('status = "open" AND total > 50');
    });

    it("supports nested field paths from inlined references", () => {
        expect(buildMeiliFilter(f({ "customer.city": { $eq: "Berlin" } }))).toBe('customer.city = "Berlin"');
    });

    it("translates $and / $or / $nor", () => {
        expect(buildMeiliFilter(f({ $or: [{ status: { $eq: "open" } }, { status: { $eq: "pending" } }] })))
            .toBe('(status = "open" OR status = "pending")');
        expect(buildMeiliFilter(f({ $and: [{ total: { $gt: 10 } }, { total: { $lt: 100 } }] })))
            .toBe("(total > 10 AND total < 100)");
        expect(buildMeiliFilter(f({ $nor: [{ status: { $eq: "closed" } }] })))
            .toBe('NOT (status = "closed")');
    });

    it("translates $not", () => {
        expect(buildMeiliFilter(f({ status: { $not: { $eq: "closed" } } }))).toBe('NOT (status = "closed")');
    });

    it("treats a bare value as equality", () => {
        expect(buildMeiliFilter(f({ status: "open" }))).toBe('status = "open"');
    });

    it("ignores $text (handled as free-text upstream)", () => {
        expect(buildMeiliFilter(f({ $text: { $search: "acme" }, status: { $eq: "open" } })))
            .toBe('status = "open"');
        expect(buildMeiliFilter(f({ $text: { $search: "acme" } }))).toBeUndefined();
    });

    it("throws a typed error for $regex", () => {
        expect(() => buildMeiliFilter(f({ name: { $regex: "^a" } }))).toThrow(UnsupportedSearchFilterError);
    });

    it("throws a typed error for unknown operators", () => {
        expect(() => buildMeiliFilter(f({ total: { $mod: 3 } }))).toThrow(UnsupportedSearchFilterError);
    });

    it("throws for unsupported value types", () => {
        expect(() => buildMeiliFilter(f({ tags: { $eq: { nested: 1 } } }))).toThrow(UnsupportedSearchFilterError);
    });
});

type MultiSearchResponse = Awaited<ReturnType<Meilisearch["multiSearch"]>>;
type IndexClient = ReturnType<Meilisearch["index"]>;
type CreateIndexTask = ReturnType<Meilisearch["createIndex"]>;
type MultiSearchQueries = Parameters<Meilisearch["multiSearch"]>[0]["queries"];

describe("MeilisearchAdapter defineIndex", () => {
    afterEach(() => jest.restoreAllMocks());

    // The SDK builds the task client of createIndex without the client's defaultWaitOptions, so
    // a bare waitTask() gives up after 5 s. On a busy instance (a repair that just deleted many
    // entries) creating an index that already exists waits longer than that in the queue.
    it("waits for creating the index as long as for every other task", async () => {
        const waitTask = jest.fn(async () => ({}));
        jest.spyOn(Meilisearch.prototype, "createIndex").mockReturnValue({ waitTask } as unknown as CreateIndexTask);
        const updateSettings = jest.fn(() => ({ waitTask: async () => ({}) }));
        jest.spyOn(Meilisearch.prototype, "index").mockReturnValue({ updateSettings } as unknown as IndexClient);

        await new MeilisearchAdapter({ host: "http://meilisearch.invalid:7700" }).defineIndex("content__a__b", {});

        expect(waitTask).toHaveBeenCalledWith({ timeout: 10 * 60 * 1000, interval: 250 });
    });
});

describe("MeilisearchAdapter free-text options", () => {
    const adapter = (): MeilisearchAdapter => new MeilisearchAdapter({ host: "http://meilisearch.invalid:7700" });

    /** Mock `index(name).search(q, params)`; returns the recorded params. */
    function mockIndexSearch(hits: Array<Record<string, unknown>>): Array<SearchParams | undefined> {
        const calls: Array<SearchParams | undefined> = [];
        const search = async (_q?: string | null, params?: SearchParams) => {
            calls.push(params);
            return { hits, totalHits: hits.length };
        };
        jest.spyOn(Meilisearch.prototype, "index").mockReturnValue({ search } as unknown as IndexClient);
        return calls;
    }

    /** Mock the (federated) `multiSearch`; returns the recorded per-query objects. */
    function mockMultiSearch(hits: Array<Record<string, unknown>>): MultiSearchQueries[] {
        const calls: MultiSearchQueries[] = [];
        jest.spyOn(Meilisearch.prototype, "multiSearch").mockImplementation(async (params) => {
            calls.push(params.queries);
            return { hits, estimatedTotalHits: hits.length } as unknown as MultiSearchResponse;
        });
        return calls;
    }

    afterEach(() => jest.restoreAllMocks());

    it("maps searchOn, matchAllWords, minScore and withScore onto the search parameters", async () => {
        const calls = mockIndexSearch([{ _hid: "Content__a__b.1", _type: "a__b", _rankingScore: 0.75 }]);
        const res = await adapter().search("content__a__b", { q: "acme", searchOn: ["name", "number__compact"], matchAllWords: true, minScore: 0.5, withScore: true });
        expect(calls[0]).toEqual(expect.objectContaining({
            attributesToSearchOn: ["name", "number__compact"],
            matchingStrategy: "all",
            rankingScoreThreshold: 0.5,
            showRankingScore: true,
        }));
        expect(res.hits).toEqual([{ _hid: "Content__a__b.1", _type: "a__b", _score: 0.75 }]);
    });

    it("sends none of them and returns no score when the query does not ask", async () => {
        const calls = mockIndexSearch([{ _hid: "Content__a__b.1", _type: "a__b", _rankingScore: 0.75 }]);
        const res = await adapter().search("content__a__b", { q: "acme" });
        for (const key of ["attributesToSearchOn", "matchingStrategy", "rankingScoreThreshold", "showRankingScore"]) {
            expect(calls[0]).not.toHaveProperty(key);
        }
        expect(res.hits[0]).not.toHaveProperty("_score");
    });

    it("passes a minimum score of 0 on", async () => {
        const calls = mockIndexSearch([]);
        await adapter().search("content__a__b", { q: "acme", minScore: 0 });
        expect(calls[0]?.rankingScoreThreshold).toBe(0);
    });

    it("puts the options on every query of a federated search, a target's searchOn before the query's", async () => {
        const calls = mockMultiSearch([
            { _hid: "Content__a__b.1", _type: "a__b", _rankingScore: 0.9, _federation: { indexUid: "content__a__b", queriesPosition: 0, weightedRankingScore: 0.9 } },
            { _hid: "Content__c__d.1", _type: "c__d", _federation: { indexUid: "content__c__d", queriesPosition: 1, weightedRankingScore: 0.4 } },
        ]);
        const res = await adapter().multiSearch(
            [{ index: "content__a__b", searchOn: ["number", "number__compact"] }, { index: "content__c__d" }],
            { q: "A2644001", searchOn: ["number"], matchAllWords: true, minScore: 0.3, withScore: true },
        );
        expect(calls[0]).toEqual([
            expect.objectContaining({ indexUid: "content__a__b", attributesToSearchOn: ["number", "number__compact"], matchingStrategy: "all", rankingScoreThreshold: 0.3, showRankingScore: true }),
            expect.objectContaining({ indexUid: "content__c__d", attributesToSearchOn: ["number"], matchingStrategy: "all", rankingScoreThreshold: 0.3, showRankingScore: true }),
        ]);
        // The ranking score, or else the federated weighted score.
        expect(res.hits.map((hit) => hit._score)).toEqual([0.9, 0.4]);
    });

    it("leaves the federated score out when the query does not ask for it", async () => {
        const calls = mockMultiSearch([
            { _hid: "Content__a__b.1", _type: "a__b", _federation: { indexUid: "content__a__b", queriesPosition: 0, weightedRankingScore: 0.9 } },
        ]);
        const res = await adapter().multiSearch([{ index: "content__a__b" }], { q: "acme" });
        expect(calls[0][0]).not.toHaveProperty("attributesToSearchOn");
        expect(calls[0][0]).not.toHaveProperty("showRankingScore");
        expect(res.hits[0]).not.toHaveProperty("_score");
    });

    it("puts the options on every query of a search over several indexes", async () => {
        const calls = mockMultiSearch([{ _hid: "Content__a__b.1", _type: "a__b", _rankingScore: 0.6 }]);
        const res = await adapter().search(["content__a__b", "content__c__d"], { q: "acme", searchOn: ["name"], withScore: true });
        expect(calls[0]).toEqual([
            expect.objectContaining({ indexUid: "content__a__b", attributesToSearchOn: ["name"], showRankingScore: true }),
            expect.objectContaining({ indexUid: "content__c__d", attributesToSearchOn: ["name"], showRankingScore: true }),
        ]);
        expect(res.hits[0]._score).toBe(0.6);
    });
});
