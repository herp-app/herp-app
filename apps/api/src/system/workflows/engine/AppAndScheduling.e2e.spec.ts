import type { IWorkflow } from "../Workflow.js";
import type { IAppNodeRequest } from "herp-types";
import type User from "../../user/User.js";
import type { IWorkflowJobRecord } from "./types.js";
import Axios from "axios";
import jwt from "jsonwebtoken";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import SocketService from "../../../api/websocket/SocketService.js";
import MongoAdapter from "../../../adapters/MongoAdapter.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import WorkflowResolver from "../../../resolvers/WorkflowResolver.js";
import AppService from "../../apps/AppService.js";
import { verifyDelegatedToken } from "../../apps/delegation/userDelegation.js";
import { appUserEmail } from "../../apps/model/appUser.js";
import CronService from "../../cron/CronService.js";
import EventLogService from "../../eventLogs/EventLogService.js";
import UserService from "../../user/UserService.js";
import WorkflowConfigService from "../WorkflowConfigService.js";
import WorkflowTriggerService from "./WorkflowTriggerService.js";
import NodeTypeService from "./NodeTypeService.js";
import JobStore from "./JobStore.js";
import TriggerStateStore from "./TriggerStateStore.js";
import RunnerHost from "./RunnerHost.js";

/**
 * @file End-to-end tests for app node types and scheduling: sync and async app nodes, the user
 * token an app granted actAsUser gets, cron triggers and scheduled query triggers, including the
 * credential-free runAs user in conditions.
 */

// Content events go out via the events socket namespace — irrelevant here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

const SERVICE_NODE_ID = "workflow/app/pdf/render";
const ACTING_NODE_ID = "workflow/app/acting.app/act";
const COLLIDING_NODE_ID = "workflow/app/acting-app/act";

/**
 * End to end: app-provided node types (sync + async execution via the callback resume channel,
 * the job's user and tenant as headers, one idempotency key per loop pass, the user token an app
 * granted actAsUser gets — minted for exactly its record, never for an app's service user, fresh
 * on a re-issued call) and scheduling (cron trigger, scheduled query trigger with the per-record
 * refire guard).
 */
