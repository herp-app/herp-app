import type { FastifyInstance } from "fastify";
import type { IWorkflow } from "../Workflow.js";
import type { IValues } from "../../fields/BaseCollection.js";
import type User from "../../user/User.js";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import { buildRestApp, installViaRest, signedInject, useSameRealmStructuredClone } from "../../../../test/restHarness.js";
import InMemorySearchAdapter from "../../../adapters/search/InMemorySearchAdapter.js";
import SocketService from "../../../api/websocket/SocketService.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import WorkflowTaskResolver from "../../../resolvers/WorkflowTaskResolver.js";
import { setSearchEngine } from "../../search/SearchEngineFactory.js";
import TenantService from "../../tenants/TenantService.js";
import UserService from "../../user/UserService.js";
import WorkflowTaskService from "../tasks/WorkflowTaskService.js";
import WorkflowConfigService from "../WorkflowConfigService.js";
import JobStore from "./JobStore.js";
import NodeTypeService from "./NodeTypeService.js";
import RunnerHost from "./RunnerHost.js";
import WorkflowTriggerService from "./WorkflowTriggerService.js";

/**
 * @file End-to-end tests of the time zone of an ask user input submission. A timed dateRange
 * without a zone is stored on the task, and handed to the job, with the zone of the tenant of the
 * workflow run. A run without a tenant takes the zone of the submitting request's tenant, else of
 * the default tenant. A moment in a dateOnly field is cut to its day in that zone. The REST route
 * hands the request's tenant (x-tenant header) to the submission. The tenant zones come from a
 * spied TenantService.
 */

// Content events go out via the events socket namespace, not needed here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

const TENANT_BERLIN = "Content__system__tenants.6b0602809423629940d313c7";
const TENANT_OTHER = "Content__system__tenants.6b061976bc1e414b860b46ce";

/** Berlin for the Berlin tenant, Auckland for every other tenant and for the default tenant. */
async function tenantZone(hid?: string): Promise<string | undefined> {
    return hid === TENANT_BERLIN ? "Europe/Berlin" : "Pacific/Auckland";
}

