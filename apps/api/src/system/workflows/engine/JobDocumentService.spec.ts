import type { IWorkflow } from "../Workflow.js";
import type { INodeRun, IWorkflowJobRecord } from "./types.js";
import type User from "../../user/User.js";
import TestSetup from "../../../../test/TestSetup.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import JobStore from "./JobStore.js";
import JobDocumentService, { PROJECTED_KEYS } from "./JobDocumentService.js";
import WorkflowResolver from "../../../resolvers/WorkflowResolver.js";
import { projectJobDocument, sanitizeJobRecord } from "./jobProjection.js";

/**
 * @file Specs of the job projection (token and buffer stripping, milestone vs. debug level, ISO
 * dates, loop child-run fields, the drift guard of the projected-key whitelist incl. the leftovers
 * state), of the lazy, server-authoritative live document service and of the permission-gated
 * join.
 */

const workflowSnapshot = (name: string, extra: Partial<IWorkflow> = {}): IWorkflow => ({
    _hid: `Workflow.${name}0000000000000000`,
    type: "workflow",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    name,
    label: name,
    ...extra,
} as IWorkflow);

const nodeRun = (extra: Partial<INodeRun> = {}): INodeRun => ({
    nodeId: "n1",
    nodeType: "workflow/utility/debug",
    attempt: 1,
    status: "done",
    branch: "default",
    startedAt: new Date("2026-07-01T10:00:00.000Z"),
    endedAt: new Date("2026-07-01T10:00:01.000Z"),
    logs: [{ level: "info", message: "hello", at: new Date("2026-07-01T10:00:00.500Z") }],
    ...extra,
});

function jobRecord(extra: Partial<IWorkflowJobRecord> = {}): IWorkflowJobRecord {
    return {
        _id: "WorkflowJob.6836de879d7c8de072947781",
        workflowSnapshot: workflowSnapshot("wfa"),
        workflowHid: "Workflow.wfa0000000000000000",
        workflowName: "wfa",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        status: "suspended",
        context: { trigger: { secretish: 1 }, nodes: { n1: { out: 2 } }, vars: {}, workflow: { name: "wfa" } },
        nodeRuns: [nodeRun({ inputs: { a: 1 }, outputs: { b: 2 } })],
        waitState: {
            nodeId: "n2",
            reason: "callback",
            token: "SECRET-TOKEN",
            payload: { hint: "sensitive" },
        },
        debug: false,
        claimedBy: "runner-1",
        claimHeartbeat: new Date("2026-07-01T10:00:02.000Z"),
        resume: { nodeId: "n2", payload: { x: 1 } },
        earlyResume: { token: "ANOTHER-SECRET", payload: {} },
        createdAt: new Date("2026-07-01T09:59:59.000Z"),
        updatedAt: new Date("2026-07-01T10:00:02.000Z"),
        startedAt: new Date("2026-07-01T10:00:00.000Z"),
        ...extra,
    };
}

