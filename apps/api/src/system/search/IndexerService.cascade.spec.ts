import { jest } from "@jest/globals";
import type { ISchemaSearchConfig } from "herp-types";
import type { Referrer } from "./ReferenceGraphService.js";

/**
 * @file The search index cascade (IndexerService): a change re-indexes every search-enabled record
 * that inlines the changed one within the highest populate level, wherever the cascade meets it
 * first. A referrer the cascade reached first on a longer path (with fewer levels left) is walked
 * again from a shorter one, so the records naming it are re-indexed too; each record is re-indexed
 * once, and a cycle ends.
 */

const C = "Content__casc__c.6aeb45e2f9fbdc5e53a838d6";
const R1 = "Content__casc__a.6aeb45e26c3755554c9c13bd";
const R2 = "Content__casc__b.6aeb45e2bf01e2003ad467bb";
const R3 = "Content__casc__d.6aeb471c410baeab3b497b00";
const R4 = "Content__casc__c.6aeb471cb66075ccad38b138";

/** Which records hold which hid at a field path, per type: `<bundle>__<entity>` → records. */
const stored = new Map<string, Array<Record<string, string>>>();
/** Who references a type, as the reference graph answers it. */
const referrers = new Map<string, Array<Referrer>>();
const enabled: ISchemaSearchConfig = { enabled: true, populateByLevel: 2 } as ISchemaSearchConfig;

jest.unstable_mockModule("../eventLogs/EventLogService.js", () => ({
    default: { getInstance: () => ({ on: () => undefined }) },
}));
jest.unstable_mockModule("../entities/EntityService.js", () => ({
    default: { getInstance: () => ({ getEntityByName: () => ({ values: { search: enabled } }) }) },
}));
jest.unstable_mockModule("../filters/FilterService.js", () => ({
    default: { getInstance: () => ({ getFilterSchema: () => ({ build: (filter: unknown) => filter }) }) },
}));
jest.unstable_mockModule("../content/ContentService.js", () => ({
    default: {
        getInstance: () => ({
            getContentSchemaByName: () => ({}),
            get: async (bundle: string, entity: string, args: { filter: { fields: Record<string, { $eq: string }> } }) => {
                const [[path, condition]] = Object.entries(args.filter.fields);
                const data = (stored.get(`${bundle}__${entity}`) ?? [])
                    .filter((values) => values[path] === condition.$eq)
                    .map((values) => ({ values }));
                return { data, length: data.length };
            },
        }),
    },
}));
jest.unstable_mockModule("./ReindexService.js", () => ({
    default: { getInstance: () => ({ searchEnabledTypes: () => [] }) },
}));
jest.unstable_mockModule("./ReferenceGraphService.js", () => ({
    default: {
        getInstance: () => ({
            build: () => undefined,
            maxPopulateLevel: () => 2,
            referrersOf: (bundle: string, entity: string) => referrers.get(`${bundle}__${entity}`) ?? [],
        }),
    },
}));

const { default: IndexerService } = await import("./IndexerService.js");

type Cascade = { _process: (change: { action: string; hid: string }) => Promise<void> };

/** Runs the cascade of a change to `hid` and answers the hids it re-indexed, in order. */
async function cascadeOf(hid: string): Promise<Array<string>> {
    (IndexerService as unknown as { _instance?: unknown })._instance = undefined;
    const indexer = IndexerService.getInstance();
    const reindexed: Array<string> = [];
    jest.spyOn(indexer as unknown as { _reindexOne: (hid: string) => Promise<void> }, "_reindexOne")
        .mockImplementation(async (reindexedHid: string) => {
            reindexed.push(reindexedHid);
        });
    await (indexer as unknown as Cascade)._process({ action: "update", hid });
    return reindexed;
}

describe("IndexerService: the cascade of a change", () => {
    beforeEach(() => {
        stored.clear();
        referrers.clear();
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("re-indexes a record that inlines the change through a referrer met first on a longer path", async () => {
        // R1 (a) and R2 (b) name C; R2 also names R1; R3 (d) names R2. At populate level 2, R3's
        // document inlines C through R2. The cascade meets R2 first below R1, with no level left.
        stored.set("casc__a", [{ _hid: R1, cRef: C }]);
        stored.set("casc__b", [{ _hid: R2, cRef: C, aRef: R1 }]);
        stored.set("casc__d", [{ _hid: R3, bRef: R2 }]);
        referrers.set("casc__c", [{ bundle: "casc", entity: "a", fieldPath: "cRef" }, { bundle: "casc", entity: "b", fieldPath: "cRef" }]);
        referrers.set("casc__a", [{ bundle: "casc", entity: "b", fieldPath: "aRef" }]);
        referrers.set("casc__b", [{ bundle: "casc", entity: "d", fieldPath: "bRef" }]);

        const reindexed = await cascadeOf(C);

        // The changed record itself (its type is search-enabled here), then each referrer once.
        expect(reindexed[0]).toBe(C);
        expect([...reindexed.slice(1)].sort()).toEqual([R1, R2, R3].sort());
    });

    it("ends a cycle and re-indexes each record once", async () => {
        // C and R4 (both of type c) name each other; R1 (a) names C and R4.
        stored.set("casc__c", [{ _hid: C, cRef: R4 }, { _hid: R4, cRef: C }]);
        stored.set("casc__a", [{ _hid: R1, cRef: C }, { _hid: R1, cRef: R4 }]);
        referrers.set("casc__c", [{ bundle: "casc", entity: "c", fieldPath: "cRef" }, { bundle: "casc", entity: "a", fieldPath: "cRef" }]);

        const reindexed = await cascadeOf(C);

        expect(reindexed[0]).toBe(C);
        expect([...reindexed.slice(1)].sort()).toEqual([R1, R4].sort());
    });
});
