import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import { legacyTimelineParams, timelineDescriptor } from "../../../test/configTypes/legacyDescriptors.js";
import { resolutionProbe } from "../../../test/configTypes/probeDescriptors.js";
import ConfigTypeRegistry from "../configTypes/ConfigTypeRegistry.js";
import MigrationService from "../migrations/MigrationService.js";
import { configEvents } from "../migrations/configEventSource.js";
import Resolver from "../resolver/Resolver.js";
import type { ITimeline } from "./Timeline.js";
import TimelineConfigService from "./TimelineConfigService.js";

/**
 * @file TimelineConfigService writes through MigrationService, never the DAO, and builds the
 * `ensureTimeline` params of a designer save through the registered Timeline descriptor
 * (ConfigTypeRegistry.toParams, B3a) — the very object its former hand-written builder built. A
 * delete names the timeline's hid in its `removeTimeline` params (B3b, design C5): its config
 * event carries the hid, so the Resolver evicts a cached timeline; the built-in Timeline is never
 * cached, so a deleted one stops resolving through `Resolver.resolveServer` at once.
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

    it("a create and an update hand the migration the params the former builder built, key order included", async () => {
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
        expect(Object.entries(createParams)).toEqual(Object.entries(legacyTimelineParams(created.values, "tl")));
        expect(createParams).toStrictEqual(legacyTimelineParams(created.values, "tl"));

        const updated = await service.updateTimeline(created._hid.toString(), timeline({
            name: "parceltimeline",
            label: "Parcels",
            target: "Entity.60225caf44a0b4492923d4f5",
            sources: { versions: false, comments: true },
            actions: [],
        }), "test");
        const updateParams = lastOperations()[0].params;
        expect(Object.entries(updateParams)).toEqual(Object.entries(legacyTimelineParams(updated.values, "tl")));
        expect(updateParams).toStrictEqual(legacyTimelineParams(updated.values, "tl"));

        const minimal = await service.createTimeline(timeline({ name: "bare", label: "Bare", target: "Entity.60225caf44a0b4492923d4f5" }), "test");
        const minimalParams = lastOperations()[0].params;
        expect(Object.entries(minimalParams)).toEqual(Object.entries(legacyTimelineParams(minimal.values, "tl")));
        expect(minimalParams).toStrictEqual(legacyTimelineParams(minimal.values, "tl"));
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
});
