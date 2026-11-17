import type { IWorkflow } from "../Workflow.js";
import type User from "../../user/User.js";
import { Readable } from "node:stream";
import { parseWorkflowUserForm } from "herp-types";
import { jest } from "@jest/globals";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import SocketService from "../../../api/websocket/SocketService.js";
import WorkflowTaskResolver from "../../../resolvers/WorkflowTaskResolver.js";
import WorkflowResolver from "../../../resolvers/WorkflowResolver.js";
import UserService from "../../user/UserService.js";
import BlobService from "../../blobs/BlobService.js";
import DiskBlobStorage from "../../blobs/DiskBlobStorage.js";
import WorkflowTaskService from "../tasks/WorkflowTaskService.js";
import ContentService from "../../content/ContentService.js";
import WriteConflictError from "../../systemLogMessages/WriteConflictError.js";
import NotFoundError from "../../systemLogMessages/NotFoundError.js";
import WorkflowConfigService from "../WorkflowConfigService.js";
import WorkflowTriggerService from "./WorkflowTriggerService.js";
import NodeTypeService from "./NodeTypeService.js";
import JobStore from "./JobStore.js";
import RunnerHost from "./RunnerHost.js";

/**
 * @file End-to-end tests of the file task nodes (Capture photo, Scan document) and the files parked
 * at a task: a form task
 * without a form that takes images (file intake, camera presentation), the inbox projection
 * without blob keys, upload checks (type, count, size, empty, waiting job), the submit minimum,
 * resume with task file references, release of the parked files once the job has ended, the GC
 * mark, uploads refused after the submit, removal, concurrent uploads under optimistic writes, the
 * conditional replace itself, custom buttons and save-time checks; Scan document's task takes
 * exactly one PDF with the document scanner hint and hands it over as one file reference.
 */

// Content events go out via the events socket namespace — irrelevant here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

