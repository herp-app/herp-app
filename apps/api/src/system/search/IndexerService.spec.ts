import { jest } from "@jest/globals";
import type { ISchemaSearchConfig } from "herp-types";
import type { SearchEngine, SearchIndexSchema, SearchQuery, SearchResult } from "./SearchEngine.js";
import type { SearchEnabledType } from "./ReindexService.js";

/**
 * @file Unit tests of IndexerService: eager index definition per search-enabled type (boot,
 * unreachable engine, a failing type, entity config writes, on demand) and which content events
 * reach the indexing queue.
 */

type Listener = (event: unknown) => void;
type OnCall = { source: string[]; actions: string[]; callback: Listener };

const onCalls: OnCall[] = [];
const on = jest.fn((source: string[], actions: string[], callback: Listener) => {
    onCalls.push({ source, actions, callback });
});
const searchEnabledTypes = jest.fn<() => SearchEnabledType[]>();
const searchConfigs = new Map<string, ISchemaSearchConfig | undefined>();
const build = jest.fn();

jest.unstable_mockModule("../eventLogs/EventLogService.js", () => ({
    default: { getInstance: () => ({ on }) },
}));
jest.unstable_mockModule("../entities/EntityService.js", () => ({
    default: {
        getInstance: () => ({
            getEntityByName: (bundle: string, entity: string) => {
                const search = searchConfigs.get(`${bundle}__${entity}`);
                return search ? { values: { search } } : undefined;
            },
        }),
    },
}));
jest.unstable_mockModule("../content/ContentService.js", () => ({
    default: { getInstance: () => ({ getContentSchemaByName: () => { throw new Error("no schema in this test"); } }) },
}));
jest.unstable_mockModule("./ReindexService.js", () => ({
    default: { getInstance: () => ({ searchEnabledTypes }) },
}));
jest.unstable_mockModule("./ReferenceGraphService.js", () => ({
    default: { getInstance: () => ({ build, maxPopulateLevel: () => 1, referrersOf: () => [] }) },
}));

const { default: IndexerService } = await import("./IndexerService.js");
const { setSearchEngine } = await import("./SearchEngineFactory.js");
const { indexNameFor } = await import("./searchDocument.js");

class FakeEngine implements SearchEngine {
    public readonly defined: string[] = [];
    public reachable = true;
    /** Index names whose definition the engine refuses. */
    public readonly refuse = new Set<string>();
    async defineIndex(name: string, _schema: SearchIndexSchema): Promise<void> {
        if (this.refuse.has(name)) {
            throw new Error(`refused ${name}`);
        }
        this.defined.push(name);
    }
    async dropIndex(): Promise<void> {}
    async upsert(): Promise<void> {}
    async delete(): Promise<void> {}
    async listIds(): Promise<string[]> { return []; }
    async health(): Promise<boolean> { return this.reachable; }
    async search(_name: string | string[], query: SearchQuery): Promise<SearchResult> { return { hits: [], total: 0, page: query.page ?? 1 }; }
    async multiSearch(_targets: unknown, query: SearchQuery): Promise<SearchResult> { return { hits: [], total: 0, page: query.page ?? 1 }; }
}

const type = (bundle: string, entity: string): SearchEnabledType => ({ type: `${bundle}__${entity}`, bundle, entity });
const enabled: ISchemaSearchConfig = { enabled: true } as ISchemaSearchConfig;

/** A fresh IndexerService per test — the singleton would carry its known indexes across tests. */
function freshIndexer(): InstanceType<typeof IndexerService> {
    (IndexerService as unknown as { _instance?: unknown })._instance = undefined;
    return IndexerService.getInstance();
}

function setup(types: SearchEnabledType[]): { engine: FakeEngine; indexer: InstanceType<typeof IndexerService> } {
    searchEnabledTypes.mockReturnValue(types);
    for (const t of types) {
        searchConfigs.set(t.type, enabled);
    }
    const engine = new FakeEngine();
    setSearchEngine(engine);
    return { engine, indexer: freshIndexer() };
}

beforeEach(() => {
    onCalls.length = 0;
    searchConfigs.clear();
});
afterEach(() => setSearchEngine(undefined));