describe("jobProjection", () => {

    it("sanitizeJobRecord strips the waitState token and the resume/earlyResume buffers, nothing else", () => {
        const job = jobRecord();
        const sanitized = sanitizeJobRecord(job);
        expect(sanitized.waitState).toEqual({
            nodeId: "n2", reason: "callback", payload: { hint: "sensitive" },
        });
        expect(sanitized.waitState).not.toHaveProperty("token");
        // The resume buffers are engine-internal delivery state — earlyResume
        // even carries a correlation token; neither may leave via REST.
        expect(sanitized).not.toHaveProperty("resume");
        expect(sanitized).not.toHaveProperty("earlyResume");
        expect(JSON.stringify(sanitized)).not.toContain("ANOTHER-SECRET");
        // untouched otherwise (and the input record is not mutated)
        expect(sanitized.nodeRuns).toBe(job.nodeRuns);
        expect(sanitized.status).toBe("suspended");
        expect(job.waitState?.token).toBe("SECRET-TOKEN");
        expect(job.resume).toBeDefined();
        expect(job.earlyResume).toBeDefined();
    });

    it("projects milestone level without debug: no context, no run snapshots, no waitState payload", () => {
        const document = projectJobDocument(jobRecord());

        expect(document._hid).toBe("WorkflowJob.6836de879d7c8de072947781");
        expect(document.status).toBe("suspended");
        expect(document).not.toHaveProperty("context");
        expect(document).not.toHaveProperty("workflowSnapshot");
        expect(document).not.toHaveProperty("claimedBy");
        expect(document).not.toHaveProperty("claimHeartbeat");
        expect(document).not.toHaveProperty("resume");
        expect(document).not.toHaveProperty("earlyResume");

        const runs = document.nodeRuns as INodeRun[];
        expect(runs).toHaveLength(1);
        expect(runs[0]).not.toHaveProperty("inputs");
        expect(runs[0]).not.toHaveProperty("outputs");
        // milestone data stays: status/timing/branch/logs
        expect(runs[0].status).toBe("done");
        expect(runs[0].branch).toBe("default");
        expect(runs[0].logs).toHaveLength(1);

        expect(document.waitState).toEqual({ nodeId: "n2", reason: "callback" });
    });

    it("projects debug level with context and snapshots — the token still never leaks", () => {
        const document = projectJobDocument(jobRecord({ debug: true }));

        expect(document.context).toEqual({
            trigger: { secretish: 1 }, nodes: { n1: { out: 2 } }, vars: {}, workflow: { name: "wfa" },
        });
        const runs = document.nodeRuns as INodeRun[];
        expect(runs[0].inputs).toEqual({ a: 1 });
        expect(runs[0].outputs).toEqual({ b: 2 });
        expect(document.waitState).toEqual({
            nodeId: "n2", reason: "callback", payload: { hint: "sensitive" },
        });
        expect(JSON.stringify(document)).not.toContain("SECRET-TOKEN");
        expect(JSON.stringify(document)).not.toContain("ANOTHER-SECRET");
    });

    it("normalizes dates to ISO strings (client hash parity over the socket)", () => {
        const document = projectJobDocument(jobRecord());
        expect(document.createdAt).toBe("2026-07-01T09:59:59.000Z");
        const runs = document.nodeRuns as Array<Record<string, unknown>>;
        expect(runs[0].startedAt).toBe("2026-07-01T10:00:00.000Z");
        expect((runs[0].logs as Array<Record<string, unknown>>)[0].at).toBe("2026-07-01T10:00:00.500Z");
    });

    it("keeps the loop child-run fields (containerId/iteration) in the projection", () => {
        const document = projectJobDocument(jobRecord({
            nodeRuns: [nodeRun({ nodeId: "pick", containerId: "loop", iteration: 2 })],
        }));
        const runs = document.nodeRuns as Array<Record<string, unknown>>;
        expect(runs[0].nodeId).toBe("pick");
        expect(runs[0].containerId).toBe("loop");
        expect(runs[0].iteration).toBe(2);
    });

    it("emits no key outside the schema whitelist (drift guard for PROJECTED_KEYS)", () => {
        // A fully populated record — including debug mode so the optional
        // context/waitState keys are emitted too.
        const document = projectJobDocument(jobRecord({
            debug: true,
            concurrencyKey: "k1",
            priority: "background",
            runAsHid: "Content__system__users.60225da27a5b7d4bff0bf776",
            triggeredByHid: "Content__system__users.60225da27a5b7d4bff0bf776",
            timeoutSeconds: 60,
            cancellationRequested: true,
            error: "boom",
            compensationIncomplete: true,
            leftovers: { cause: "cancelled", effects: [{ nodeId: "n1", target: "Content__a__orders.62fdfc4ef03c9f6631ad5b8f" }] },
            compensationResolvedAt: new Date("2026-07-01T10:05:00.000Z"),
            compensationResolvedByHid: "Content__system__users.60225da27a5b7d4bff0bf776",
            endedAt: new Date("2026-07-01T10:00:09.000Z"),
        }));
        expect(document.leftovers).toEqual({ cause: "cancelled", effects: [{ nodeId: "n1", target: "Content__a__orders.62fdfc4ef03c9f6631ad5b8f" }] });
        const allowed = new Set<string>([...PROJECTED_KEYS, "_hid"]);
        for (const key of Object.keys(document)) {
            expect(allowed).toContain(key);
        }
    });
});

