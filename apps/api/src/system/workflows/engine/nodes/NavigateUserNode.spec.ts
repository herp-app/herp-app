import type { IWorkflowNode } from "herp-types";
import type { INodeExecuteArgs } from "../NodeType.js";
import type { JobContext } from "../JobContext.js";
import type Workflow from "../../Workflow.js";
import type User from "../../../user/User.js";
import { jest } from "@jest/globals";
import EventLogService from "../../../eventLogs/EventLogService.js";
import { NavigateUserNode } from "./NavigateUserNode.js";

describe("NavigateUserNode", () => {

    afterEach(() => {
        jest.restoreAllMocks();
    });

    function executeArgs(overrides: {
        config?: Record<string, unknown>;
        inputs?: Record<string, unknown>;
    } = {}): INodeExecuteArgs {
        const node: IWorkflowNode = { id: "nav1", nodeType: "workflow/utility/navigate" };
        return {
            workflow: { name: "navspec" } as unknown as Workflow,
            node,
            config: overrides.config ?? {},
            inputs: overrides.inputs ?? {},
            context: {} as unknown as JobContext,
            jobId: "job-1",
            user: {} as unknown as User,
            resuming: false,
            subgraph: { runIteration: async () => undefined },
            log: () => undefined,
        };
    }

    it("emits a user-scoped navigate signal carrying menu, content and target", async () => {
        const emitSpy = jest.spyOn(EventLogService.getInstance(), "emit").mockReturnValue(undefined as never);

        await new NavigateUserNode().execute(executeArgs({
            config: { menu: "Menu.1", target: "newPane", background: true },
            inputs: { user: "Content__system__users.7", contentId: "Content__sales__orders.9" },
        }));

        expect(emitSpy).toHaveBeenCalledTimes(1);
        expect(emitSpy).toHaveBeenCalledWith(expect.objectContaining({
            source: ["workflowNavigate", "Content__system__users.7"],
            action: "navigate",
            payload: {
                content: "Content__sales__orders.9",
                data: {
                    user: "Content__system__users.7",
                    menu: "Menu.1",
                    contentId: "Content__sales__orders.9",
                    target: "newPane",
                    focus: false,
                },
            },
        }));
    });

    it("defaults to sameTab + focus and works content-only (canonical route)", async () => {
        const emitSpy = jest.spyOn(EventLogService.getInstance(), "emit").mockReturnValue(undefined as never);

        await new NavigateUserNode().execute(executeArgs({
            inputs: { user: "Content__system__users.7", contentId: "Content__sales__orders.9" },
        }));

        expect(emitSpy).toHaveBeenCalledWith(expect.objectContaining({
            payload: expect.objectContaining({
                data: {
                    user: "Content__system__users.7",
                    contentId: "Content__sales__orders.9",
                    target: "sameTab",
                    focus: true,
                },
            }),
        }));
    });

    it("rejects a destination-less call and a missing user", async () => {
        const emitSpy = jest.spyOn(EventLogService.getInstance(), "emit").mockReturnValue(undefined as never);

        await expect(new NavigateUserNode().execute(executeArgs({
            inputs: { user: "Content__system__users.7" },
        }))).rejects.toThrow(/menu or a contentId/);

        await expect(new NavigateUserNode().execute(executeArgs({
            config: { menu: "Menu.1" },
            inputs: {},
        }))).rejects.toThrow(/requires a string `user`/);

        expect(emitSpy).not.toHaveBeenCalled();
    });
});
