import { describe, expect, it } from "@jest/globals";
import { runAction } from "./actionRunner.js";
import type { IActionSource } from "./actionRunner.js";
import type { IActionEndpointMode } from "./endpointRegistry.js";

/**
 * @file The action endpoints: the body (or its input fields only) starts the workflow through its
 * manual trigger as the caller; the answer is the job id, or 409 when the workflow's concurrency
 * policy dropped the start.
 */

const WORKFLOW = "Workflow.6af3210e12a5b8a0c3e1f040";
const mode: IActionEndpointMode = { kind: "action", workflow: WORKFLOW, trigger: "shop", inputFields: ["cart", "email"] };

function rest(answer: { jobId?: string; dropped: boolean } = { jobId: "job-1", dropped: false }) {
    const calls: Array<[string, unknown]> = [];
    const connector: IActionSource = {
        rest: {
            post: async <T>(path: string, content: unknown): Promise<{ data: T }> => {
                calls.push([path, content]);
                return { data: answer as T };
            },
        },
    };
    return { connector, calls };
}

describe("runAction", () => {
    it("starts the workflow's manual trigger with the input fields as data and answers the job id", async () => {
        const { connector, calls } = rest();
        await expect(runAction(connector, mode, { cart: [1], email: "a@b.c" })).resolves.toEqual({ jobId: "job-1" });
        expect(calls).toEqual([[`/workflows/${WORKFLOW}/trigger`, { source: "manual", trigger: "shop", data: { cart: [1], email: "a@b.c" } }]]);
    });

    it("passes the whole body without input fields, and no trigger key without one", async () => {
        const { connector, calls } = rest();
        await runAction(connector, { kind: "action", workflow: WORKFLOW, inputFields: [] }, { anything: true });
        await runAction(connector, { kind: "action", workflow: WORKFLOW, inputFields: [] }, undefined);
        expect(calls.map((call) => call[1])).toEqual([{ source: "manual", data: { anything: true } }, { source: "manual", data: {} }]);
    });

    it("refuses a field that is no input field, and a body that is no object, with 400", async () => {
        const { connector, calls } = rest();
        await expect(runAction(connector, mode, { cart: [], total: 1 })).rejects.toMatchObject({ status: 400 });
        await expect(runAction(connector, mode, [1])).rejects.toMatchObject({ status: 400 });
        expect(calls).toEqual([]);
    });

    it("answers 409 when the workflow dropped the start", async () => {
        const { connector } = rest({ dropped: true });
        await expect(runAction(connector, mode, { cart: [] })).rejects.toMatchObject({ status: 409 });
    });
});
