import type { IWorkflowNode } from "herp-types";
import type { INodeExecuteArgs } from "../NodeType.js";
import type { JobContext } from "../JobContext.js";
import type { JobLogLevel } from "../types.js";
import type Workflow from "../../Workflow.js";
import type User from "../../../user/User.js";
import type { ISystemLogMessage } from "../../../systemLogMessages/SystemLogMessageService.js";
import { jest } from "@jest/globals";
import SystemLogMessageService from "../../../systemLogMessages/SystemLogMessageService.js";
import { LogMessageNode } from "./LogMessageNode.js";

const logResult: ISystemLogMessage = {
    id: "spec",
    message: "",
    category: "administration",
    variant: "info",
    readableOnUi: true,
    source: "server",
    timestamp: new Date().toISOString(),
};

describe("LogMessageNode", () => {

    afterEach(() => {
        jest.restoreAllMocks();
    });

    function executeArgs(overrides: {
        config?: Record<string, unknown>;
        inputs?: Record<string, unknown>;
        trace?: (level: JobLogLevel, message: string) => void;
    } = {}): INodeExecuteArgs {
        const node: IWorkflowNode = { id: "log1", nodeType: "workflow/utility/logMessage" };
        return {
            workflow: { name: "logspec" } as unknown as Workflow,
            node,
            config: overrides.config ?? {},
            inputs: overrides.inputs ?? {},
            context: {} as unknown as JobContext,
            jobId: "job-1",
            user: {} as unknown as User,
            resuming: false,
            subgraph: { runIteration: async () => undefined },
            log: overrides.trace ?? (() => undefined),
        };
    }

    it("writes the message to the system log stream and returns it as output", async () => {
        const logSpy = jest.spyOn(SystemLogMessageService.getInstance(), "log").mockReturnValue(logResult);
        const trace = jest.fn<(level: JobLogLevel, message: string) => void>();

        const outcome = await new LogMessageNode().execute(executeArgs({
            config: { level: "warning" },
            inputs: { message: "stock below threshold" },
            trace,
        }));

        expect(logSpy).toHaveBeenCalledTimes(1);
        expect(logSpy).toHaveBeenCalledWith({
            message: "stock below threshold",
            variant: "warning",
            source: "server",
            details: "workflow logspec (job job-1)",
        });
        expect(trace).toHaveBeenCalledWith("info", "stock below threshold");
        expect(outcome).toEqual({ outputs: { message: "stock below threshold" } });
    });

    it("falls back to the info variant for absent or unsupported levels", async () => {
        const logSpy = jest.spyOn(SystemLogMessageService.getInstance(), "log").mockReturnValue(logResult);

        await new LogMessageNode().execute(executeArgs({ inputs: { message: "no level" } }));
        await new LogMessageNode().execute(executeArgs({
            config: { level: "success" },
            inputs: { message: "unsupported level" },
        }));

        expect(logSpy.mock.calls.map(([options]) => options.variant)).toEqual(["info", "info"]);
    });

    it("rejects an empty message instead of logging nothing", async () => {
        const logSpy = jest.spyOn(SystemLogMessageService.getInstance(), "log").mockReturnValue(logResult);

        await expect(new LogMessageNode().execute(executeArgs()))
            .rejects.toThrow("requires a `message` input");
        expect(logSpy).not.toHaveBeenCalled();
    });
});
