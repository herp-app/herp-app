import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import type { SystemLogVariant } from "../../../systemLogMessages/SystemLogMessageError.js";
import { WorkflowNodeType } from "../NodeType.js";
import SystemLogMessageService from "../../../systemLogMessages/SystemLogMessageService.js";
import { field } from "./nodeFields.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/** Narrow the configured level to the variants this node supports;
 *  anything else (absent, mistyped) falls back to "info". */
function asLogVariant(value: unknown): SystemLogVariant {
    return value === "info" || value === "warning" || value === "error" ? value : "info";
}

/**
 * Writes a message to the system log stream (SystemLogMessageService) — the
 * workflow-side channel for diagnostics and operational breadcrumbs.
 * Notifications stay reserved for user-directed actionable items; use the
 * Notify node for those, never for logging.
 */
export class LogMessageNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.logMessage,
        group: "utility",
        label: "Log message",
        description: "Writes a message to the system log stream",
        icon: "article",
    };

    public override readonly summary = ["{inputs.message}"];

    public override readonly configurationSchema = {
        level: field("level", "enumeration", "Level", {
            optional: true,
            defaultValue: "info",
            items: { info: "Info", warning: "Warning", error: "Error" },
        }),
    };

    public override readonly inputSchema = {
        message: field("message", "string", "Message"),
    };

    public override readonly outputSchema = {
        message: field("message", "string", "Message"),
    };

    public async execute({ workflow, config, inputs, jobId, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        const message = String(inputs.message ?? "");
        if (message.length === 0) {
            throw new Error("Log message node requires a `message` input");
        }
        SystemLogMessageService.getInstance().log({
            message,
            variant: asLogVariant(config.level),
            source: "server",
            details: `workflow ${workflow.name} (job ${jobId})`,
        });
        log("info", message);
        return { outputs: { message } };
    }
}
