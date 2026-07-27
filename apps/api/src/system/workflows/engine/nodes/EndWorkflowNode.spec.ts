import type { IWorkflowNode } from "herp-types";
import type { INodeExecuteArgs } from "../NodeType.js";
import type { JobContext } from "../JobContext.js";
import type Workflow from "../../Workflow.js";
import type User from "../../../user/User.js";
import { EndWorkflowNode } from "./EndWorkflowNode.js";

describe("EndWorkflowNode", () => {

    function executeArgs(config: Record<string, unknown>): INodeExecuteArgs {
        const node: IWorkflowNode = { id: "end1", nodeType: "workflow/utility/end" };
        return {
            workflow: { name: "endspec" } as unknown as Workflow,
            node,
            config,
            inputs: {},
            context: {} as unknown as JobContext,
            jobId: "job-1",
            user: {} as unknown as User,
            resuming: false,
            subgraph: { runIteration: async () => undefined },
            log: () => undefined,
        };
    }

    it("terminates the job with the configured status", async () => {
        await expect(new EndWorkflowNode().execute(executeArgs({ status: "cancelled" })))
            .resolves.toEqual({ outputs: {}, terminate: "cancelled" });
        await expect(new EndWorkflowNode().execute(executeArgs({ status: "success" })))
            .resolves.toEqual({ outputs: {}, terminate: "done" });
        // Unset status defaults to a successful end.
        await expect(new EndWorkflowNode().execute(executeArgs({})))
            .resolves.toEqual({ outputs: {}, terminate: "done" });
    });

    it("declares no output branches", () => {
        expect(new EndWorkflowNode().branches).toEqual([]);
    });
});
