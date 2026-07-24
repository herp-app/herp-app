import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import NotificationResolver from "../../../../resolvers/NotificationResolver.js";
import { resolveRecipientRole } from "./recipientRole.js";
import { field } from "./nodeFields.js";

/** Required string input: rejects absent values and non-primitives (a
 *  mis-typed expression must fail loudly, not leak "[object Object]"). */
function requiredString(inputs: Record<string, unknown>, key: string): string {
    const value = inputs[key];
    if (typeof value === "string" && value.length > 0) return value;
    if (typeof value === "number") return String(value);
    throw new Error(`Notify node requires a string \`${key}\` input`);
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
        recipients: field("recipients", "referenceMultiple", "Recipients", {
            references: [
                { type: "Content__system__roles" },
                { type: "Content__system__users" },
            ],
            description: "Roles and/or users — a user receives through their personal role",
        }),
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
        notifications: field("notifications", "unknown", "Notification hids"),
    };

    public async execute({ inputs, user }: INodeExecuteArgs): Promise<INodeOutcome> {
        const recipients = recipientHids(inputs.recipients);
        if (recipients.length === 0) {
            throw new Error("Notify node requires at least one entry in its `recipients` input");
        }
        const notifications: string[] = [];
        for (const recipient of recipients) {
            // A USER hid (picked user, trigger.actor pill) resolves to that
            // user's personal role — otherwise the notification would target
            // a role that does not exist and silently reach nobody.
            const recipientRole = await resolveRecipientRole(recipient, "Notify node");
            const notification = await NotificationResolver.getInstance().createNotification({
                user,
                input: {
                    recipientRole,
                    message: requiredString(inputs, "message"),
                    title: optionalString(inputs, "title"),
                    severity: optionalString(inputs, "severity"),
                    icon: optionalString(inputs, "icon"),
                    type: optionalString(inputs, "type"),
                },
            });
            notifications.push(String(notification._hid ?? ""));
        }
        return { outputs: { notifications } };
    }
}
