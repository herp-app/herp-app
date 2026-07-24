import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import type { IWorkflowMessageSignal } from "herp-types";
import { WorkflowNodeType } from "../NodeType.js";
import EventLogService from "../../../eventLogs/EventLogService.js";
import { field } from "./nodeFields.js";

const LEVELS: ReadonlyArray<IWorkflowMessageSignal["level"]> = ["info", "success", "warning", "error"];

/** Required string input: rejects absent values and non-primitives (a
 *  mis-typed expression must fail loudly, not leak "[object Object]"). */
function requiredString(inputs: Record<string, unknown>, key: string): string {
    const value = inputs[key];
    if (typeof value === "string" && value.length > 0) return value;
    if (typeof value === "number") return String(value);
    throw new Error(`Show message node requires a string \`${key}\` input`);
}

/** The recipient hids of a `referenceMultiple` input value: an array of hid
 *  strings (tolerating populated `{_hid}` objects and a bare single hid). */
function recipientHids(raw: unknown): string[] {
    const entries = Array.isArray(raw) ? raw : (raw !== undefined && raw !== null && raw !== "" ? [raw] : []);
    const hids: string[] = [];
    for (const entry of entries) {
        if (typeof entry === "string" && entry.length > 0) {
            hids.push(entry);
        } else if (entry && typeof entry === "object" && typeof (entry as { _hid?: unknown })._hid === "string") {
            hids.push(String((entry as { _hid: string })._hid));
        }
    }
    return hids;
}

function optionalString(inputs: Record<string, unknown>, key: string): string | undefined {
    const value = inputs[key];
    if (value === undefined || value === null || value === "") return undefined;
    if (typeof value === "string" || typeof value === "number") return String(value);
    throw new Error(`Show message node input \`${key}\` must be a string`);
}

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
        id: "workflow/utility/message",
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
        const message = requiredString(inputs, "message");
        const title = optionalString(inputs, "title");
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
