import { jest } from '@jest/globals';
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Workflow, { type IWorkflow } from "./Workflow.js";
import WorkflowService from "./WorkflowService.js";
import _ from 'lodash';

// @ts-ignore 
const workflowServiceInstance = WorkflowService.getInstance = jest.fn().mockImplementation(() => { return new WorkflowService(); });

describe.skip("Tests WorkflowService", () => {

    const test = new TestSetup();
    
    const customBundle = ConfigurationGenerator.bundles.bundle();

    const workflows: Array<IWorkflow> = [
        ConfigurationGenerator.workflows.debugOnUpdate({bundle: customBundle._hid.toString(), }), // default is user entity
        ConfigurationGenerator.workflows.debugOnUpdate({bundle: customBundle._hid.toString(), entity: "Entity.60225c9b8f3aa8490fd94884"}), // Roles entity
    ];

    beforeAll(async () => {
        await test.beforeAll();
        test.spy(SystemConfigurationService.getInstance() , "getConfigurationsByType");
    });

    afterAll(async () => {
        await test.afterAll();
        workflowServiceInstance.mockRestore();
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        await test.afterEach();
    });

    it('smoke test', () => {
        expect(WorkflowService.getInstance()).toBeInstanceOf(WorkflowService);
    });

    it("should load all workflows and save workflows without _hid", async () => {

        let myWorkflows = _.cloneDeep(workflows);
        delete myWorkflows[0]._hid;
        delete myWorkflows[1]._hid;

        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(async () => (myWorkflows));
        const workflowService = WorkflowService.getInstance();
        await workflowService.init();
        const workflowsList = workflowService.getWorkflows().data.filter(entry => entry.bundle.toString() !== "Bundle.60225c7f7b6d3248e45a5f00");
        expect(workflowsList).toHaveLength(2);
        expect(workflowsList[0]).toBeInstanceOf(Workflow);
        expect(workflowsList[0].label).toEqual(workflows[0].label);
        expect(test.mocks.ConfigurationDAO.set).toHaveBeenCalledTimes(2);
    });
    
    it("should merge configurations", async () => {
        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementation(async () => ([
            ...workflows,
            {
                ...workflows[0],
                label: "Label overwrite",
            }
        ]));
        const workflowService = WorkflowService.getInstance();
        await workflowService.init();

        const workflow = workflowService.getWorkflow(workflows[0]._hid.toString());

        expect(workflow.label).toBe("Label overwrite");
    });

    it("should fetch all node types", async () => {
        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementation(async () => (workflows));
        const workflowService = WorkflowService.getInstance();
        await workflowService.init();

        const workflowsList = workflowService.getWorkflows();

        expect(workflowsList.data).toHaveLength(2);
        expect(workflowsList.length).toBe(2);
    });

    it("should limit and skip entities", async () => {
        const newWorkflows = [
            ConfigurationGenerator.workflows.debugOnUpdate(),
            ConfigurationGenerator.workflows.debugOnUpdate(),
            ConfigurationGenerator.workflows.debugOnUpdate(),
        ];
        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(async () => ([
            ...workflows,
           ...newWorkflows,
        ]));
        test.mocks.SystemConfigurationService.getConfigurationsByType.mockImplementationOnce(() => ([]));

        const workflowService = WorkflowService.getInstance();
        await workflowService.init();

        const result = workflowService.getWorkflows({limit: 3, skip: 2});
        expect(result.length).toBe(5);
        expect(result.data).toHaveLength(3);
        expect(result.data[0].name).toBe(newWorkflows[0].name);
        expect(result.data[1].name).toBe(newWorkflows[1].name);
        expect(result.data[2].name).toBe(newWorkflows[2].name);
    });

    it("should fetch a workflows by ID", async () => {
        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementation(async () => (workflows));
        const workflowService = WorkflowService.getInstance();
        await workflowService.init();

        const workflow = workflowService.getWorkflow(workflows[1]._hid.toString());

        expect(workflow.name).toEqual(workflows[1].name);
    });

    it("should return undefined of a not existing specific workflow", async () => {
        const workflowService = WorkflowService.getInstance();
        await workflowService.init();
        const entity = workflowService.getWorkflow("BaseCollection.5e464570b8bb5fe826741c97");
        expect(entity).toBeUndefined();
    });


    it("should create a new workflow", async () => {
        const workflowService = WorkflowService.getInstance();
        await workflowService.init();

        const newWorkflow = await workflowService.createWorkflow(
            {
                ...ConfigurationGenerator.workflows.debugOnUpdate({bundle: customBundle._hid.toString(), }),
                name: "foo2",
                label: "Foo2",
            }
        );

        const workflowsList = workflowService.getWorkflows().data.filter(entry => entry.bundle.toString() !== "Bundle.60225c7f7b6d3248e45a5f00");
        expect(newWorkflow.name).toBe("foo2");
        expect(newWorkflow).toHaveProperty("_hid");
        expect(workflowsList).toHaveLength(3);
        expect(workflowsList[2].label).toEqual("Foo2");
    });


    it("should not create an existing workflow", async () => {
        const workflowService = WorkflowService.getInstance();
        await workflowService.init();

        expect.assertions(1);

        try {
            await workflowService.createWorkflow({
                ...workflows[0],
                _hid: undefined,
            });
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });


    it("should update a entity", async () => {
        const workflowService = WorkflowService.getInstance();
        await workflowService.init();

        const newWorkflow = await workflowService.updateWorkflow(
            workflows[1]._hid as string, 
            {
                ...workflows[1],
                name: "new Name",
                label: "BarBar",
            }
        );

        const workflowsList = workflowService.getWorkflows().data.filter(entry => entry.bundle.toString() !== "Bundle.60225c7f7b6d3248e45a5f00");

        expect(newWorkflow.label).toBe("BarBar");
        expect(newWorkflow).toHaveProperty("_hid");
        expect(workflowsList).toHaveLength(2);
        expect(workflowsList[1].label).toEqual("BarBar");
    });


    it("should not update a not existing workflow", async () => {
        const workflowService = WorkflowService.getInstance();
        await workflowService.init();

        expect.assertions(1);

        try {
            await workflowService.updateWorkflow(
                "Workflow.5e46457051e6aab371ec6688",
               ConfigurationGenerator.workflows.debugOnUpdate(),
            );
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });

});