describe("Capture photo e2e (files parked at a task)", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "inspection" });
    let counter = 0;
    let blobDir = "";

    beforeAll(async () => {
        test.addConfiguration(bundle);
        await test.enableMongoAdapter();
        await test.beforeAll();
        NodeTypeService.getInstance().clear();
        NodeTypeService.getInstance().init();
        await JobStore.getInstance().init();
        blobDir = await mkdtemp(path.join(tmpdir(), "herp-capture-"));
        BlobService.getInstance().init(new DiskBlobStorage(blobDir));
    });
    afterAll(async () => {
        await test.afterAll();
        await rm(blobDir, { recursive: true, force: true });
    });
    beforeEach(async () => {
        await test.beforeEach();
        await JobStore.getInstance().init();
    });
    afterEach(async () => { await test.afterEach(); });

    /** A user whose personal role is the generator's "Admin" role (username = role title), so an
     *  empty assignee resolves to `user.roles[0]`. */
    function actingUser(): User {
        return test.createUser({ ...ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("Workflow", ["all"]),
        ]), username: "Admin" });
    }

    async function createPhotoWorkflow(extras: {
        nodeType?: string;
        config?: Record<string, unknown>;
        extraNodes?: Array<Record<string, unknown>>;
        extraEdges?: Array<Record<string, unknown>>;
    } = {}): Promise<string> {
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `capturephoto${counter++}`,
            label: "Photograph the damage",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "photo1", nodeType: extras.nodeType ?? "workflow/data/capturePhoto",
                    config: { mode: "triggerDevice", ...(extras.config ?? {}) },
                    inputs: { title: "Photograph the damage" },
                },
                {
                    id: "after", nodeType: "workflow/utility/variables",
                    inputs: { photos: "{{context(nodes:photo1/count)}}" },
                },
                ...(extras.extraNodes ?? []),
            ],
            edges: [
                { from: "start", to: "photo1" },
                { from: "photo1", to: "after" },
                ...(extras.extraEdges ?? []),
            ],
        } as unknown as IWorkflow, "test");
        return workflow._hid.toString();
    }

    /** Trigger the workflow manually and drain once (the job parks on the photo task). */
    async function runPhoto(user: User, extras: Parameters<typeof createPhotoWorkflow>[0] = {}): Promise<{ jobId: string; taskHid: string }> {
        const workflowHid = await createPhotoWorkflow(extras);
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;
        const job = await WorkflowTriggerService.getInstance().triggerManually({ workflow, userHid: user._hid.toString(), data: {} });
        await RunnerHost.getInstance().drainOnce();
        const [task] = await WorkflowTaskService.getInstance().listForJob(job!._id);
        return { jobId: job!._id, taskHid: String(task._hid) };
    }

    function upload(user: User, taskId: string, content: string | Buffer, filename: string = "photo.jpg", contentType: string = "image/jpeg") {
        return WorkflowTaskResolver.getInstance().uploadTaskFile({
            user, taskId, filename, contentType,
            data: Readable.from([typeof content === "string" ? Buffer.from(content) : content]),
        });
    }

    async function readAll(stream: Readable): Promise<string> {
        const chunks: Buffer[] = [];
        for await (const chunk of stream) { chunks.push(Buffer.from(chunk as Buffer)); }
        return Buffer.concat(chunks).toString();
    }

    it("creates a form task without a form that takes images, and lists uploads without blob keys", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const { jobId, taskHid } = await runPhoto(user, { config: { minFiles: 1, maxFiles: 3, allowGallery: false, maxLongEdge: 1600 } });
        expect((await JobStore.getInstance().getById(jobId))?.status).toBe("suspended");

        const inbox = await WorkflowTaskResolver.getInstance().getMyTasks({ user });
        const task = inbox.data[0];
        expect(task.kind).toBe("form");
        // No form: absent, or `{}` as the keyValue field reads it back.
        expect(parseWorkflowUserForm(task.formSchema)).toEqual({ kind: "empty" });
        expect(task.fileIntake).toEqual({ minFiles: 1, maxFiles: 3, maxBytes: 20 * 1024 * 1024, contentTypes: ["image/jpeg", "image/png", "image/webp"] });
        expect(task.presentation).toEqual({ renderer: "camera", options: { allowGallery: false, maxLongEdge: 1600 } });
        expect(task.files).toEqual([]);

        const file = await upload(user, taskHid, "jpeg-bytes", "../IMG_0001.jpg");
        expect(file).toEqual(expect.objectContaining({ filename: ".._IMG_0001.jpg", contentType: "image/jpeg", size: 10, uploadedBy: user._hid.toString() }));

        const view = await WorkflowTaskResolver.getInstance().getTaskById({ user, id: taskHid });
        expect(view?.files).toEqual([file]);
        expect(view).not.toHaveProperty("parkedFiles");
        expect(view).not.toHaveProperty("revision");
        expect(JSON.stringify(view)).not.toMatch(/[a-f0-9]{64}/);

        const read = await WorkflowTaskResolver.getInstance().getTaskFile({ user, taskId: taskHid, fileId: file.file });
        expect(read.contentType).toBe("image/jpeg");
        expect(await readAll(read.stream)).toBe("jpeg-bytes");
    });

    it("refuses uploads of a wrong type, beyond the count, over the size and empty ones", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const { taskHid } = await runPhoto(user, { config: { maxFiles: 1, maxFileSizeMb: 1 } });

        await expect(upload(user, taskHid, "%PDF", "scan.pdf", "application/pdf")).rejects.toThrow(/is not accepted/);
        await expect(upload(user, taskHid, "")).rejects.toThrow(/empty/);
        await expect(upload(user, taskHid, Buffer.alloc(1024 * 1024 + 1))).rejects.toThrow(/is larger than 1 MB/);
        await upload(user, taskHid, "first", "a.png", "image/png");
        await expect(upload(user, taskHid, "second")).rejects.toThrow(/at most 1 file/);
    });

    it("hides the task and its files from users outside the assignee role", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const { taskHid } = await runPhoto(user);
        const file = await upload(user, taskHid, "mine");
        const stranger = test.createUser({ ...ContentGenerator.users.user([]), username: "Stranger" });
        stranger.roles = [];

        await expect(upload(stranger, taskHid, "theirs")).rejects.toThrow(/not found/);
        await expect(WorkflowTaskResolver.getInstance().getTaskFile({ user: stranger, taskId: taskHid, fileId: file.file })).rejects.toThrow(/not found/);
        await expect(WorkflowTaskResolver.getInstance().removeTaskFile({ user: stranger, taskId: taskHid, fileId: file.file })).rejects.toThrow(/not found/);
    });

    it("requires the minimum at submit, resumes with task file references and releases them when the job ends", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const { jobId, taskHid } = await runPhoto(user, { config: { minFiles: 2 } });

        await upload(user, taskHid, "one");
        await expect(WorkflowTaskResolver.getInstance().submitTask({ user, id: taskHid, values: {} }))
            .rejects.toThrow(/needs at least 2 files \(1 uploaded\)/);
        const second = await upload(user, taskHid, "two", "b.webp", "image/webp");

        // The GC keeps the bytes of a waiting job's task.
        const marked = new Set<string>();
        await WorkflowTaskService.getInstance().collectParkedBlobKeys(marked);
        expect(marked.size).toBe(2);

        expect(await WorkflowTaskResolver.getInstance().submitTask({ user, id: taskHid, values: { ignored: true } })).toEqual({ resumed: true });
        await expect(upload(user, taskHid, "late")).rejects.toThrow(/no longer open/);
        await RunnerHost.getInstance().drainOnce();

        const done = await JobStore.getInstance().getById(jobId);
        expect(done?.status).toBe("done");
        const outputs = done?.context.nodes.photo1 as { files: Array<Record<string, unknown>>; file: Record<string, unknown>; count: number; button: string };
        expect(outputs.count).toBe(2);
        expect(outputs.button).toBe("submit");
        expect(outputs.files.map((file) => file.filename)).toEqual(["photo.jpg", "b.webp"]);
        expect(outputs.files[1]).toEqual({ kind: "taskFile", task: taskHid, file: second.file, filename: "b.webp", contentType: "image/webp", size: 3 });
        expect(outputs.file).toEqual(outputs.files[0]);

        // The job has ended: the task no longer lists the files, the GC no longer keeps them.
        const task = await WorkflowTaskService.getInstance().getById(taskHid);
        expect(task?.status).toBe("done");
        expect(task?.parkedFiles ?? {}).toEqual({});
        await expect(WorkflowTaskResolver.getInstance().getTaskFile({ user, taskId: taskHid, fileId: second.file })).rejects.toThrow(/not found/);
        const after = new Set<string>();
        await WorkflowTaskService.getInstance().collectParkedBlobKeys(after);
        expect(after.size).toBe(0);
    });

    it("releases the files of a cancelled job and keeps nothing marked", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const { jobId, taskHid } = await runPhoto(user);
        await upload(user, taskHid, "pending");

        expect(await WorkflowResolver.getInstance().cancelJob(user, jobId)).toEqual({ cancelled: true });

        const task = await WorkflowTaskService.getInstance().getById(taskHid);
        expect(task?.status).toBe("cancelled");
        expect(task?.parkedFiles ?? {}).toEqual({});
        const marked = new Set<string>();
        await WorkflowTaskService.getInstance().collectParkedBlobKeys(marked);
        expect(marked.size).toBe(0);
    });

    it("the GC mark releases files left on a task whose job is gone", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const { taskHid } = await runPhoto(user);
        await upload(user, taskHid, "orphan");
        const gone = jest.spyOn(JobStore.getInstance(), "getById").mockResolvedValue(undefined);
        const marked = new Set<string>();
        try {
            await WorkflowTaskService.getInstance().collectParkedBlobKeys(marked);
        } finally {
            gone.mockRestore();
        }

        expect(marked.size).toBe(0);
        expect((await WorkflowTaskService.getInstance().getById(taskHid))?.parkedFiles ?? {}).toEqual({});
    });

    it("removes a file from an open task", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const { taskHid } = await runPhoto(user);
        const first = await upload(user, taskHid, "keep");
        const second = await upload(user, taskHid, "drop");

        expect(await WorkflowTaskResolver.getInstance().removeTaskFile({ user, taskId: taskHid, fileId: second.file })).toEqual({ removed: true });
        await expect(WorkflowTaskResolver.getInstance().removeTaskFile({ user, taskId: taskHid, fileId: second.file })).rejects.toThrow(/not found/);
        expect((await WorkflowTaskResolver.getInstance().getTaskById({ user, id: taskHid }))?.files).toEqual([first]);
    });

    it("lands every one of concurrent uploads (optimistic writes retry on a conflict)", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const { taskHid } = await runPhoto(user, { config: { maxFiles: 10 } });

        await Promise.all(["a", "b", "c", "d"].map((name) => upload(user, taskHid, `bytes-${name}`, `${name}.jpg`)));

        const task = await WorkflowTaskService.getInstance().getById(taskHid);
        expect(Object.values(task?.parkedFiles ?? {}).map((file) => file.filename).sort()).toEqual(["a.jpg", "b.jpg", "c.jpg", "d.jpg"]);
        expect(task?.revision).toBe(4);
    });

    it("refuses a write on a stale revision and tells it apart from a missing record", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const { taskHid } = await runPhoto(user);
        const content = await ContentService.getInstance().getByNameAndId({ bundle: "system", entity: "workflowTasks", id: taskHid });
        const record = ContentService.getInstance().getContentSchemaByName("system", "workflowTasks").build({ ...content.values, title: "Changed" });

        await expect(ContentService.getInstance().update(taskHid, record, { expect: { revision: 7 } })).rejects.toBeInstanceOf(WriteConflictError);
        await expect(ContentService.getInstance().update("Content__system__workflowTasks.66c0a4e2f1d3b40012a4b9ff", record, { expect: { revision: 0 } }))
            .rejects.toBeInstanceOf(NotFoundError);
        const updated = await ContentService.getInstance().update(taskHid, record, { expect: { revision: 0 } });
        expect(updated.values.title).toBe("Changed");
    });

    it("a custom button completes without photos and fires its own branch", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const { jobId, taskHid } = await runPhoto(user, {
            config: { minFiles: 1, buttons: [{ key: "submit", label: "Done" }, { key: "noDamage", label: "No damage" }] },
            extraNodes: [{ id: "end1", nodeType: "workflow/utility/end", config: { status: "cancelled" } }],
            extraEdges: [{ from: "photo1", fromBranch: "noDamage", to: "end1" }],
        });
        await upload(user, taskHid, "unused");

        await WorkflowTaskResolver.getInstance().submitTask({ user, id: taskHid, values: {}, button: "noDamage" });
        await RunnerHost.getInstance().drainOnce();

        const done = await JobStore.getInstance().getById(jobId);
        expect(done?.status).toBe("cancelled");
        expect(done?.context.nodes.photo1).toEqual({
            files: [], count: 0, taskHid, submittedBy: user._hid.toString(), button: "noDamage",
        });
    });

    it("reopens a sealed task when the job no longer waits", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const { jobId, taskHid } = await runPhoto(user, { config: { minFiles: 0 } });
        const resume = jest.spyOn(JobStore.getInstance(), "resume").mockResolvedValueOnce(false);

        await expect(WorkflowTaskResolver.getInstance().submitTask({ user, id: taskHid, values: {} }))
            .rejects.toThrow(/no longer waiting/);
        const reopened = await WorkflowTaskService.getInstance().getById(taskHid);
        expect(reopened?.status).toBe("open");
        expect(reopened?.submittedBy).toBeUndefined();
        expect((await JobStore.getInstance().getById(jobId))?.status).toBe("suspended");
        resume.mockRestore();
    });

    it("rejects out-of-range settings at save", async () => {
        await expect(createPhotoWorkflow({ config: { minFiles: 3, maxFiles: 2 } })).rejects.toThrow(/minFiles \(3\) must not exceed maxFiles \(2\)/);
        await expect(createPhotoWorkflow({ config: { maxFiles: 0 } })).rejects.toThrow(/maxFiles must be a whole number from 1 to 50/);
        await expect(createPhotoWorkflow({ config: { maxFileSizeMb: 500 } })).rejects.toThrow(/maxFileSizeMb must be a whole number from 1 to 50/);
        await expect(createPhotoWorkflow({ config: { maxLongEdge: 100 } })).rejects.toThrow(/maxLongEdge must be a whole number/);
        await expect(createPhotoWorkflow({ config: { allowGallery: "yes" } })).rejects.toThrow(/allowGallery must be true or false/);
    });

    it("describes itself for the designer with the photo preset", () => {
        const descriptor = NodeTypeService.getInstance().getNodeType("workflow/data/capturePhoto");
        expect(descriptor?.meta.label).toBe("Capture photo");
        expect(descriptor?.initialConfig).toEqual({ mode: "triggerDevice", minFiles: 1, maxFiles: 10, maxFileSizeMb: 20, allowGallery: true, maxLongEdge: 2560 });
    });

    describe("Scan document", () => {
        const PDF = "%PDF-1.7 scan";

        it("creates a task that takes exactly one PDF and hands it over as one file reference", async () => {
            const user = actingUser();
            test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
            const { jobId, taskHid } = await runPhoto(user, { nodeType: "workflow/data/scanDocument", config: { maxFileSizeMb: 5 } });

            const task = await WorkflowTaskResolver.getInstance().getTaskById({ user, id: taskHid });
            expect(task?.fileIntake).toEqual({ minFiles: 1, maxFiles: 1, maxBytes: 5 * 1024 * 1024, contentTypes: ["application/pdf"] });
            expect(task?.presentation).toEqual({ renderer: "documentScanner" });

            await expect(WorkflowTaskResolver.getInstance().submitTask({ user, id: taskHid, values: {} })).rejects.toThrow(/needs at least 1 file/);
            await expect(upload(user, taskHid, "jpeg", "page.jpg", "image/jpeg")).rejects.toThrow(/is not accepted/);
            const scan = await upload(user, taskHid, PDF, "scan-20261027-101500.pdf", "application/pdf");
            await expect(upload(user, taskHid, PDF, "second.pdf", "application/pdf")).rejects.toThrow(/at most 1 file/);

            await WorkflowTaskResolver.getInstance().submitTask({ user, id: taskHid, values: {} });
            await RunnerHost.getInstance().drainOnce();

            const done = await JobStore.getInstance().getById(jobId);
            expect(done?.status).toBe("done");
            const outputs = done?.context.nodes.photo1 as { file: Record<string, unknown>; count: number };
            expect(outputs.count).toBe(1);
            expect(outputs.file).toEqual({
                kind: "taskFile", task: taskHid, file: scan.file, filename: "scan-20261027-101500.pdf", contentType: "application/pdf", size: PDF.length,
            });
        });

        it("rejects an out-of-range size at save and describes itself for the designer", async () => {
            await expect(createPhotoWorkflow({ nodeType: "workflow/data/scanDocument", config: { maxFileSizeMb: 0 } }))
                .rejects.toThrow(/maxFileSizeMb must be a whole number from 1 to 50/);
            const descriptor = NodeTypeService.getInstance().getNodeType("workflow/data/scanDocument");
            expect(descriptor?.meta.label).toBe("Scan document");
            expect(descriptor?.initialConfig).toEqual({ mode: "triggerDevice", maxFileSizeMb: 20 });
        });
    });
});
