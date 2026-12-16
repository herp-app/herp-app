import { jest } from "@jest/globals";
import type { IWorkflow } from "../system/workflows/Workflow.js";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import TestSetup from "../../test/TestSetup.js";
import PermissionError from "../system/permissions/PermissionError.js";
import WorkflowConfigService from "../system/workflows/WorkflowConfigService.js";
import JobStore from "../system/workflows/engine/JobStore.js";
import WorkflowResolver from "./WorkflowResolver.js";

/**
 * @file Specs of the workflow resolver's configuration gate for an administrator acting through an
 * app (a delegated request): it reads the workflows, but neither writes their configuration (and
 * with it a runAs) nor administers jobs. The run list: job summaries a page at a time with the
 * number of all matching jobs, and the jobs counted per status.
 */

const APP = "App.aa0000000000000000000001";
const WORKFLOW_HID = "Workflow.aa0000000000000000000040";
const JOB_ID = "aa0000000000000000000041";

describe("WorkflowResolver", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({name: "sales"});

    beforeAll(async () => {
        test.addConfiguration(bundle);
        await test.beforeAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    describe("an administrator's acting app", () => {

        it("refuses every workflow configuration write and the job administration, and never reaches the stores", async () => {
            const admin = test.createUser(ContentGenerator.users.user());
            const acting = admin.withActingApp(APP);
            const configs = WorkflowConfigService.getInstance();
            const jobs = JobStore.getInstance();
            const writes = [
                jest.spyOn(configs, "createWorkflow"),
                jest.spyOn(configs, "updateWorkflow"),
                jest.spyOn(configs, "deleteWorkflow"),
                jest.spyOn(jobs, "requestCancel"),
                jest.spyOn(jobs, "resolveCompensation"),
            ];
            const resolver = WorkflowResolver.getInstance();
            const workflow = {
                type: "workflow",
                bundle: bundle._hid.toString(),
                name: "nightly",
                label: "Nightly",
                runAs: admin._hid.toString(),
                nodes: [],
                edges: [],
            } as unknown as IWorkflow;

            await expect(resolver.createWorkflow(workflow, acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.updateWorkflow(WORKFLOW_HID, {label: "Renamed"}, acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.deleteWorkflow(WORKFLOW_HID, acting)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.cancelJob(acting, JOB_ID)).rejects.toBeInstanceOf(PermissionError);
            await expect(resolver.resolveJob(acting, JOB_ID)).rejects.toBeInstanceOf(PermissionError);

            for (const spy of writes) {
                expect(spy).not.toHaveBeenCalled();
            }
        });

        it("still reads the workflows, and the administrator themself still administers jobs", async () => {
            const admin = test.createUser(ContentGenerator.users.user());
            const resolver = WorkflowResolver.getInstance();

            const listed = await resolver.getWorkflows(admin.withActingApp(APP));
            expect(listed.length).toBe(listed.data.length);

            const cancel = jest.spyOn(JobStore.getInstance(), "requestCancel").mockResolvedValue(false);
            await expect(resolver.cancelJob(admin, JOB_ID)).resolves.toEqual({cancelled: false});
            expect(cancel).toHaveBeenCalledWith(JOB_ID);
        });
    });

    describe("the run list", () => {

        const counts = { pending: 1, running: 2, suspended: 3, compensating: 0, done: 4, failed: 5, cancelled: 0, compensated: 0 };

        it("lists the job summaries a page at a time and answers with the number of all matching jobs", async () => {
            const admin = test.createUser(ContentGenerator.users.user());
            const list = jest.spyOn(JobStore.getInstance(), "listSummaries").mockResolvedValue({ data: [], total: 7 });

            await expect(WorkflowResolver.getInstance().getJobs(admin, { workflowHid: WORKFLOW_HID, status: "failed" }, { limit: 25, skip: 50 }))
                .resolves.toEqual({ data: [], length: 7 });
            expect(list).toHaveBeenCalledWith({ workflowHid: WORKFLOW_HID, status: "failed" }, { limit: 25, skip: 50 });
        });

        it("starts at the newest 50 jobs of all workflows without a filter or a page", async () => {
            const admin = test.createUser(ContentGenerator.users.user());
            const list = jest.spyOn(JobStore.getInstance(), "listSummaries").mockResolvedValue({ data: [], total: 0 });

            await WorkflowResolver.getInstance().getJobs(admin);
            expect(list).toHaveBeenCalledWith({}, { limit: 50, skip: 0 });
        });

        it("counts the jobs per status, of all workflows or of one", async () => {
            const admin = test.createUser(ContentGenerator.users.user());
            const count = jest.spyOn(JobStore.getInstance(), "countByStatus").mockResolvedValue(counts);

            await expect(WorkflowResolver.getInstance().getJobCounts(admin)).resolves.toEqual(counts);
            expect(count).toHaveBeenLastCalledWith({});
            await WorkflowResolver.getInstance().getJobCounts(admin, { workflowHid: WORKFLOW_HID });
            expect(count).toHaveBeenLastCalledWith({ workflowHid: WORKFLOW_HID });
        });
    });
});
