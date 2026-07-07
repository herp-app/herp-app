import type { IMigrationOperation, IWorkflowNode } from "herp-types";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import type { IWorkflow } from "./Workflow.js";
import WorkflowConfigService from "./WorkflowConfigService.js";

type MigrationCall = [string, string, string, IMigrationOperation[]];

describe("WorkflowConfigService (CRUD via migration)", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "wf" });

    beforeAll(async () => {
        test.addConfiguration(bundle);
        await test.beforeAll();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); });

    it("createWorkflow writes through MigrationService (ensureWorkflow), not the DAO", async () => {
        const nodes: IWorkflowNode[] = [
            { id: "n1", nodeType: "NodeTypeMeta.60bd8989fbb09614608860b6", position: { x: 10, y: 20 } },
            { id: "n2", nodeType: "NodeTypeMeta.60bebe3cbe2e9d6da93ce844", inputs: { message: "{{context(nodes.n1.content)}}" } },
        ];
        const edges = [{ from: "n1", to: "n2" }];

        await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: "orderreminder",
            label: "Order reminder",
            concurrency: { policy: "drop" },
            nodes,
            edges,
        } as IWorkflow, "test");

        const migrate = test.mocks.MigrationService.createAndApplyMigration;
        expect(migrate).toHaveBeenCalled();
        const [, , , operations] = migrate.mock.calls[0] as MigrationCall;
        expect(operations[0].action).toBe("ensureWorkflow");
        expect(operations[0].params.name).toBe("orderreminder");
        expect(operations[0].params.concurrency).toEqual({ policy: "drop" });
        expect(operations[0].params.nodes).toEqual(nodes);
        expect(operations[0].params.edges).toEqual(edges);

        // ConfigurationDAO.set must NOT be used for writes (read-only at boot).
        expect(test.mocks.ConfigurationDAO?.set).not.toHaveBeenCalled();
    });

    it("updateWorkflow merges partially, keeps nodes, and deleteWorkflow removes via migration", async () => {
        const nodes: IWorkflowNode[] = [{ id: "n1", nodeType: "NodeTypeMeta.60bd8989fbb09614608860b6" }];
        const service = WorkflowConfigService.getInstance();
        const created = await service.createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: "inquiryconvert",
            label: "Inquiry to order",
            nodes,
        } as IWorkflow, "test");
        const hid = created._hid.toString();

        const updated = await service.updateWorkflow(hid, { label: "Renamed" } as IWorkflow, "test");
        expect(updated.label).toBe("Renamed");
        expect(updated.nodes).toEqual(nodes);

        const migrate = test.mocks.MigrationService.createAndApplyMigration;
        const updateCall = migrate.mock.calls.at(-1) as MigrationCall;
        expect(updateCall[3][0].action).toBe("ensureWorkflow");
        expect(updateCall[3][0].params.label).toBe("Renamed");
        expect(updateCall[3][0].params.nodes).toEqual(nodes);

        await service.deleteWorkflow(hid, "test");
        const deleteCall = migrate.mock.calls.at(-1) as MigrationCall;
        expect(deleteCall[3][0].action).toBe("removeWorkflow");
        expect(deleteCall[3][0].params.name).toBe("inquiryconvert");
        expect(service.getWorkflowById(hid)).toBeUndefined();
    });

    it("updateWorkflow rejects nodes that would not survive the create-mode rebuild at boot", async () => {
        const service = WorkflowConfigService.getInstance();
        const created = await service.createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: "bootsafe",
            label: "Boot safe",
        } as IWorkflow, "test");

        await expect(service.updateWorkflow(created._hid.toString(), {
            ...created.cloneValues(),
            nodes: [{ nodeType: "NodeTypeMeta.x" } as IWorkflowNode], // missing required id
        }, "test")).rejects.toThrow();
    });
});