describe("App nodes + scheduling e2e", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "sched" });
    let counter = 0;

    const pdfService = {
        ...ConfigurationGenerator.apps.app(),
        name: "pdf",
        label: "PDF app",
        host: "127.0.0.1",
        port: 9911,
        installed: true,
        endpoints: [
            {
                node: {
                    path: "/render",
                    timeout: 5000,
                    configuration: {
                        template: { ...ConfigurationGenerator.fields.fieldString(), name: "template", label: "Template" },
                    },
                    inputs: {
                        orderHid: { ...ConfigurationGenerator.fields.fieldString(), name: "orderHid", label: "Order hid" },
                    },
                    outputs: {
                        pdf: { ...ConfigurationGenerator.fields.fieldString(), name: "pdf", label: "PDF" },
                    },
                },
            },
        ],
    };

    // Registered but NOT installed — must never get an executable node type
    // (the engine would POST job data to an unvetted app otherwise).
    const ghostService = {
        ...ConfigurationGenerator.apps.app(),
        name: "ghost",
        label: "Ghost app",
        host: "127.0.0.1",
        port: 9912,
        endpoints: [
            { node: { path: "/spook" } },
        ],
    };

    // Installed, and the operator granted its actAsUser: its node calls carry a token of the job's user.
    const actingService = {
        ...ConfigurationGenerator.apps.app(),
        name: "acting.app",
        label: "Acting app",
        host: "127.0.0.1",
        port: 9913,
        installed: true,
        actAsUser: true,
        endpoints: [
            { node: { path: "/act", timeout: 5000 } },
        ],
    };

    // Installed, without the grant — and its safe name ("acting-app") collides with the granted
    // app's: the token is bound to the record, so this one never gets the other's.
    const collidingService = {
        ...ConfigurationGenerator.apps.app(),
        name: "acting-app",
        label: "Colliding app",
        host: "127.0.0.1",
        port: 9914,
        installed: true,
        endpoints: [
            { node: { path: "/act" } },
        ],
    };

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "offers",
            fields: {
                label: { ...ConfigurationGenerator.fields.fieldString(), name: "label", label: "Label" },
            },
        });
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "tenantOffers",
            disableTenantScope: false,
            fields: {
                label: { ...ConfigurationGenerator.fields.fieldString(), name: "label", label: "Label" },
            },
        });
        test.addConfiguration(pdfService);
        test.addConfiguration(ghostService);
        test.addConfiguration(actingService);
        test.addConfiguration(collidingService);
        await test.enableMongoAdapter();
        await test.beforeAll();
        NodeTypeService.getInstance().clear();
        NodeTypeService.getInstance().init();
        await AppService.getInstance().init();
        NodeTypeService.getInstance().registerAppNodeTypes();
        await JobStore.getInstance().init();
        await TriggerStateStore.getInstance().init();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => {
        await test.beforeEach();
        await JobStore.getInstance().init();
        await TriggerStateStore.getInstance().init();
    });
    afterEach(async () => { await test.afterEach(); });

    function privilegedUser(): User {
        return test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
        ]));
    }

    async function createServiceWorkflow(): Promise<string> {
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `render${counter++}`,
            label: "Render PDF",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "render", nodeType: SERVICE_NODE_ID,
                    config: { template: "invoice" },
                    inputs: { orderHid: "{{context(trigger:data/orderHid)}}" },
                },
            ],
            edges: [{ from: "start", to: "render" }],
        } as unknown as IWorkflow, "test");
        return workflow._hid.toString();
    }

    // ── App node types ──────────────────────────────────────────────

    it("registers a node type per app node endpoint (idempotent)", () => {
        const descriptor = NodeTypeService.getInstance().getNodeTypeDescriptors()
            .find(d => d.id === SERVICE_NODE_ID);
        expect(descriptor).toBeDefined();
        expect(descriptor).toMatchObject({
            id: SERVICE_NODE_ID,
            group: "app",
            label: "pdf: /render",
            trigger: false,
        });
        expect(descriptor?.description).toContain("127.0.0.1:9911");
        expect(Object.keys(descriptor?.configurationSchema ?? {})).toEqual(["template"]);
        expect(Object.keys(descriptor?.inputSchema ?? {})).toEqual(["orderHid"]);
        expect(Object.keys(descriptor?.outputSchema ?? {})).toEqual(["pdf"]);

        // Registered-but-uninstalled apps get NO executable node type.
        expect(NodeTypeService.getInstance().has("workflow/app/ghost/spook")).toBe(false);

        // Re-running (e.g. after an installation) must not throw; known
        // app node ids are refreshed with the current endpoint contract.
        expect(() => NodeTypeService.getInstance().registerAppNodeTypes()).not.toThrow();
        expect(NodeTypeService.getInstance().has(SERVICE_NODE_ID)).toBe(true);
    });

    it("executes an app node synchronously and publishes its outputs", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const axiosPost = test.spy(Axios, "post");
        axiosPost.mockResolvedValue({ status: 200, data: { outputs: { pdf: "ok" } } });

        const workflowHid = await createServiceWorkflow();
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;
        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: user._hid.toString(), data: { orderHid: "order-42" },
        });

        await RunnerHost.getInstance().drainOnce();

        const done = await JobStore.getInstance().getById(job!._id);
        expect(done?.status).toBe("done");
        expect(done?.context.nodes.render).toEqual({ pdf: "ok" });

        expect(axiosPost).toHaveBeenCalledTimes(1);
        const [url, body, options] = axiosPost.mock.calls[0] as unknown as
            [string, IAppNodeRequest, { timeout: number; headers?: Record<string, string> }];
        expect(url).toBe("http://127.0.0.1:9911/render");
        // Stable idempotency key: apps deduplicate re-runs after reclaim.
        expect(body.idempotencyKey).toBe(`${job!._id}:render`);
        expect(body.jobId).toBe(job!._id);
        expect(body.nodeId).toBe("render");
        expect(body.config).toEqual({ template: "invoice" });
        expect(body.inputs).toEqual({ orderHid: "order-42" });
        expect(body.callback.jobId).toBe(job!._id);
        expect(typeof body.callback.token).toBe("string");
        expect(options.timeout).toBe(5000);
        // The job's user travels along, so the app can act in that user's name.
        expect(options.headers).toEqual({ "x-herp-caller": user._hid.toString() });
    });

    it("hands the app the job's tenant, so what it reads and writes for the job lands there", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const axiosPost = test.spy(Axios, "post");
        axiosPost.mockResolvedValue({ status: 200, data: { outputs: { pdf: "ok" } } });

        const workflowHid = await createServiceWorkflow();
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;
        await WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: user._hid.toString(), data: { orderHid: "order-42" }, tenant: "Content__system__tenants.6adbdcb190edf70c5e52b94f",
        });

        await RunnerHost.getInstance().drainOnce();

        const [, , options] = axiosPost.mock.calls[0] as unknown as [string, IAppNodeRequest, { headers?: Record<string, string> }];
        expect(options.headers).toEqual({
            "x-herp-caller": user._hid.toString(),
            "x-tenant": "Content__system__tenants.6adbdcb190edf70c5e52b94f",
        });
    });

    it("gives an app node in a loop one idempotency key per pass, so no pass looks like a re-run", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const axiosPost = test.spy(Axios, "post");
        axiosPost.mockResolvedValue({ status: 200, data: { outputs: { pdf: "ok" } } });

        const created = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `renderEach${counter++}`,
            label: "Render each",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "loop", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/orders)}}" } },
                {
                    id: "render", nodeType: SERVICE_NODE_ID, parent: "loop",
                    config: { template: "invoice" },
                    inputs: { orderHid: "{{context(loop:item)}}" },
                },
            ],
            edges: [{ from: "start", to: "loop" }],
        } as unknown as IWorkflow, "test");
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(created._hid.toString())!;
        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: user._hid.toString(), data: { orders: ["order-1", "order-2"] },
        });

        await RunnerHost.getInstance().drainOnce();

        const keys = axiosPost.mock.calls.map(call => (call[1] as IAppNodeRequest).idempotencyKey);
        expect(keys).toEqual([`${job!._id}:render:loop[0]`, `${job!._id}:render:loop[1]`]);
    });

    it("suspends on an async response and completes via the callback resume", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const axiosPost = test.spy(Axios, "post");
        axiosPost.mockResolvedValue({ status: 200, data: { async: true } });

        const workflowHid = await createServiceWorkflow();
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;
        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: user._hid.toString(), data: { orderHid: "order-7" },
        });
        await RunnerHost.getInstance().drainOnce();

        const suspended = await JobStore.getInstance().getById(job!._id);
        expect(suspended?.status).toBe("suspended");
        expect(suspended?.waitState?.reason).toBe("callback");
        const token = suspended?.waitState?.token;
        expect(token).toBeTruthy();
        // The wait-state token equals the callback token sent to the app.
        const [, sentBody] = axiosPost.mock.calls[0] as unknown as [string, IAppNodeRequest];
        expect(sentBody.callback.token).toBe(token);

        // The app reports completion through the generic resume channel.
        const resumed = await WorkflowResolver.getInstance().resumeJob(user, job!._id, {
            token, payload: { printed: true },
        });
        expect(resumed.resumed).toBe(true);
        await RunnerHost.getInstance().drainOnce();

        const done = await JobStore.getInstance().getById(job!._id);
        expect(done?.status).toBe("done");
        expect(done?.context.nodes.render).toEqual({ printed: true });
        // The resumed run completes without a second app call.
        expect(axiosPost).toHaveBeenCalledTimes(1);
    });

    it("fails the node on connection errors", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const axiosPost = test.spy(Axios, "post");
        axiosPost.mockRejectedValue(new Error("connect ECONNREFUSED"));

        const workflowHid = await createServiceWorkflow();
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;
        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: user._hid.toString(), data: { orderHid: "order-1" },
        });
        await RunnerHost.getInstance().drainOnce();

        const failed = await JobStore.getInstance().getById(job!._id);
        expect(failed?.status).toBe("failed");
        expect(failed?.error).toContain("render");
        expect(failed?.error).toContain("ECONNREFUSED");
    });

    it("fails the node when the app answers with a non-object outputs shape", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const axiosPost = test.spy(Axios, "post");
        axiosPost.mockResolvedValue({ status: 200, data: { outputs: "done" } });

        const workflowHid = await createServiceWorkflow();
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;
        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: user._hid.toString(), data: { orderHid: "order-2" },
        });
        await RunnerHost.getInstance().drainOnce();

        // A non-object `outputs` would corrupt the persisted job context —
        // the node must fail loudly instead of publishing garbage.
        const failed = await JobStore.getInstance().getById(job!._id);
        expect(failed?.status).toBe("failed");
        expect(failed?.error).toContain("non-object");
    });

    it("re-issues the SAME callback token after a reclaim, so the originally delivered token still resumes", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const axiosPost = test.spy(Axios, "post");
        axiosPost.mockResolvedValue({ status: 200, data: { async: true } });

        const workflowHid = await createServiceWorkflow();
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;
        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: user._hid.toString(), data: { orderHid: "order-9" },
        });
        await RunnerHost.getInstance().drainOnce();

        const [, firstBody] = axiosPost.mock.calls[0] as unknown as [string, IAppNodeRequest];
        const firstToken = firstBody.callback.token;

        // Simulate a runner crash BEFORE the suspend was persisted: the job
        // is still "running" under a dead runner, without the suspended run
        // and without a wait state — exactly the reclaimStale scenario. The
        // app already RECEIVED firstToken though.
        const jobsCollection = MongoAdapter.getInstance().getNativeDb()
            .collection<IWorkflowJobRecord>("workflow__jobs");
        await jobsCollection.updateOne(
            { _id: job!._id },
            {
                $set: {
                    status: "running",
                    claimedBy: "dead-runner",
                    claimHeartbeat: new Date(Date.now() - 120_000),
                },
                $unset: { waitState: "" },
                $pop: { nodeRuns: 1 },
            },
        );
        expect(await JobStore.getInstance().reclaimStale(60_000)).toBe(1);
        await RunnerHost.getInstance().drainOnce();

        // The re-execution issued a second request with the SAME token and
        // idempotency key (a deduplicating app ignores the duplicate) …
        expect(axiosPost).toHaveBeenCalledTimes(2);
        const [, secondBody] = axiosPost.mock.calls[1] as unknown as [string, IAppNodeRequest];
        expect(secondBody.callback.token).toBe(firstToken);
        expect(secondBody.idempotencyKey).toBe(firstBody.idempotencyKey);

        // … so the callback with the ORIGINALLY delivered token still works.
        expect(await JobStore.getInstance().resume(job!._id, {
            token: firstToken, payload: { pdf: "done" },
        })).toBe(true);
        await RunnerHost.getInstance().drainOnce();
        const done = await JobStore.getInstance().getById(job!._id);
        expect(done?.status).toBe("done");
        expect(done?.context.nodes.render).toEqual({ pdf: "done" });
    });

    it("a payload-less wake re-issues the app call instead of silently completing with {}", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const axiosPost = test.spy(Axios, "post");
        axiosPost.mockResolvedValue({ status: 200, data: { async: true } });

        const workflowHid = await createServiceWorkflow();
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;
        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: user._hid.toString(), data: { orderHid: "order-3" },
        });
        await RunnerHost.getInstance().drainOnce();
        expect((await JobStore.getInstance().getById(job!._id))?.status).toBe("suspended");

        // Admin escape hatch: wake without a payload — the app call must
        // be re-issued (stable idempotencyKey deduplicates side effects), the
        // node must NOT succeed with silently empty outputs.
        expect(await JobStore.getInstance().wake(job!._id)).toBe(true);
        await RunnerHost.getInstance().drainOnce();

        expect(axiosPost).toHaveBeenCalledTimes(2);
        const suspendedAgain = await JobStore.getInstance().getById(job!._id);
        expect(suspendedAgain?.status).toBe("suspended");
        // Deterministic token: the app's original callback still matches.
        const [, firstBody] = axiosPost.mock.calls[0] as unknown as [string, IAppNodeRequest];
        expect(suspendedAgain?.waitState?.token).toBe(firstBody.callback.token);
    });

    it("buffers a resume callback that races the suspend write and completes the job", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const axiosPost = test.spy(Axios, "post");
        axiosPost.mockImplementation(async (...args: unknown[]) => {
            const request = args[1] as IAppNodeRequest;
            // The app completes INSIDE the request — before the engine
            // could persist the suspend. Must be accepted (buffered), not
            // refused with resumed:false.
            const accepted = await JobStore.getInstance().resume(request.callback.jobId, {
                token: request.callback.token,
                payload: { pdf: "early" },
            });
            expect(accepted).toBe(true);
            return { status: 202, data: {} };
        });

        const workflowHid = await createServiceWorkflow();
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;
        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: user._hid.toString(), data: { orderHid: "order-4" },
        });
        await RunnerHost.getInstance().drainOnce();

        const done = await JobStore.getInstance().getById(job!._id);
        expect(done?.status).toBe("done");
        expect(done?.context.nodes.render).toEqual({ pdf: "early" });
        expect(axiosPost).toHaveBeenCalledTimes(1);
    });

    // ── User token (actAsUser) ──────────────────────────────────────────

    /** A workflow of a manual trigger and one app node without inputs, optionally run as `runAs`. */
    async function createAppNodeWorkflow(nodeType: string, runAs?: string): Promise<string> {
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `act${counter++}`,
            label: "Act as the user",
            ...(runAs ? { runAs } : {}),
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "act", nodeType },
            ],
            edges: [{ from: "start", to: "act" }],
        } as unknown as IWorkflow, "test");
        return workflow._hid.toString();
    }

    /** Triggers the workflow by hand as `userHid` and runs it. */
    async function runAppNodeWorkflow(workflowHid: string, userHid: string): Promise<IWorkflowJobRecord> {
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;
        const job = await WorkflowTriggerService.getInstance().triggerManually({ workflow, userHid });
        await RunnerHost.getInstance().drainOnce();
        return job!;
    }

    /** The headers of the n-th app node call. */
    function headersOfCall(axiosPost: ReturnType<typeof test.spy>, index: number): Record<string, string> {
        const [, , options] = axiosPost.mock.calls[index] as unknown as [string, IAppNodeRequest, { headers?: Record<string, string> }];
        return options.headers ?? {};
    }

    /** An app's service user, as the install creates it: userType `app`, the app's address. */
    function appServiceUser(appName: string): User {
        return test.createUser({ ...ContentGenerator.users.user(), email: appUserEmail(appName), userType: ["app"] });
    }

    it("hands a granted app a token of the job's user, bound to its record and living timeout + 60 s", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const axiosPost = test.spy(Axios, "post");
        axiosPost.mockResolvedValue({ status: 200, data: { outputs: {} } });

        const job = await runAppNodeWorkflow(await createAppNodeWorkflow(ACTING_NODE_ID), user._hid.toString());

        expect((await JobStore.getInstance().getById(job._id))?.status).toBe("done");
        expect(axiosPost).toHaveBeenCalledTimes(1);
        const headers = headersOfCall(axiosPost, 0);
        expect(headers["x-herp-caller"]).toBe(user._hid.toString());
        const token = headers["x-herp-user-token"];
        expect(token).toEqual(expect.any(String));
        expect(verifyDelegatedToken(token)).toMatchObject({ id: user._hid.toString(), sid: actingService._hid.toString() });
        const { iat, exp } = jwt.decode(token) as { iat: number; exp: number };
        expect(exp - iat).toBe(65);
    });

    it("hands an app without the grant no token, though its safe name collides with a granted app's", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const axiosPost = test.spy(Axios, "post");
        axiosPost.mockResolvedValue({ status: 200, data: { outputs: {} } });

        await runAppNodeWorkflow(await createAppNodeWorkflow(COLLIDING_NODE_ID), user._hid.toString());

        expect(axiosPost).toHaveBeenCalledTimes(1);
        const [url] = axiosPost.mock.calls[0] as unknown as [string];
        expect(url).toBe("http://127.0.0.1:9914/act");
        expect(headersOfCall(axiosPost, 0)).toEqual({ "x-herp-caller": user._hid.toString() });
    });

    it("mints no token when the job runs as an app's service user, as the trigger user or as runAs", async () => {
        const person = privilegedUser();
        const serviceUser = appServiceUser("acting.app");
        test.spy(UserService.getInstance(), "getUserById").mockImplementation(async (hid: unknown) =>
            String(hid) === serviceUser._hid.toString() ? serviceUser : person);
        const axiosPost = test.spy(Axios, "post");
        axiosPost.mockResolvedValue({ status: 200, data: { outputs: {} } });

        // Triggered by the service user.
        await runAppNodeWorkflow(await createAppNodeWorkflow(ACTING_NODE_ID), serviceUser._hid.toString());
        // Triggered by a person, run as the service user.
        await runAppNodeWorkflow(await createAppNodeWorkflow(ACTING_NODE_ID, serviceUser._hid.toString()), person._hid.toString());

        expect(axiosPost).toHaveBeenCalledTimes(2);
        expect(headersOfCall(axiosPost, 0)).toEqual({ "x-herp-caller": serviceUser._hid.toString() });
        expect(headersOfCall(axiosPost, 1)).toEqual({ "x-herp-caller": serviceUser._hid.toString() });
    });

    it("a payload-less wake re-issues the call with a fresh token", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const axiosPost = test.spy(Axios, "post");
        axiosPost.mockResolvedValue({ status: 200, data: { async: true } });

        const job = await runAppNodeWorkflow(await createAppNodeWorkflow(ACTING_NODE_ID), user._hid.toString());
        expect((await JobStore.getInstance().getById(job._id))?.status).toBe("suspended");

        // Tokens carry whole seconds: let one pass, so the re-issued token is told apart.
        await new Promise(resolve => setTimeout(resolve, 1100));
        expect(await JobStore.getInstance().wake(job._id)).toBe(true);
        await RunnerHost.getInstance().drainOnce();

        expect(axiosPost).toHaveBeenCalledTimes(2);
        const first = headersOfCall(axiosPost, 0)["x-herp-user-token"];
        const second = headersOfCall(axiosPost, 1)["x-herp-user-token"];
        expect(second).not.toBe(first);
        const firstClaims = jwt.decode(first) as { iat: number; exp: number };
        const secondClaims = jwt.decode(second) as { iat: number; exp: number };
        expect(secondClaims.iat).toBeGreaterThan(firstClaims.iat);
        expect(secondClaims.exp - secondClaims.iat).toBe(65);
        expect(verifyDelegatedToken(second)).toMatchObject({ id: user._hid.toString(), sid: actingService._hid.toString() });
    });

    // ── Cron trigger ────────────────────────────────────────────────────

    it("cron trigger: sync registers the cron job, a tick creates a job", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const registerSpy = test.spy(CronService.getInstance(), "register");

        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `nightly${counter++}`,
            label: "Nightly",
            runAs: user._hid.toString(),
            nodes: [
                { id: "tick", nodeType: "workflow/trigger/cron", config: { schedule: "*/5 * * * *" } },
                { id: "v1", nodeType: "workflow/utility/value", inputs: { at: "{{context(trigger:scheduledAt)}}" } },
            ],
            edges: [{ from: "tick", to: "v1" }],
        } as unknown as IWorkflow, "test");
        const workflowHid = workflow._hid.toString();

        registerSpy.mockClear();
        WorkflowTriggerService.getInstance().syncScheduledTriggers();
        expect(registerSpy).toHaveBeenCalledWith(expect.objectContaining({
            name: `workflow:${workflowHid}:tick`,
            schedule: "*/5 * * * *",
        }));

        await WorkflowTriggerService.getInstance().fireScheduledTrigger(workflowHid, "tick");
        const jobs = await JobStore.getInstance().list({ workflowHid });
        expect(jobs).toHaveLength(1);
        expect(jobs[0].status).toBe("pending");
        expect(typeof jobs[0].context.trigger.scheduledAt).toBe("string");
        expect(jobs[0].context.trigger.schedule).toBe("*/5 * * * *");
        expect(jobs[0].runAsHid).toBe(user._hid.toString());

        await RunnerHost.getInstance().drainOnce();
        const done = await JobStore.getInstance().getById(jobs[0]._id);
        expect(done?.status).toBe("done");
        expect(done?.context.nodes.v1.at).toBe(jobs[0].context.trigger.scheduledAt);
    });

    it("cron trigger without runAs creates no job (no execution identity)", async () => {
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `orphan${counter++}`,
            label: "Orphan",
            nodes: [
                { id: "tick", nodeType: "workflow/trigger/cron", config: { schedule: "0 3 * * *" } },
                { id: "v1", nodeType: "workflow/utility/value", inputs: { x: "1" } },
            ],
            edges: [{ from: "tick", to: "v1" }],
        } as unknown as IWorkflow, "test");
        const workflowHid = workflow._hid.toString();

        await WorkflowTriggerService.getInstance().fireScheduledTrigger(workflowHid, "tick");
        expect(await JobStore.getInstance().list({ workflowHid })).toHaveLength(0);
    });

    // ── Cron robustness (invalid schedules must never kill the boot) ────

    it("CronService.register rejects an invalid cron expression eagerly (before start)", () => {
        expect(() => CronService.getInstance().register({
            name: "spec:invalid-schedule",
            schedule: "not a cron",
            handler: () => undefined,
        })).toThrow();
    });

    it("createWorkflow rejects an invalid cron schedule before persisting", async () => {
        await expect(WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `badcron${counter++}`,
            label: "Bad cron",
            nodes: [
                { id: "tick", nodeType: "workflow/trigger/cron", config: { schedule: "not a cron" } },
                { id: "v1", nodeType: "workflow/utility/value", inputs: { x: "1" } },
            ],
            edges: [{ from: "tick", to: "v1" }],
        } as unknown as IWorkflow, "test")).rejects.toThrow(/invalid cron schedule/);
    });

    it("an invalid schedule that reached the yml (hand-edited) cannot kill the boot", async () => {
        // Bypass the create-time validation to simulate a hand-edited yml:
        // the boot path (init → syncScheduledTriggers) runs the same sync
        // that createWorkflow triggers here.
        const validateSpy = test.spy(WorkflowTriggerService.getInstance(), "validateScheduledTriggers");
        validateSpy.mockImplementation(() => undefined);
        const registerSpy = test.spy(CronService.getInstance(), "register");
        try {
            // register() throws eagerly, the per-node catch logs and skips —
            // the sync (and thus the boot) survives, and the bad job never
            // enters the CronService map, so start() cannot die either.
            await expect(WorkflowConfigService.getInstance().createWorkflow({
                _hid: undefined,
                type: "workflow",
                bundle: bundle._hid.toString(),
                name: `editedcron${counter++}`,
                label: "Edited cron",
                nodes: [
                    { id: "tick", nodeType: "workflow/trigger/cron", config: { schedule: "not a cron" } },
                    { id: "v1", nodeType: "workflow/utility/value", inputs: { x: "1" } },
                ],
                edges: [{ from: "tick", to: "v1" }],
            } as unknown as IWorkflow, "test")).resolves.toBeDefined();
            expect(registerSpy.mock.results.some(result => result.type === "throw")).toBe(true);
        } finally {
            validateSpy.mockRestore();
        }
    });

    // ── Scheduled query trigger ─────────────────────────────────────────

    async function createScheduledQueryWorkflow(runAsHid: string): Promise<string> {
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `remind${counter++}`,
            label: "Remind",
            runAs: runAsHid,
            nodes: [
                {
                    id: "sq", nodeType: "workflow/trigger/scheduledQuery",
                    config: { schedule: "0 7 * * *", bundle: "sched", entity: "offers", conditions: {}, limit: 100 },
                },
                { id: "v1", nodeType: "workflow/utility/value", inputs: { hid: "{{context(trigger:contentHid)}}" } },
            ],
            edges: [{ from: "sq", to: "v1" }],
        } as unknown as IWorkflow, "test");
        return workflow._hid.toString();
    }

    it("scheduled query fires per match, guarded against refiring unchanged records", async () => {
        const user = privilegedUser();
        const getUserById = test.spy(UserService.getInstance(), "getUserById");
        getUserById.mockResolvedValue(user);

        const offerA = await ContentResolver.getInstance().createContent({
            user, bundle: "sched", entity: "offers", content: { label: "Offer A" },
        });
        const offerB = await ContentResolver.getInstance().createContent({
            user, bundle: "sched", entity: "offers", content: { label: "Offer B" },
        });

        const workflowHid = await createScheduledQueryWorkflow(user._hid.toString());
        const triggerService = WorkflowTriggerService.getInstance();

        // First tick: one job per matching record, occurrence carries the record.
        await triggerService.fireScheduledQueryTrigger(workflowHid, "sq");
        let jobs = await JobStore.getInstance().list({ workflowHid });
        expect(jobs).toHaveLength(2);
        expect(jobs.map(j => String(j.context.trigger.contentHid)).sort())
            .toEqual([String(offerA._hid), String(offerB._hid)].sort());
        expect(jobs[0].context.trigger).toMatchObject({ bundle: "sched", entity: "offers" });
        expect((jobs[0].context.trigger.content as Record<string, unknown>).label).toMatch(/^Offer/);

        await RunnerHost.getInstance().drainOnce();
        for (const job of await JobStore.getInstance().list({ workflowHid })) {
            expect(job.status).toBe("done");
        }

        // Second tick right away: the guard fires nothing (unchanged records).
        await triggerService.fireScheduledQueryTrigger(workflowHid, "sq");
        expect(await JobStore.getInstance().list({ workflowHid })).toHaveLength(2);

        // A changed record (updatedAt moved) re-arms exactly that record.
        await new Promise(resolve => setTimeout(resolve, 10));
        await ContentResolver.getInstance().updateContent({
            user, bundle: "sched", entity: "offers",
            id: String(offerA._hid), content: { label: "Offer A changed" },
        });
        await triggerService.fireScheduledQueryTrigger(workflowHid, "sq");
        jobs = await JobStore.getInstance().list({ workflowHid });
        expect(jobs).toHaveLength(3);
        // list() sorts newest first — the refire targets the changed record.
        expect(String(jobs[0].context.trigger.contentHid)).toBe(String(offerA._hid));
    });

    it("scheduled query runs each job in the matching record's tenant", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const tenant = "Content__system__tenants.6adbe61e9069701cdea5616a";
        await ContentResolver.getInstance().createContent({
            user, bundle: "sched", entity: "tenantOffers", content: { label: "Offer of tenant B" }, tenant,
        });
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `remindTenant${counter++}`,
            label: "Remind per tenant",
            runAs: user._hid.toString(),
            nodes: [
                {
                    id: "sq", nodeType: "workflow/trigger/scheduledQuery",
                    config: { schedule: "0 7 * * *", bundle: "sched", entity: "tenantOffers", conditions: {}, limit: 100 },
                },
                { id: "v1", nodeType: "workflow/utility/value", inputs: { hid: "{{context(trigger:contentHid)}}" } },
            ],
            edges: [{ from: "sq", to: "v1" }],
        } as unknown as IWorkflow, "test");

        await WorkflowTriggerService.getInstance().fireScheduledQueryTrigger(workflow._hid.toString(), "sq");

        const jobs = await JobStore.getInstance().list({ workflowHid: workflow._hid.toString() });
        expect(jobs).toHaveLength(1);
        // What the job's nodes read and write — a reminder from the tenant's mailbox — is that tenant's.
        expect(jobs[0].context.trigger.tenant).toBe(tenant);
    });

    it("scheduled query fires nothing for a runAs identity without read permission", async () => {
        const privileged = privilegedUser();
        const getUserById = test.spy(UserService.getInstance(), "getUserById");
        getUserById.mockResolvedValue(privileged);

        await ContentResolver.getInstance().createContent({
            user: privileged, bundle: "sched", entity: "offers", content: { label: "Offer X" },
        });

        // No Content read permission at all — the resolver gate refuses the query.
        const reader = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Workflow", ["read"]),
        ]));
        const workflowHid = await createScheduledQueryWorkflow(reader._hid.toString());
        const triggerService = WorkflowTriggerService.getInstance();

        getUserById.mockResolvedValue(reader);
        await triggerService.fireScheduledQueryTrigger(workflowHid, "sq");
        expect(await JobStore.getInstance().list({ workflowHid })).toHaveLength(0);

        // The same trigger with a privileged identity fires.
        getUserById.mockResolvedValue(privileged);
        await triggerService.fireScheduledQueryTrigger(workflowHid, "sq");
        expect(await JobStore.getInstance().list({ workflowHid })).toHaveLength(1);
    });

    it("scheduled query pages through all matches: limit caps jobs per tick, the cap is logged, nothing starves", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const hids: string[] = [];
        for (let index = 0; index < 4; index++) {
            const offer = await ContentResolver.getInstance().createContent({
                user, bundle: "sched", entity: "offers", content: { label: `Offer ${index}` },
            });
            hids.push(String(offer._hid));
            // Distinct updatedAt per record → deterministic ascending scan.
            await new Promise(resolve => setTimeout(resolve, 5));
        }

        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `capped${counter++}`,
            label: "Capped",
            runAs: user._hid.toString(),
            nodes: [
                {
                    id: "sq", nodeType: "workflow/trigger/scheduledQuery",
                    config: { schedule: "0 7 * * *", bundle: "sched", entity: "offers", conditions: {}, limit: 2 },
                },
                { id: "v1", nodeType: "workflow/utility/value", inputs: { hid: "{{context(trigger:contentHid)}}" } },
            ],
            edges: [{ from: "sq", to: "v1" }],
        } as unknown as IWorkflow, "test");
        const workflowHid = workflow._hid.toString();
        const triggerService = WorkflowTriggerService.getInstance();
        const emitSpy = test.spy(EventLogService.getInstance(), "emit");
        const capEvents = () => emitSpy.mock.calls.filter(call =>
            (call[0] as { name?: string }).name === "workflow:scheduledQuery:fireLimit").length;

        // Tick 1: fires the two oldest matches, then stops at the cap — and
        // says so instead of silently dropping the backlog.
        await triggerService.fireScheduledQueryTrigger(workflowHid, "sq");
        expect(await JobStore.getInstance().list({ workflowHid })).toHaveLength(2);
        expect(capEvents()).toBe(1);

        // Tick 2: the guard skips already-fired records FOR FREE — the two
        // matches beyond the first page fire now (no permanent starvation).
        await triggerService.fireScheduledQueryTrigger(workflowHid, "sq");
        const jobs = await JobStore.getInstance().list({ workflowHid });
        expect(jobs).toHaveLength(4);
        expect(jobs.map(j => String(j.context.trigger.contentHid)).sort()).toEqual([...hids].sort());
        expect(capEvents()).toBe(1); // everything scanned — no new cap event

        // Tick 3: every record fired exactly once — nothing new.
        await triggerService.fireScheduledQueryTrigger(workflowHid, "sq");
        expect(await JobStore.getInstance().list({ workflowHid })).toHaveLength(4);
    });

    it("scheduled query resolves {{date(...)}} expressions in conditions against the system context", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const offerOld = await ContentResolver.getInstance().createContent({
            user, bundle: "sched", entity: "offers", content: { label: "Offer old" },
        });
        const offerNew = await ContentResolver.getInstance().createContent({
            user, bundle: "sched", entity: "offers", content: { label: "Offer new" },
        });
        // Backdate the old record 8 days (pluralization is disabled — the
        // physical collection is exactly "sched__offers").
        const backdated = await MongoAdapter.getInstance().getNativeDb()
            .collection("sched__offers")
            .updateOne(
                { _hid: String(offerOld._hid) },
                { $set: { updatedAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) } },
            );
        expect(backdated.matchedCount).toBe(1);

        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `overdue${counter++}`,
            label: "Overdue",
            runAs: user._hid.toString(),
            nodes: [
                {
                    id: "sq", nodeType: "workflow/trigger/scheduledQuery",
                    config: {
                        schedule: "0 7 * * *", bundle: "sched", entity: "offers",
                        // The advertised use case: "older than a week".
                        conditions: { updatedAt: { $lt: "{{date(now-7d)}}" } },
                    },
                },
                { id: "v1", nodeType: "workflow/utility/value", inputs: { hid: "{{context(trigger:contentHid)}}" } },
            ],
            edges: [{ from: "sq", to: "v1" }],
        } as unknown as IWorkflow, "test");
        const workflowHid = workflow._hid.toString();

        await WorkflowTriggerService.getInstance().fireScheduledQueryTrigger(workflowHid, "sq");
        const jobs = await JobStore.getInstance().list({ workflowHid });
        expect(jobs).toHaveLength(1);
        expect(String(jobs[0].context.trigger.contentHid)).toBe(String(offerOld._hid));
        expect(String(jobs[0].context.trigger.contentHid)).not.toBe(String(offerNew._hid));
    });

    it("scheduled query conditions see the runAs user without its credentials", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const values = user.cloneValues() as { email: string, password: string };

        const byEmail = await ContentResolver.getInstance().createContent({
            user, bundle: "sched", entity: "offers", content: { label: values.email },
        });
        await ContentResolver.getInstance().createContent({
            user, bundle: "sched", entity: "offers", content: { label: values.password },
        });

        const jobsFor = async (pill: string): Promise<IWorkflowJobRecord[]> => {
            const workflow = await WorkflowConfigService.getInstance().createWorkflow({
                _hid: undefined,
                type: "workflow",
                bundle: bundle._hid.toString(),
                name: `credentials${counter++}`,
                label: "Credentials",
                runAs: user._hid.toString(),
                nodes: [
                    {
                        id: "sq", nodeType: "workflow/trigger/scheduledQuery",
                        config: { schedule: "0 7 * * *", bundle: "sched", entity: "offers", conditions: { label: { $in: [pill] } } },
                    },
                    { id: "v1", nodeType: "workflow/utility/value", inputs: { hid: "{{context(trigger:contentHid)}}" } },
                ],
                edges: [{ from: "sq", to: "v1" }],
            } as unknown as IWorkflow, "test");
            const workflowHid = workflow._hid.toString();
            await WorkflowTriggerService.getInstance().fireScheduledQueryTrigger(workflowHid, "sq");
            return JobStore.getInstance().list({ workflowHid });
        };

        const byEmailJobs = await jobsFor("{{context(currentUser:/email)}}");
        expect(byEmailJobs).toHaveLength(1);
        expect(String(byEmailJobs[0].context.trigger.contentHid)).toBe(String(byEmail._hid));
        // The password hash never reaches the condition, so it matches nothing.
        expect(await jobsFor("{{context(currentUser:/password)}}")).toHaveLength(0);
    });

    it("scheduled query fires NOTHING on unreadable conditions (hand-edited yml) instead of match-all", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        await ContentResolver.getInstance().createContent({
            user, bundle: "sched", entity: "offers", content: { label: "Offer" },
        });

        // Created with VALID conditions (the write gate rejects broken ones),
        // then corrupted in memory — simulating a hand-edited yml loaded at
        // boot, which never passes the create/update gates.
        const workflowHid = await createScheduledQueryWorkflow(user._hid.toString());
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;
        const sqNode = workflow.nodes.find(n => n.id === "sq")!;
        (sqNode.config as Record<string, unknown>).conditions = "{not json";

        const findContent = test.spy(ContentResolver.getInstance(), "findContent");
        await WorkflowTriggerService.getInstance().fireScheduledQueryTrigger(workflowHid, "sq");

        // Zero jobs, and the trigger bailed out BEFORE querying (that early
        // return is where the error is logged): a match-all degradation
        // would have fanned out one job per readable record.
        expect(await JobStore.getInstance().list({ workflowHid })).toHaveLength(0);
        expect(findContent).not.toHaveBeenCalled();
    });

    it("tryMarkFired claims atomically — the second claim for the same record state loses", async () => {
        const stateStore = TriggerStateStore.getInstance();
        const key = {
            workflowHid: "Workflow.aaaaaaaaaaaaaaaaaaaaaaaa",
            nodeId: "sq",
            contentHid: "Content__sched__offers.111111111111111111111111",
        };
        const updatedAt = new Date("2026-01-01T00:00:00.000Z");

        // First claim wins; the second (same record state) loses.
        expect(await stateStore.tryMarkFired({ ...key, contentUpdatedAt: updatedAt })).toBe(true);
        expect(await stateStore.tryMarkFired({ ...key, contentUpdatedAt: updatedAt })).toBe(false);

        // A strictly newer record state re-arms exactly once.
        const newer = new Date("2026-01-02T00:00:00.000Z");
        expect(await stateStore.tryMarkFired({ ...key, contentUpdatedAt: newer })).toBe(true);
        expect(await stateStore.tryMarkFired({ ...key, contentUpdatedAt: newer })).toBe(false);
        // Older/equal revisions never fire again.
        expect(await stateStore.tryMarkFired({ ...key, contentUpdatedAt: updatedAt })).toBe(false);

        // Concurrent claims (divergent schedules across instances) serialize
        // on the unique index — exactly one wins.
        const raceKey = { ...key, contentHid: "Content__sched__offers.222222222222222222222222" };
        const results = await Promise.all([
            stateStore.tryMarkFired({ ...raceKey, contentUpdatedAt: updatedAt }),
            stateStore.tryMarkFired({ ...raceKey, contentUpdatedAt: updatedAt }),
        ]);
        expect(results.filter(Boolean)).toHaveLength(1);

        // Records without a usable updatedAt fire once ever — and once more
        // when they first GAIN an updatedAt the stored state never saw.
        const bareKey = { ...key, contentHid: "Content__sched__offers.333333333333333333333333" };
        expect(await stateStore.tryMarkFired(bareKey)).toBe(true);
        expect(await stateStore.tryMarkFired(bareKey)).toBe(false);
        expect(await stateStore.tryMarkFired({ ...bareKey, contentUpdatedAt: newer })).toBe(true);
        expect(await stateStore.tryMarkFired({ ...bareKey, contentUpdatedAt: newer })).toBe(false);
    });

    it("drop policy does not consume the record's fire state — dropped matches fire on a later tick", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const offerA = await ContentResolver.getInstance().createContent({
            user, bundle: "sched", entity: "offers", content: { label: "Offer A" },
        });
        await new Promise(resolve => setTimeout(resolve, 5));
        const offerB = await ContentResolver.getInstance().createContent({
            user, bundle: "sched", entity: "offers", content: { label: "Offer B" },
        });

        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `dropwf${counter++}`,
            label: "Drop",
            runAs: user._hid.toString(),
            concurrency: { policy: "drop" },
            nodes: [
                {
                    id: "sq", nodeType: "workflow/trigger/scheduledQuery",
                    config: { schedule: "0 7 * * *", bundle: "sched", entity: "offers", conditions: {}, limit: 100 },
                },
                { id: "v1", nodeType: "workflow/utility/value", inputs: { hid: "{{context(trigger:contentHid)}}" } },
            ],
            edges: [{ from: "sq", to: "v1" }],
        } as unknown as IWorkflow, "test");
        const workflowHid = workflow._hid.toString();
        const triggerService = WorkflowTriggerService.getInstance();

        // Tick 1: the oldest record creates a job; while it is active the
        // second record's trigger is DROPPED — without consuming its state.
        await triggerService.fireScheduledQueryTrigger(workflowHid, "sq");
        let jobs = await JobStore.getInstance().list({ workflowHid });
        expect(jobs).toHaveLength(1);
        expect(String(jobs[0].context.trigger.contentHid)).toBe(String(offerA._hid));

        // The active job finishes → the policy admits again.
        await RunnerHost.getInstance().drainOnce();

        // Tick 2: A is guarded (already fired), B fires now — not never.
        await triggerService.fireScheduledQueryTrigger(workflowHid, "sq");
        jobs = await JobStore.getInstance().list({ workflowHid });
        expect(jobs).toHaveLength(2);
        expect(jobs.map(j => String(j.context.trigger.contentHid)).sort())
            .toEqual([String(offerA._hid), String(offerB._hid)].sort());
    });

    it("deleteWorkflow disarms its cron triggers and purges its refire-guard rows", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const offer = await ContentResolver.getInstance().createContent({
            user, bundle: "sched", entity: "offers", content: { label: "Offer del" },
        });
        const workflowHid = await createScheduledQueryWorkflow(user._hid.toString());
        await WorkflowTriggerService.getInstance().fireScheduledQueryTrigger(workflowHid, "sq");
        expect(await JobStore.getInstance().list({ workflowHid })).toHaveLength(1);

        const unregisterSpy = test.spy(CronService.getInstance(), "unregister");
        await WorkflowConfigService.getInstance().deleteWorkflow(workflowHid, "test");

        // The armed cron of the deleted workflow is disarmed (no dead-cron
        // error logging every tick until restart) …
        expect(unregisterSpy).toHaveBeenCalledWith(`workflow:${workflowHid}:sq`);
        // … and the guard rows are gone: the same record state is claimable
        // again (an existing row would refuse the revision-less claim).
        expect(await TriggerStateStore.getInstance().tryMarkFired({
            workflowHid, nodeId: "sq", contentHid: String(offer._hid),
        })).toBe(true);
    });
});