describe("Ask user input e2e: time values get the zone of the tenant", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "sales" });
    let counter = 0;
    let app: FastifyInstance;

    useSameRealmStructuredClone();

    beforeAll(async () => {
        test.addConfiguration(bundle);
        await test.enableMongoAdapter();
        await test.beforeAll();
        NodeTypeService.getInstance().clear();
        NodeTypeService.getInstance().init();
        await JobStore.getInstance().init();
        // Never reach a configured Meilisearch from a test.
        setSearchEngine(new InMemorySearchAdapter());
        ContentResolver.getInstance();
        app = await buildRestApp();
    });
    afterAll(async () => {
        await app?.close();
        await test.afterAll();
    });
    beforeEach(async () => {
        await test.beforeEach();
        await JobStore.getInstance().init();
        test.spy(TenantService.getInstance(), "getTimeZone").mockImplementation(tenantZone);
    });
    afterEach(async () => { await test.afterEach(); });

    const timed = { startLocal: "2026-12-01T09:00", endLocal: "2026-12-01T10:00" };

    function privilegedUser(): User {
        return test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("Workflow", ["all"]),
        ]));
    }

    /** A workflow that asks the role for a date range and a day, then ends. */
    async function createAskWorkflow(assigneeRoleHid: string): Promise<string> {
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `asktimes${counter++}`,
            label: "Ask times",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "ask", nodeType: "workflow/data/askUser",
                    config: {
                        formSchema: {
                            range: { ...ConfigurationGenerator.fields.fieldString(), fieldType: "dateRange", name: "range", label: "Range" },
                            day: { ...ConfigurationGenerator.fields.fieldString(), fieldType: "dateOnly", name: "day", label: "Day", optional: true },
                        },
                    },
                    inputs: { title: "Pick the times", assigneeRole: assigneeRoleHid },
                },
            ],
            edges: [{ from: "start", to: "ask" }],
        } as unknown as IWorkflow, "test");
        return workflow._hid.toString();
    }

    /** Starts the workflow as this user (in the given tenant, if any) and runs it until it waits on
     *  the ask node. Gives the open task. */
    async function openTask(userHid: string, assigneeRoleHid: string, tenant?: string): Promise<{ jobId: string; taskHid: string }> {
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(await createAskWorkflow(assigneeRoleHid))!;
        const job = await WorkflowTriggerService.getInstance().triggerManually({ workflow, userHid, data: {}, ...(tenant ? { tenant } : {}) });
        await RunnerHost.getInstance().drainOnce();
        expect((await JobStore.getInstance().getById(job!._id))?.status).toBe("suspended");
        const [task] = await WorkflowTaskService.getInstance().listForJob(job!._id);
        expect(task.status).toBe("open");
        return { jobId: job!._id, taskHid: String(task._hid) };
    }

    /** The values stored on the task, and the values the job got when it woke up. */
    async function submitted(jobId: string, taskHid: string): Promise<{ stored: IValues; job: IValues }> {
        await RunnerHost.getInstance().drainOnce();
        const job = await JobStore.getInstance().getById(jobId);
        expect(job?.status).toBe("done");
        const task = await WorkflowTaskService.getInstance().getById(taskHid);
        return {
            stored: (task?.values ?? {}) as IValues,
            job: ((job?.context.nodes.ask as IValues | undefined)?.values ?? {}) as IValues,
        };
    }

    it("stores a timed dateRange without a zone with the zone of the tenant of the run", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const { jobId, taskHid } = await openTask(user._hid.toString(), String(user.roles[0]), TENANT_BERLIN);

        // The person submits with another tenant selected. The values still belong to the run.
        await WorkflowTaskResolver.getInstance().submitTask({
            user, id: taskHid, values: { range: timed, day: "2026-11-23T23:30:00Z" }, tenant: TENANT_OTHER,
        });

        const { stored, job } = await submitted(jobId, taskHid);
        expect(stored.range).toMatchObject({ ...timed, timeZone: "Europe/Berlin", start: new Date("2026-12-01T08:00:00.000Z") });
        expect(stored.day).toBe("2026-11-24");
        expect(job.range).toMatchObject({ timeZone: "Europe/Berlin" });
        expect(job.day).toBe("2026-11-24");
    });

    it("takes the zone of the submitting tenant when the run has no tenant", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const { jobId, taskHid } = await openTask(user._hid.toString(), String(user.roles[0]));

        await WorkflowTaskResolver.getInstance().submitTask({
            user, id: taskHid, values: { range: timed, day: "2026-11-23T23:30:00Z" }, tenant: TENANT_BERLIN,
        });

        const { stored, job } = await submitted(jobId, taskHid);
        expect(stored.range).toMatchObject({ ...timed, timeZone: "Europe/Berlin", start: new Date("2026-12-01T08:00:00.000Z") });
        expect(stored.day).toBe("2026-11-24");
        expect(job.range).toMatchObject({ timeZone: "Europe/Berlin" });
    });

    it("takes the zone of the default tenant when neither the run nor the submission names a tenant", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const { jobId, taskHid } = await openTask(user._hid.toString(), String(user.roles[0]));

        await WorkflowTaskResolver.getInstance().submitTask({ user, id: taskHid, values: { range: timed } });

        const { stored } = await submitted(jobId, taskHid);
        expect(stored.range).toMatchObject({ timeZone: "Pacific/Auckland", start: new Date("2026-11-30T20:00:00.000Z") });
    });

    it("hands the tenant of the REST request to the submission of a run without a tenant", async () => {
        const { admin } = await installViaRest(app);
        const { jobId, taskHid } = await openTask(admin.hid, admin.roles[0]);

        const response = await signedInject(app, admin.key, "POST", `/api/workflows/tasks/${taskHid}/submit`,
            { values: { range: timed } }, { "x-tenant": TENANT_BERLIN });
        expect(response.statusCode).toBe(200);

        const { stored } = await submitted(jobId, taskHid);
        expect(stored.range).toMatchObject({ timeZone: "Europe/Berlin", start: new Date("2026-12-01T08:00:00.000Z") });
    });

    it("keeps the tenant of the run over the tenant of the REST request", async () => {
        const { admin } = await installViaRest(app);
        const { jobId, taskHid } = await openTask(admin.hid, admin.roles[0], TENANT_BERLIN);

        const response = await signedInject(app, admin.key, "POST", `/api/workflows/tasks/${taskHid}/submit`,
            { values: { range: timed } }, { "x-tenant": TENANT_OTHER });
        expect(response.statusCode).toBe(200);

        const { stored } = await submitted(jobId, taskHid);
        expect(stored.range).toMatchObject({ timeZone: "Europe/Berlin", start: new Date("2026-12-01T08:00:00.000Z") });
    });
});
