import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import NotificationResolver from "../../../../resolvers/NotificationResolver.js";
import { field } from "./nodeFields.js";

/** Required string input: rejects absent values and non-primitives (a
 *  mis-typed expression must fail loudly, not leak "[object Object]"). */
function requiredString(inputs: Record<string, unknown>, key: string): string {
    const value = inputs[key];
    if (typeof value === "string" && value.length > 0) return value;
    if (typeof value === "number") return String(value);
    throw new Error(`Notify node requires a string \`${key}\` input`);
}

function optionalString(inputs: Record<string, unknown>, key: string): string | undefined {
    const value = inputs[key];
    if (value === undefined || value === null) return undefined;
    if (typeof value === "string" || typeof value === "number") return String(value);
    throw new Error(`Notify node input \`${key}\` must be a string`);
}

/**
 * Sends an in-app notification to a role through the NotificationResolver —
 * the provider layer allows self-targeted roles and requires the
 * Notification:create permission for any other role, so a workflow can only
 * notify foreign roles when its execution identity may.
 *
 * Inputs (expression-enabled): `recipientRole` (role hid), `message`,
 * optional `title`, `severity`, `icon`, `type`.
 */
export class NotifyNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: "workflow/data/notify",
        group: "data",
        label: "Notify users",
        description: "Send an in-app notification to a role",
        icon: "notifications",
    };

    public override readonly summary = ["{inputs.title}"];

    public override readonly inputSchema = {
        recipientRole: field("recipientRole", "reference", "Recipient role", { reference: { type: "Content__system__roles" } }),
        message: field("message", "string", "Message"),
        title: field("title", "string", "Title", { optional: true }),
        severity: field("severity", "enumeration", "Severity", {
            optional: true,
            items: { info: "Info", warning: "Warning", error: "Error" },
        }),
        icon: field("icon", "string", "Icon", { optional: true }),
        type: field("type", "string", "Type", { optional: true }),
    };

    public override readonly outputSchema = {
        notification: field("notification", "string", "Notification hid"),
    };

    public async execute({ inputs, user }: INodeExecuteArgs): Promise<INodeOutcome> {
        const notification = await NotificationResolver.getInstance().createNotification({
            user,
            input: {
                recipientRole: requiredString(inputs, "recipientRole"),
                message: requiredString(inputs, "message"),
                title: optionalString(inputs, "title"),
                severity: optionalString(inputs, "severity"),
                icon: optionalString(inputs, "icon"),
                type: optionalString(inputs, "type"),
            },
        });
        return { outputs: { notification: String(notification._hid ?? "") } };
    }
}
