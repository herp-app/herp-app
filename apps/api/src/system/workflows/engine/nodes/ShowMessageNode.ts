import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import type { IWorkflowMessageSignal } from "herp-types";
import { WorkflowNodeType } from "../NodeType.js";
import EventLogService from "../../../eventLogs/EventLogService.js";
import { field } from "./nodeFields.js";
import { optionalString, recipientHids, requiredString } from "./nodeInputs.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

const LEVELS: ReadonlyArray<IWorkflowMessageSignal["level"]> = ["info", "success", "warning", "error"];

/**
 * Toasts a message to a user or a role through the EXISTING system-log
 * snackbar — targeted feedback without a notification (no bell, no server
 * log entry). Delivery is a fire-and-forget signal on the generic `/events`
 * stream: the recipient's online clients (user hid = exact match, role hid
 * = membership) push the message into their local snackbar store, everyone
 * else ignores it, an offline recipient never sees it. The node never fails
 * on delivery (a broadcast has no delivery status).
 */
export class ShowMessageNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.message,
        group: "utility",
        label: "Show message",
        description: "Toast a message to a user or role via the snackbar (no notification)",
        icon: "campaign",
    };

    public override readonly summary = ["{inputs.message}"];

    public override readonly configurationSchema = {
        level: field("level", "enumeration", "Level", {
            optional: true,
            defaultValue: "info",
            items: { info: "Info", success: "Success", warning: "Warning", error: "Error" },
        }),
    };

    public override readonly inputSchema = {
        recipients: field("recipients", "referenceMultiple", "Recipients", {
            references: [
                { type: "Content__system__roles" },
                { type: "Content__system__users" },
            ],
            description: "Users (their open clients) and/or roles (every member's open clients)",
        }),
        message: field("message", "string", "Message"),
        title: field("title", "string", "Title", { optional: true }),
    };

    public async execute({ config, inputs, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        const recipients = recipientHids(inputs.recipients);
        if (recipients.length === 0) {
            throw new Error("Show message node requires at least one entry in its `recipients` input");
        }
        const message = requiredString("Show message node", inputs, "message");
        const title = optionalString("Show message node", inputs, "title");
        const level = LEVELS.includes(config.level as IWorkflowMessageSignal["level"])
            ? config.level as IWorkflowMessageSignal["level"]
            : "info";

        for (const recipient of recipients) {
            const signal: IWorkflowMessageSignal = {
                recipient,
                message,
                level,
                ...(title ? { title } : {}),
            };
            EventLogService.getInstance().emit({
                source: ["workflowMessage", recipient],
                action: "message",
                name: "workflowMessage:message",
                payload: { content: recipient, data: signal },
            });
        }
        log("info", `Message toasted to ${recipients.join(", ")} (${level})`);
        return { outputs: {} };
    }
}