describe("IndexerService eager indexes", () => {
    it("defines an index per search-enabled type on init, without blocking it", async () => {
        const { engine, indexer } = setup([type("crm", "customer"), type("masterdata", "machine")]);
        indexer.init();
        // init returns before the engine was asked — boot does not wait on it.
        expect(engine.defined).toEqual([]);
        await indexer.ensureIndexes();
        expect(engine.defined).toEqual([indexNameFor("crm", "customer"), indexNameFor("masterdata", "machine")]);
        expect(indexer.isIndexDefined(indexNameFor("masterdata", "machine"))).toBe(true);
    });

    it("skips the pass when the engine is not reachable and catches up on the next one", async () => {
        const { engine, indexer } = setup([type("crm", "customer")]);
        engine.reachable = false;
        await indexer.ensureIndexes();
        expect(engine.defined).toEqual([]);
        expect(indexer.isIndexDefined(indexNameFor("crm", "customer"))).toBe(false);

        engine.reachable = true;
        await indexer.ensureIndexes();
        expect(engine.defined).toEqual([indexNameFor("crm", "customer")]);
    });

    it("keeps defining the other indexes when one type fails", async () => {
        const { engine, indexer } = setup([type("crm", "customer"), type("masterdata", "machine"), type("sales", "order")]);
        engine.refuse.add(indexNameFor("masterdata", "machine"));
        await indexer.ensureIndexes();
        expect(engine.defined).toEqual([indexNameFor("crm", "customer"), indexNameFor("sales", "order")]);
        expect(indexer.isIndexDefined(indexNameFor("masterdata", "machine"))).toBe(false);
    });

    it("re-runs the pass when an entity configuration is written", async () => {
        const { engine, indexer } = setup([type("crm", "customer")]);
        indexer.init();
        await indexer.ensureIndexes();
        expect(engine.defined).toEqual([indexNameFor("crm", "customer")]);

        // `machine` becomes search-enabled through the designer → entity event.
        searchEnabledTypes.mockReturnValue([type("crm", "customer"), type("masterdata", "machine")]);
        searchConfigs.set("masterdata__machine", enabled);
        const entityListener = onCalls.find((c) => c.source[0] === "entity");
        expect(entityListener?.actions).toEqual(["create", "update"]);
        entityListener!.callback({});
        await indexer.ensureIndexes();
        // Only the new one — known indexes are not redefined.
        expect(engine.defined).toEqual([indexNameFor("crm", "customer"), indexNameFor("masterdata", "machine")]);
    });

    it("ensureIndexFor defines a missing index on demand and refuses unknown types", async () => {
        const { engine, indexer } = setup([]);
        searchConfigs.set("crm__customer", enabled);
        expect(await indexer.ensureIndexFor("crm", "customer")).toBe(true);
        expect(await indexer.ensureIndexFor("crm", "customer")).toBe(true);
        expect(engine.defined).toEqual([indexNameFor("crm", "customer")]);
        // Not search-enabled → no index, no engine call.
        expect(await indexer.ensureIndexFor("crm", "note")).toBe(false);
        // Engine refuses → false, not thrown.
        searchConfigs.set("sales__order", enabled);
        engine.refuse.add(indexNameFor("sales", "order"));
        expect(await indexer.ensureIndexFor("sales", "order")).toBe(false);
        expect(engine.defined).toEqual([indexNameFor("crm", "customer")]);
    });
});

describe("IndexerService content events", () => {
    type QueuedChange = { action: string; hid: string };
    const contentEvent = (data: Record<string, unknown>) => ({
        action: "update",
        source: ["content", "crm", "customer", "Content__crm__customer.1"],
        payload: { content: "Content__crm__customer.1", data },
    });

    // skipVersion keeps bookkeeping a workflow writes back out of the record's HISTORY; the record
    // still changed, and its search document must follow (it used to be skipped like the version).
    it("queues a write that asked for no version like any other", () => {
        const { indexer } = setup([type("crm", "customer")]);
        indexer.init();
        const enqueue = jest.spyOn(indexer as unknown as { _enqueue: (change: QueuedChange) => void }, "_enqueue")
            .mockImplementation(() => undefined);
        const contentListener = onCalls.find((c) => c.source[0] === "content");

        contentListener!.callback(contentEvent({ before: { total: 1 }, after: { total: 2 }, skipVersion: true }));
        contentListener!.callback(contentEvent({ before: { total: 2 }, after: { total: 3 } }));

        expect(enqueue.mock.calls).toEqual([
            [{ action: "update", hid: "Content__crm__customer.1" }],
            [{ action: "update", hid: "Content__crm__customer.1" }],
        ]);
    });
});