describe("JobDocumentService (lazy live projection)", () => {

    it("publish without an observed instance is a silent no-op", () => {
        const job = jobRecord({ _id: "WorkflowJob.000000000000000000000001" });
        expect(() => JobDocumentService.getInstance().publish(job)).not.toThrow();
        expect(JobDocumentService.getInstance().get(job._id)).toBeUndefined();
        expect(JobDocumentService.getInstance().isObserved(job._id)).toBe(false);
    });

    it("publish updates an observed instance through the patch pipeline", () => {
        const job = jobRecord({ _id: "WorkflowJob.000000000000000000000002" });
        const room = JobDocumentService.getInstance().getOrCreate(job._id);
        room.setInitialDocument(projectJobDocument(job));
        expect(room.version).toBe(0);

        JobDocumentService.getInstance().publish({ ...job, status: "done", endedAt: new Date("2026-07-01T10:00:05.000Z") });

        expect(room.version).toBe(1);
        expect(room.document.status).toBe("done");
        expect(room.document.endedAt).toBe("2026-07-01T10:00:05.000Z");
        expect(room.patchHistory).toHaveLength(1);
        // and it stays milestone-sanitized
        expect(room.document).not.toHaveProperty("context");
        expect(JSON.stringify(room.document)).not.toContain("SECRET-TOKEN");

        // an unchanged re-publish does not bump the version
        JobDocumentService.getInstance().publish({ ...job, status: "done", endedAt: new Date("2026-07-01T10:00:05.000Z") });
        expect(room.version).toBe(1);

        room.delete();
        expect(JobDocumentService.getInstance().get(job._id)).toBeUndefined();
    });

    it("rejects client patches — the document is server-authoritative", async () => {
        const job = jobRecord({ _id: "WorkflowJob.000000000000000000000003" });
        const room = JobDocumentService.getInstance().getOrCreate(job._id);
        room.setInitialDocument(projectJobDocument(job));

        // patch() only dereferences user._hid.toString() — a minimal stand-in
        // avoids booting the full user machinery for this rejection test.
        const patchingUser = { _hid: "Content__system__users.60225da27a5b7d4bff0bf776" } as unknown as User;
        const result = await room.patch({
            fromVersion: 0,
            toVersion: 1,
            operations: [{ op: "replace", path: "/status", value: "done" }],
        }, patchingUser);

        expect(result).toBe("rejected");
        expect(room.document.status).toBe("suspended");
        expect(room.version).toBe(0);

        room.delete();
    });
});

describe("WorkflowResolver.joinJobDocument (permission gate + hydration)", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        await JobStore.getInstance().init();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => {
        await test.beforeEach();
        await JobStore.getInstance().init();
    });
    afterEach(async () => { await test.afterEach(); });

    it("denies users without the Workflow read permission", async () => {
        const outsider = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("SomethingElse", ["read"]),
        ]));

        await expect(WorkflowResolver.getInstance().joinJobDocument(outsider, "WorkflowJob.does-not-matter"))
            .rejects.toThrow();
    });

    it("hydrates the lazily created instance from the store for a permitted user", async () => {
        const admin = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Workflow", ["read"]),
        ]));

        const job = await JobStore.getInstance().create({
            workflow: workflowSnapshot("wfjoin"),
            context: { trigger: {}, nodes: {}, vars: {}, workflow: { name: "wfjoin" } },
            triggerNodeRun: nodeRun({ nodeId: "t1", nodeType: "workflow/trigger/manual" }),
            triggeredByHid: "Content__system__users.60225da27a5b7d4bff0bf776",
        });

        const { room, userDoc } = await WorkflowResolver.getInstance().joinJobDocument(admin, job._id);

        expect(JobDocumentService.getInstance().isObserved(job._id)).toBe(true);
        const document = userDoc.getDocument();
        expect(document._hid).toBe(job._id);
        expect(document.status).toBe("pending");
        expect(document.workflowName).toBe("wfjoin");
        expect(document).not.toHaveProperty("workflowSnapshot");

        // an engine publish reaches the joined user as a patch
        let patches = 0;
        userDoc.onChange(() => { patches++; });
        JobDocumentService.getInstance().publish({ ...job, status: "running" });
        expect(patches).toBe(1);
        expect(userDoc.getDocument().status).toBe("running");

        room.delete();
        expect(JobDocumentService.getInstance().isObserved(job._id)).toBe(false);
    });

    it("rejects joining an unknown job", async () => {
        const admin = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Workflow", ["read"]),
        ]));

        await expect(WorkflowResolver.getInstance().joinJobDocument(admin, "WorkflowJob.000000000000000000000404"))
            .rejects.toThrow(/not found/);
    });
});
