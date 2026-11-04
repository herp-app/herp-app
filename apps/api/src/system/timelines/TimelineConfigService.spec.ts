import * as Fs from "fs";
import * as Path from "path";
import * as yaml from "js-yaml";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import { TIMELINE_COUNT_KEYS, legacyTimelineParams, timelineDescriptor, timelineParamsSinceB3c } from "../../../test/configTypes/legacyDescriptors.js";
import { resolutionProbe } from "../../../test/configTypes/probeDescriptors.js";
import { readDocuments, tempBase } from "../../../test/configTypes/twinTrees.js";
import ConfigTypeRegistry from "../configTypes/ConfigTypeRegistry.js";
import type { IValues } from "../fields/BaseCollection.js";
import ConfigMigrationAdapter from "../migrations/ConfigMigrationAdapter.js";
import MigrationService from "../migrations/MigrationService.js";
import { configEvents } from "../migrations/configEventSource.js";
import Resolver from "../resolver/Resolver.js";
import TimelineResolver from "../../resolvers/TimelineResolver.js";
import type { ITimeline } from "./Timeline.js";
import TimelineConfigService from "./TimelineConfigService.js";

/**
 * @file TimelineConfigService writes through MigrationService, never the DAO, and builds the
 * `ensureTimeline` params of a designer save through the registered Timeline descriptor
 * (ConfigTypeRegistry.toParams, B3a) — the object its former hand-written builder built, plus the
 * four counts since B3c; a count cleared in the designer travels as null. End to end through a
 * real MigrationService and ConfigMigrationAdapter on a temp tree, by the service and by the
 * designer's path (TimelineResolver): a page size saved reaches the yml and comes back from a
 * reload, a cleared one leaves the yml and the schema default applies, a create leaves a cleared
 * count out and writes 0. A delete names the timeline's hid in its `removeTimeline` params (B3b,
 * design C5): its config event carries the hid, so the Resolver evicts a cached timeline; the
 * built-in Timeline is never cached, so a deleted one stops resolving through
 * `Resolver.resolveServer` at once.
 */

type MigrationCall = Parameters<MigrationService["createAndApplyMigration"]>;
type MigrationOperations = MigrationCall[3];

/** MigrationService's own announcement of the config changes of a run (private: reached as the mock's stand-in). */
function emitConfigChanges(operations: MigrationOperations): Promise<void> {
    const service = MigrationService.getInstance();
    const emit = Reflect.get(service, "_emitConfigChanges") as (this: MigrationService, operations: MigrationOperations) => Promise<void>;
    return emit.call(service, operations);
}

