import type { IWorkflowNode } from "herp-types";
import type { INodeExecuteArgs } from "../NodeType.js";
import type { JobContext } from "../JobContext.js";
import type Workflow from "../../Workflow.js";
import type User from "../../../user/User.js";
import { jest } from "@jest/globals";
import ContentResolver from "../../../../resolvers/ContentResolver.js";
import { UpdateContentNode } from "./UpdateContentNode.js";

/** The node's write options reach the resolver — versioning off only when asked. */
describe("UpdateContentNode", () => {

    afterEach(() => {
        jest.restoreAllMocks();
    });

    function executeArgs(config: Record<string, unknown>): INodeExecuteArgs {
        const node: IWorkflowNode = { id: "u1", nodeType: "workflow/data/update" };
        return {
            workflow: { name: "updatespec" } as unknown as Workflow,
            node,
            config: { bundle: "ordermanagement", entity: "inquiry", ...config },
            inputs: { id: "Content__om__inquiry.1", content: { offerTexts: "{}" } },
            context: { data: { trigger: {} } } as unknown as JobContext,
            jobId: "job-1",
            user: {} as unknown as User,
            resuming: false,
            subgraph: { runIteration: async () => undefined },
            log: () => undefined,
        };
    }

    it("asks the resolver to record no version when configured", async () => {
        const update = jest.spyOn(ContentResolver.getInstance(), "updateContent")
            .mockResolvedValue({ _hid: "Content__om__inquiry.1" } as never);

        await new UpdateContentNode().execute(executeArgs({ skipVersion: true }));

        expect(update).toHaveBeenCalledWith(expect.objectContaining({ skipVersion: true }));
    });

    it("keeps versioning by default", async () => {
        const update = jest.spyOn(ContentResolver.getInstance(), "updateContent")
            .mockResolvedValue({ _hid: "Content__om__inquiry.1" } as never);

        await new UpdateContentNode().execute(executeArgs({}));

        expect(update.mock.calls[0]?.[0]).not.toHaveProperty("skipVersion");
    });
});
