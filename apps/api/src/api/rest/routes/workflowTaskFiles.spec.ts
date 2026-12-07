import { jest } from "@jest/globals";
import type User from "../../../system/user/User.js";
import type { IWorkflowTaskFileWire } from "herp-types";
import { Readable } from "node:stream";
import Fastify from "fastify";
import { errorHandling } from "../general/errorHandling.js";
import { pluginMultipart } from "../plugins/multipart.js";
import { routeWorkflows } from "./workflows.js";
import WorkflowTaskResolver from "../../../resolvers/WorkflowTaskResolver.js";
import NotFoundError from "../../../system/systemLogMessages/NotFoundError.js";
import PermissionError from "../../../system/permissions/PermissionError.js";
import PermissionService from "../../../system/permissions/PermissionService.js";

/**
 * @file Spec of the task file routes: the multipart upload hands the file stream, its name and
 * type to the resolver, the read streams the bytes inline with their headers (sandboxed, a type
 * list served as a download), the delete reaches the resolver, and refusals keep their status.
 * Also the task cancel route, which hands the task to the resolver and keeps its refusals.
 */

const TASK = "Content__system__workflowTasks.6ad000000000000000000001";
const USER = { _hid: "Content__system__users.6ad000000000000000000009" } as unknown as User;

const FILE: IWorkflowTaskFileWire = {
    file: "f1", filename: "photo.jpg", contentType: "image/jpeg", size: 5, uploadedBy: String(USER._hid), at: "2026-10-26T10:00:00.000Z",
};

/** A multipart body with one file part. */
function multipart(filename: string, contentType: string, content: string): { payload: Buffer; headers: Record<string, string> } {
    const boundary = "----herpTaskFileBoundary";
    const payload = Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`),
        Buffer.from(content),
        Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    return { payload, headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
}

describe("workflow task file routes", () => {
    const fastify = Fastify();

    beforeAll(async () => {
        errorHandling(fastify);
        pluginMultipart(fastify);
        // Stands in for the authentication, which sets the verified user.
        fastify.addHook("onRequest", (request, _reply, done) => {
            request.User = USER;
            done();
        });
        routeWorkflows(fastify);
        await fastify.ready();
    });

    afterAll(async () => {
        await fastify.close();
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("hands the uploaded stream with its name and type to the resolver", async () => {
        let received = "";
        const upload = jest.spyOn(WorkflowTaskResolver.getInstance(), "uploadTaskFile").mockImplementation(async (args) => {
            for await (const chunk of args.data) { received += Buffer.from(chunk as Buffer).toString(); }
            return FILE;
        });

        const { payload, headers } = multipart("photo.jpg", "image/jpeg", "bytes");
        const response = await fastify.inject({ method: "POST", url: `/api/workflows/tasks/${TASK}/files`, payload, headers });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual(FILE);
        expect(received).toBe("bytes");
        expect(upload).toHaveBeenCalledWith(expect.objectContaining({ user: USER, taskId: TASK, filename: "photo.jpg", contentType: "image/jpeg" }));
    });

    it("answers a refusal of the resolver with its status", async () => {
        jest.spyOn(WorkflowTaskResolver.getInstance(), "uploadTaskFile")
            .mockRejectedValue(new NotFoundError({ message: `Workflow task ${TASK} not found` }));

        const { payload, headers } = multipart("photo.jpg", "image/jpeg", "bytes");
        const response = await fastify.inject({ method: "POST", url: `/api/workflows/tasks/${TASK}/files`, payload, headers });

        expect(response.statusCode).toBe(404);
    });

    it("streams a file inline with its type, length and name", async () => {
        jest.spyOn(WorkflowTaskResolver.getInstance(), "getTaskFile").mockResolvedValue({
            stream: Readable.from([Buffer.from("bytes")]), filename: "IMG 1.jpg", contentType: "image/jpeg", size: 5,
        });

        const response = await fastify.inject({ method: "GET", url: `/api/workflows/tasks/${TASK}/files/f1` });

        expect(response.statusCode).toBe(200);
        expect(response.body).toBe("bytes");
        expect(response.headers["content-type"]).toBe("image/jpeg");
        expect(response.headers["content-length"]).toBe("5");
        expect(response.headers["content-disposition"]).toBe('inline; filename="IMG%201.jpg"');
        expect(response.headers["cache-control"]).toBe("private, no-store");
        expect(response.headers["x-content-type-options"]).toBe("nosniff");
        expect(response.headers["content-security-policy"]).toMatch(/^sandbox;/);
    });

    it("serves a type list an image intake let through as a sandboxed download", async () => {
        jest.spyOn(WorkflowTaskResolver.getInstance(), "getTaskFile").mockResolvedValue({
            stream: Readable.from([Buffer.from("<script/>")]), filename: "photo.png", contentType: "image/png,text/html", size: 9,
        });

        const response = await fastify.inject({ method: "GET", url: `/api/workflows/tasks/${TASK}/files/f1` });

        expect(response.statusCode).toBe(200);
        expect(response.headers["content-type"]).toBe("application/octet-stream");
        expect(response.headers["content-security-policy"]).toMatch(/^sandbox;/);
    });

    it("sandboxes a file whose type would run as a document of herp", async () => {
        jest.spyOn(WorkflowTaskResolver.getInstance(), "getTaskFile").mockResolvedValue({
            stream: Readable.from([Buffer.from("<svg/>")]), filename: "logo.svg", contentType: "image/svg+xml", size: 6,
        });

        const response = await fastify.inject({ method: "GET", url: `/api/workflows/tasks/${TASK}/files/f1` });

        expect(response.statusCode).toBe(200);
        expect(response.headers["content-security-policy"]).toMatch(/^sandbox;/);
        expect(response.headers["x-content-type-options"]).toBe("nosniff");
    });

    it("removes a file through the resolver", async () => {
        const remove = jest.spyOn(WorkflowTaskResolver.getInstance(), "removeTaskFile").mockResolvedValue({ removed: true });

        const response = await fastify.inject({ method: "DELETE", url: `/api/workflows/tasks/${TASK}/files/f1` });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({ removed: true });
        expect(remove).toHaveBeenCalledWith({ user: USER, taskId: TASK, fileId: "f1" });
    });

    it("cancels a task through the resolver", async () => {
        const cancel = jest.spyOn(WorkflowTaskResolver.getInstance(), "cancelTask").mockResolvedValue({ cancelled: true });

        const response = await fastify.inject({ method: "POST", url: `/api/workflows/tasks/${TASK}/cancel` });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({ cancelled: true });
        expect(cancel).toHaveBeenCalledWith({ user: USER, id: TASK });
    });

    it("answers a task that may not be cancelled with 403", async () => {
        jest.spyOn(WorkflowTaskResolver.getInstance(), "cancelTask").mockRejectedValue(new PermissionError(
            PermissionService.getInstance().createPermission({ label: "cancelling this workflow task", type: "allow", schema: "WorkflowTask", actions: ["update"] }),
        ));

        const response = await fastify.inject({ method: "POST", url: `/api/workflows/tasks/${TASK}/cancel` });

        expect(response.statusCode).toBe(403);
    });
});