describe("TimelineConfigService (CRUD via migration)", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "tl" });

    beforeAll(async () => {
        test.addConfiguration(bundle);
        await test.beforeAll();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => {
        ConfigTypeRegistry.getInstance().resetForTests();
        Resolver.clearCache();
        await test.afterEach();
    });

    const timeline = (values: Partial<ITimeline>): ITimeline => ({ type: "timeline", bundle: bundle._hid.toString(), ...values }) as ITimeline;

    /** The operations of the last migration the service handed MigrationService. */
    function lastOperations(): MigrationCall[3] {
        const calls = test.mocks.MigrationService.createAndApplyMigration.mock.calls as Array<MigrationCall>;
        return calls[calls.length - 1][3];
    }

    it("createTimeline writes through MigrationService (ensureTimeline), not the DAO", async () => {
        await TimelineConfigService.getInstance().createTimeline(timeline({
            name: "ordertimeline",
            label: "Order Timeline",
            target: "Entity.60225caf44a0b4492923d4f3",
            sources: { versions: true, comments: true },
        }), "test");

        const migrate = test.mocks.MigrationService.createAndApplyMigration;
        expect(migrate).toHaveBeenCalled();
        const operations = lastOperations();
        expect(operations[0].action).toBe("ensureTimeline");
        expect(operations[0].params.name).toBe("ordertimeline");
        expect(operations[0].params.target).toBe("Entity.60225caf44a0b4492923d4f3");
        expect(operations[0].params.sources).toEqual({ versions: true, comments: true });

        // ConfigurationDAO.set must NOT be used for writes (read-only at boot).
        expect(test.mocks.ConfigurationDAO?.set).not.toHaveBeenCalled();
    });

    it("a create and an update hand the migration the params the former builder built with the counts of B3c, key order included", async () => {
        const service = TimelineConfigService.getInstance();
        const created = await service.createTimeline(timeline({
            name: "parceltimeline",
            label: "Parcel Timeline",
            description: "Everything that happened to a parcel",
            target: "Entity.60225caf44a0b4492923d4f3",
            sources: { versions: true, comments: false },
            actions: ["Menu.60225caf44a0b4492923d4f4"],
        }), "test");
        const createParams = lastOperations()[0].params;
        expect(Object.entries(createParams)).toEqual(Object.entries(timelineParamsSinceB3c(created.values, "tl")));
        expect(createParams).toStrictEqual(timelineParamsSinceB3c(created.values, "tl"));
        // A create carries the schema's defaults: the counts the load's save-back wrote before (H1).
        expect(createParams).toMatchObject({ pageSize: 50, collapseThreshold: 4, collapseVisibleBefore: 1, collapseVisibleAfter: 1 });
        const { pageSize, collapseThreshold, collapseVisibleBefore, collapseVisibleAfter, ...former } = createParams;
        expect(former).toStrictEqual(legacyTimelineParams(created.values, "tl"));
        expect([pageSize, collapseThreshold, collapseVisibleBefore, collapseVisibleAfter]).toEqual([50, 4, 1, 1]);

        const updated = await service.updateTimeline(created._hid.toString(), timeline({
            name: "parceltimeline",
            label: "Parcels",
            target: "Entity.60225caf44a0b4492923d4f5",
            sources: { versions: false, comments: true },
            actions: [],
        }), "test");
        const updateParams = lastOperations()[0].params;
        expect(Object.entries(updateParams)).toEqual(Object.entries(timelineParamsSinceB3c(updated.values, "tl", created.values)));
        expect(updateParams).toStrictEqual(timelineParamsSinceB3c(updated.values, "tl", created.values));

        const minimal = await service.createTimeline(timeline({ name: "bare", label: "Bare", target: "Entity.60225caf44a0b4492923d4f5" }), "test");
        const minimalParams = lastOperations()[0].params;
        expect(Object.entries(minimalParams)).toEqual(Object.entries(timelineParamsSinceB3c(minimal.values, "tl")));
        expect(minimalParams).toStrictEqual(timelineParamsSinceB3c(minimal.values, "tl"));
    });

    it("an update hands on a count cleared in the designer as null, 0 and the counts it was not sent as they are", async () => {
        const service = TimelineConfigService.getInstance();
        const created = await service.createTimeline(timeline({ name: "clearedtimeline", label: "Cleared", target: "Entity.60225caf44a0b4492923d4f5" }), "test");
        const cleared = { ...timeline({ name: "clearedtimeline", collapseVisibleBefore: 0 }), pageSize: null } as unknown as ITimeline;

        const updated = await service.updateTimeline(created._hid.toString(), cleared, "test");

        const params = lastOperations()[0].params;
        expect(Object.entries(params)).toEqual(Object.entries(timelineParamsSinceB3c(updated.values, "tl", created.values)));
        expect(TIMELINE_COUNT_KEYS.map((key) => [key, params[key]])).toEqual([
            ["pageSize", null], ["collapseThreshold", 4], ["collapseVisibleBefore", 0], ["collapseVisibleAfter", 1],
        ]);
        // The document lost the value; the yml loses the key (ensure deletes a null count), the default applies on load.
        expect("pageSize" in updated.values).toBe(false);
    });

    it("a delete hands removeTimeline the timeline's hid, and its config event names it", async () => {
        const service = TimelineConfigService.getInstance();
        const created = await service.createTimeline(timeline({ name: "gonetimeline", label: "Gone", target: "Entity.60225caf44a0b4492923d4f5" }), "test");
        const hid = created._hid.toString();

        await service.deleteTimeline(hid, "test");

        const [operation] = lastOperations();
        expect(operation.action).toBe("removeTimeline");
        expect(Object.entries(operation.params)).toEqual([["_hid", hid], ["name", "gonetimeline"], ["bundle", "tl"], ["bundleHid", bundle._hid.toString()]]);
        expect(configEvents(operation)).toEqual([{ source: ["timeline", "tl", "gonetimeline", hid], action: "delete", hid }]);
    });

    it("a deleted timeline stops resolving through resolveServer at once: the built-in Timeline is never cached", async () => {
        const service = TimelineConfigService.getInstance();
        const created = await service.createTimeline(timeline({ name: "livetimeline", label: "Live", target: "Entity.60225caf44a0b4492923d4f5" }), "test");
        const hid = created._hid.toString();

        expect(await Resolver.resolveServer("Timeline", hid)).toBe(created);
        expect(await Resolver.resolveServer("Timeline", hid)).toBe(created);
        await expect(Resolver.resolve("Timeline", hid)).rejects.toThrow(`Resolver: unknown type prefix "Timeline" for hid "${hid}"`);

        await service.deleteTimeline(hid, "test");

        await expect(Resolver.resolveServer("Timeline", hid)).rejects.toThrow(`Resolver: timeline ${hid} could not be resolved`);
    });

    it("the delete's config event evicts a cached timeline: the hid in the params is what names it", async () => {
        // Timeline restated as cached, to prove the eviction the hid buys every cached type (C5).
        const registry = ConfigTypeRegistry.getInstance();
        registry.resetForTests([resolutionProbe(timelineDescriptor, { linkable: "server", cache: true })]);
        await registry.loadRuntime();
        const service = TimelineConfigService.getInstance();
        const kept = await service.createTimeline(timeline({ name: "keptcached", label: "Kept", target: "Entity.60225caf44a0b4492923d4f5" }), "test");
        const gone = await service.createTimeline(timeline({ name: "gonecached", label: "Gone", target: "Entity.60225caf44a0b4492923d4f5" }), "test");
        const keptHid = kept._hid.toString();
        const goneHid = gone._hid.toString();
        expect(await Resolver.resolveServer("Timeline", keptHid)).toBe(kept);
        expect(await Resolver.resolveServer("Timeline", goneHid)).toBe(gone);
        const migrate = test.mocks.MigrationService.createAndApplyMigration;

        // Without the hid the announcement names the path only, and the cached document survives.
        migrate.mockImplementationOnce(async (...args: Array<unknown>) => {
            const operations = args[3] as MigrationOperations;
            await emitConfigChanges(operations.map(({ action, params }) => ({ action, params: { ...params, _hid: undefined } })));
        });
        await service.deleteTimeline(keptHid, "test");
        expect(service.getTimelineById(keptHid)).toBeUndefined();
        expect(await Resolver.resolveServer("Timeline", keptHid)).toBe(kept);

        migrate.mockImplementationOnce(async (...args: Array<unknown>) => {
            await emitConfigChanges(args[3] as MigrationOperations);
        });
        await service.deleteTimeline(goneHid, "test");
        await expect(Resolver.resolveServer("Timeline", goneHid)).rejects.toThrow(`Resolver: timeline ${goneHid} could not be resolved`);
    });


    // B3c (gap G1/S5): the counts of a designer save reach the yml. Here MigrationService is real
    // (a ConfigMigrationAdapter on a temp tree, config-only saves applied without a migration file)
    // and ConfigurationService loads the timelines from that tree, so a reload reads what the save
    // wrote. The load's save-back (H1) goes to the mocked DAO and leaves the tree alone; in a real
    // installation it writes the default back into the yml at that load.
    describe("the counts end to end: designer save → yml → reload (B3c)", () => {
        const TARGET = "Entity.60225caf44a0b4492923d4f5";
        let root: string;
        let mockedMigrations: MigrationService;

        /** The timelines of the temp tree as ConfigurationDAO loads them (soft-deleted ones left out). */
        async function timelinesOfTree(type: string): Promise<Array<IValues>> {
            if (type !== "timeline") {
                return test.configurations.filter((item) => item.type === type);
            }
            return (await readDocuments(root, true)).filter((document) => document.type === "timeline") as Array<IValues>;
        }

        beforeEach(async () => {
            root = await Fs.promises.mkdtemp(Path.join(tempBase(), "herp-timeline-counts-"));
            mockedMigrations = MigrationService.getInstance();
            Reflect.set(MigrationService, "instance", undefined);
            MigrationService.getInstance().registerAdapter(new ConfigMigrationAdapter(root));
            test.mocks.ConfigurationService.getConfigurationsByType.mockImplementation(timelinesOfTree);
        });

        afterEach(async () => {
            Reflect.set(MigrationService, "instance", mockedMigrations);
            test.mocks.ConfigurationService.getConfigurationsByType.mockImplementation(
                async (type: string) => test.configurations.filter((item) => item.type === type),
            );
            await Fs.promises.rm(root, { recursive: true, force: true });
        });

        async function readYml(file: string): Promise<Record<string, unknown>> {
            return yaml.load(await Fs.promises.readFile(file, "utf-8")) as Record<string, unknown>;
        }

        it("a page size saved is written to the yml and read back by a reload; cleared, the key goes and the default 50 applies", async () => {
            const service = TimelineConfigService.getInstance();
            const created = await service.createTimeline(timeline({ name: "countedtimeline", label: "Counted", target: TARGET }), "test");
            const hid = created._hid.toString();
            const file = Path.join(root, "tl", "timelines", "countedtimeline.timeline.yml");
            // A create writes the schema's defaults in its key order, as the load's save-back wrote them before (H1).
            expect(await Fs.promises.readFile(file, "utf-8")).toBe([
                `_hid: ${hid}`, "type: timeline", `bundle: ${bundle._hid.toString()}`, "name: countedtimeline", "label: Counted",
                "pageSize: 50", "collapseThreshold: 4", "collapseVisibleBefore: 1", "collapseVisibleAfter: 1", `target: ${TARGET}`, "",
            ].join("\n"));

            await service.updateTimeline(hid, timeline({ name: "countedtimeline", pageSize: 20, collapseVisibleBefore: 0 }), "test");
            expect(await readYml(file)).toMatchObject({ pageSize: 20, collapseThreshold: 4, collapseVisibleBefore: 0, collapseVisibleAfter: 1 });
            await service.reload();
            expect(service.getTimelineById(hid)?.values).toMatchObject({ pageSize: 20, collapseThreshold: 4, collapseVisibleBefore: 0, collapseVisibleAfter: 1 });

            const cleared = { ...timeline({ name: "countedtimeline" }), pageSize: null } as unknown as ITimeline;
            await service.updateTimeline(hid, cleared, "test");
            const yml = await readYml(file);
            expect("pageSize" in yml).toBe(false);
            expect(yml).toMatchObject({ collapseThreshold: 4, collapseVisibleBefore: 0, collapseVisibleAfter: 1, target: TARGET });
            await service.reload();
            expect(service.getTimelineById(hid)?.values).toMatchObject({ pageSize: 50, collapseThreshold: 4, collapseVisibleBefore: 0, collapseVisibleAfter: 1 });
        });

        it("the designer's save (TimelineResolver): a page size of 20 reaches the yml and a reload; cleared, the key goes and the default 50 applies", async () => {
            const user = test.createUser(ContentGenerator.users.user([ContentGenerator.users.permission("Timeline", ["create", "update"])]));
            const resolver = TimelineResolver.getInstance();
            const service = TimelineConfigService.getInstance();
            const created = await resolver.createTimeline(timeline({ name: "designedtimeline", label: "Designed", description: "Feed", target: TARGET }), user, "test");
            const hid = String(created._hid);
            const file = Path.join(root, "tl", "timelines", "designedtimeline.timeline.yml");
            expect(await readYml(file)).toMatchObject({ pageSize: 50 });

            // The designer sends the whole form (PUT /timelines/<hid>), here with the page size changed.
            await resolver.updateTimeline(hid, { ...created, pageSize: 20 }, user, "test");
            expect(await readYml(file)).toMatchObject({ pageSize: 20, collapseThreshold: 4, collapseVisibleBefore: 1, collapseVisibleAfter: 1, description: "Feed" });
            await service.reload();
            expect(service.getTimelineById(hid)?.values.pageSize).toBe(20);

            // The page size cleared: the number widget sends null.
            const form = service.getTimelineById(hid)?.cloneValues();
            await resolver.updateTimeline(hid, { ...form, pageSize: null } as unknown as Partial<ITimeline>, user, "test");
            const yml = await readYml(file);
            expect("pageSize" in yml).toBe(false);
            expect(yml).toMatchObject({ collapseThreshold: 4, collapseVisibleBefore: 1, collapseVisibleAfter: 1, description: "Feed", target: TARGET });
            expect("pageSize" in (service.getTimelineById(hid)?.values ?? {})).toBe(false);
            test.mocks.ConfigurationDAO.set.mockClear();
            await service.reload();
            expect(service.getTimelineById(hid)?.values.pageSize).toBe(50);
            // The load writes no default back (it was H1 before): the cleared key stays out of the
            // yml and keeps falling back to the schema's default.
            expect(test.mocks.ConfigurationDAO.set).not.toHaveBeenCalledWith(expect.objectContaining({ _hid: hid }));
            expect("pageSize" in await readYml(file)).toBe(false);
        });

        it("a create never writes a cleared count, and writes 0", async () => {
            const user = test.createUser(ContentGenerator.users.user([ContentGenerator.users.permission("Timeline", ["create"])]));
            const designer = { ...timeline({ name: "clearedcreate", label: "Cleared", target: TARGET, collapseVisibleAfter: 0 }), pageSize: null } as unknown as ITimeline;
            const created = await TimelineResolver.getInstance().createTimeline(designer, user, "test");

            const yml = await readYml(Path.join(root, "tl", "timelines", "clearedcreate.timeline.yml"));
            expect(Object.keys(yml)).toEqual(["_hid", "type", "bundle", "name", "label", "collapseThreshold", "collapseVisibleBefore", "collapseVisibleAfter", "target"]);
            expect(yml).toMatchObject({ collapseThreshold: 4, collapseVisibleBefore: 1, collapseVisibleAfter: 0 });
            await TimelineConfigService.getInstance().reload();
            expect(TimelineConfigService.getInstance().getTimelineById(String(created._hid))?.values).toMatchObject({ pageSize: 50, collapseVisibleAfter: 0 });
        });
    });
});
