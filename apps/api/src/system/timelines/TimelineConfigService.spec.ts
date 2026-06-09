import { jest } from "@jest/globals";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import TimelineConfigService from "./TimelineConfigService.js";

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

    it("createTimeline writes through MigrationService (ensureTimeline), not the DAO", async () => {
        await TimelineConfigService.getInstance().createTimeline({
            type: "timeline",
            bundle: bundle._hid.toString(),
            name: "ordertimeline",
            label: "Order Timeline",
            target: "Entity.60225caf44a0b4492923d4f3",
            sources: { versions: true, comments: true },
        } as any, "test");

        const migrate = test.mocks.MigrationService.createAndApplyMigration;
        expect(migrate).toHaveBeenCalled();
        const [, , , operations] = migrate.mock.calls[0] as any[];
        expect(operations[0].action).toBe("ensureTimeline");
        expect(operations[0].params.name).toBe("ordertimeline");
        expect(operations[0].params.target).toBe("Entity.60225caf44a0b4492923d4f3");
        expect(operations[0].params.sources).toEqual({ versions: true, comments: true });

        // ConfigurationDAO.set must NOT be used for writes (read-only at boot).
        expect(test.mocks.ConfigurationDAO?.set).not.toHaveBeenCalled();
    });
});
