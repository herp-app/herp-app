import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import { legacyTimelineParams } from "../../../test/configTypes/legacyDescriptors.js";
import type MigrationService from "../migrations/MigrationService.js";
import type { ITimeline } from "./Timeline.js";
import TimelineConfigService from "./TimelineConfigService.js";

/**
 * @file TimelineConfigService writes through MigrationService, never the DAO, and builds the
 * `ensureTimeline` params of a designer save through the registered Timeline descriptor
 * (ConfigTypeRegistry.toParams, B3a) — the very object its former hand-written builder built.
 */

type MigrationCall = Parameters<MigrationService["createAndApplyMigration"]>;

describe("TimelineConfigService (CRUD via migration)", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "tl" });

    beforeAll(async () => {
        test.addConfiguration(bundle);
        await test.beforeAll();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); });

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
});
