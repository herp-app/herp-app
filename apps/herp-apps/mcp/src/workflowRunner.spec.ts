import { describe, expect, it } from "@jest/globals";
import type { IWorkflowStart } from "./taskRegistry.js";
import { runWorkflowTask, type IWorkflowSource } from "./workflowRunner.js";

/**
 * @file Specs of the workflow runner: the path and body of the start, the trigger key, the keys a
 * call may set, null as left out, a dropped start as an error, and the abort signal of the call
 * on the start.
 */

const WORKFLOW = "Workflow.6afc2255e6b81e0732593deb";

function start(overrides: Partial<IWorkflowStart> = {}): IWorkflowStart {
    return { workflow: WORKFLOW, inputFields: [], ...overrides };
}

function connector(answer: unknown = { jobId: "job-1", dropped: false }) {
    const posts: Array<{ path: string; body: unknown }> = [];
    const fake: IWorkflowSource = {
        rest: {
            post: async <T>(path: string, body: unknown) => {
                posts.push({ path, body });
                return { data: answer as T };
            },
        },
    };
    return { fake, posts };
}

describe("runWorkflowTask", () => {
    it("starts the workflow through its manual trigger and answers the job id", async () => {
        const { fake, posts } = connector();

        await expect(runWorkflowTask(fake, start({ inputFields: ["orderNumber", "urgent"] }), { orderNumber: "A-7", urgent: true }))
            .resolves.toEqual({ jobId: "job-1" });

        expect(posts).toEqual([{
            path: `/workflows/${WORKFLOW}/trigger`,
            body: { source: "manual", data: { orderNumber: "A-7", urgent: true } },
        }]);
    });

    it("sends the trigger key when the task names one", async () => {
        const { fake, posts } = connector();

        await runWorkflowTask(fake, start({ trigger: "from mcp" }), {});

        expect(posts[0].body).toEqual({ source: "manual", trigger: "from mcp", data: {} });
    });

    it("sends empty data for a task without input keys", async () => {
        const { fake, posts } = connector();

        await expect(runWorkflowTask(fake, start(), {})).resolves.toEqual({ jobId: "job-1" });

        expect(posts[0].body).toEqual({ source: "manual", data: {} });
    });

    it("leaves out null and undefined, and keeps false, 0 and empty text", async () => {
        const { fake, posts } = connector();
        const keys = ["a", "b", "c", "d", "e"];

        await runWorkflowTask(fake, start({ inputFields: keys }), { a: null, b: undefined, c: false, d: 0, e: "" });

        expect(posts[0].body).toEqual({ source: "manual", data: { c: false, d: 0, e: "" } });
    });

    it.each([
        ["a key outside the input keys", ["orderNumber"], { orderNumber: "A-7", note: "x" }, "Keys this workflow does not take: note. Input keys: orderNumber."],
        ["any key when the task has none", [], { note: "x" }, "Keys this workflow does not take: note. Input keys: none."],
        ["a reserved key, also when it is null", ["orderNumber"], JSON.parse('{"__proto__": null}') as Record<string, unknown>, "Keys this workflow does not take: __proto__. Input keys: orderNumber."],
    ])("refuses %s and starts nothing", async (_case, inputFields, input, message) => {
        const { fake, posts } = connector();

        await expect(runWorkflowTask(fake, start({ inputFields }), input)).rejects.toThrow(message);

        expect(posts).toEqual([]);
    });

    it("refuses a value that is no text, number or true/false", async () => {
        const { fake, posts } = connector();

        await expect(runWorkflowTask(fake, start({ inputFields: ["order"] }), { order: { number: 7 } }))
            .rejects.toThrow('"order" must be text, a number or true/false.');

        expect(posts).toEqual([]);
    });

    it.each([
        ["a dropped start", { dropped: true }],
        ["a dropped start that still names a job", { jobId: "job-1", dropped: true }],
        ["an answer without a job id", { dropped: false }],
    ])("fails on %s", async (_case, answer) => {
        const { fake } = connector(answer);

        await expect(runWorkflowTask(fake, start(), {}))
            .rejects.toThrow("The workflow did not start: it is already running and takes no second start now.");
    });

    it("passes the abort signal of the call to the start", async () => {
        const signals: unknown[] = [];
        const fake: IWorkflowSource = {
            rest: {
                post: async <T>(_path: string, _body: unknown, options?: { signal?: AbortSignal }) => {
                    signals.push(options?.signal);
                    return { data: { jobId: "job-1", dropped: false } as T };
                },
            },
        };
        const signal = new AbortController().signal;

        await runWorkflowTask(fake, start(), {}, signal);

        expect(signals).toEqual([signal]);
    });

    it("answers the job id as text", async () => {
        const { fake } = connector({ jobId: 42, dropped: false });

        await expect(runWorkflowTask(fake, start(), {})).resolves.toEqual({ jobId: "42" });
    });
});
